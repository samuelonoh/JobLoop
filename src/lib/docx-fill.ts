import JSZip from "jszip";
import { parseResume, isKnownSectionName, splitContact, hrefFor, inlineRuns } from "./resume-struct";

// Fill a .docx template with tailored résumé content WITHOUT touching its
// formatting: every output paragraph is cloned from a template paragraph, so
// it keeps that paragraph's style, indentation, tab stops, bullet numbering
// and run properties (font, size, weight). Only the text changes.

const esc = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

type Proto = {
  pPr: string;
  rPrNormal: string;
  rPrBold: string;
  text: string;
  isBullet: boolean;
  hasTab: boolean;
};

function readParagraph(xml: string): Proto {
  const pPr = xml.match(/<w:pPr>[\s\S]*?<\/w:pPr>/)?.[0] ?? "";
  const text = [...xml.matchAll(/<w:t[^>]*>([\s\S]*?)<\/w:t>/g)].map((m) => m[1]).join("");
  const runs = [...xml.matchAll(/<w:r(?:\s[^>]*)?>[\s\S]*?<\/w:r>/g)].map((m) => m[0]);
  let rPrBold = "";
  let rPrNormal = "";
  for (const r of runs) {
    const rPr = r.match(/<w:rPr>[\s\S]*?<\/w:rPr>/)?.[0] ?? "";
    const bold = /<w:b\s*\/>|<w:b\s[^>]*\/>/.test(rPr);
    if (bold && !rPrBold) rPrBold = rPr;
    if (!bold && !rPrNormal) rPrNormal = rPr;
  }
  if (!rPrNormal && rPrBold) rPrNormal = rPrBold.replace(/<w:b\s*\/>/g, "");
  if (!rPrBold) rPrBold = rPrNormal.includes("<w:rPr>")
    ? rPrNormal.replace("<w:rPr>", "<w:rPr><w:b/>")
    : "<w:rPr><w:b/></w:rPr>";
  return {
    pPr, text, rPrNormal, rPrBold,
    isBullet: /<w:numPr>/.test(pPr) || /^[•●*-]/.test(text.trim()),
    hasTab: /<w:tab\s*\/>/.test(xml),
  };
}

type Run = { text: string; bold?: boolean; tab?: boolean; href?: string };

// A Word hyperlink is a run pointing at a relationship, so every link we emit
// has to be registered in word/_rels/document.xml.rels as well.
const REL_TYPE = "http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink";

type Rels = { items: { id: string; target: string }[]; add(target: string): string };

function relMap(): Rels {
  const items: { id: string; target: string }[] = [];
  return {
    items,
    add(target) {
      const found = items.find((i) => i.target === target);
      if (found) return found.id;
      const id = `rIdJL${items.length + 1}`;
      items.push({ id, target });
      return id;
    },
  };
}

/** Keep the template's run properties, but make the run read as a link. */
function linkRPr(rPr: string): string {
  const deco = '<w:color w:val="1D4ED8"/><w:u w:val="single"/>';
  const base = rPr.replace(/<w:color[^>]*\/>/g, "").replace(/<w:u\s[^>]*\/>/g, "");
  return base.includes("<w:rPr>")
    ? base.replace("</w:rPr>", `${deco}</w:rPr>`)
    : `<w:rPr>${deco}</w:rPr>`;
}

function buildParagraph(proto: Proto, runs: Run[], rels?: Rels): string {
  const body = runs
    .map((r) => {
      const rPr = r.bold ? proto.rPrBold : proto.rPrNormal;
      if (r.tab) return `<w:r>${rPr}<w:tab/></w:r>`;
      const run = (pr: string) => `<w:r>${pr}<w:t xml:space="preserve">${esc(r.text)}</w:t></w:r>`;
      if (r.href && rels) return `<w:hyperlink r:id="${rels.add(r.href)}">${run(linkRPr(rPr))}</w:hyperlink>`;
      return run(rPr);
    })
    .join("");
  return `<w:p>${proto.pPr}${body}</w:p>`;
}

/** Merge our hyperlink relationships into the template's rels part. */
function mergeRels(existing: string | null, rels: Rels): string {
  const added = rels.items
    .map((i) => `<Relationship Id="${i.id}" Type="${REL_TYPE}" Target="${esc(i.target).replace(/"/g, "&quot;")}" TargetMode="External"/>`)
    .join("");
  if (existing && existing.includes("</Relationships>")) {
    return existing.replace("</Relationships>", `${added}</Relationships>`);
  }
  return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
    + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
    + `${added}</Relationships>`;
}

/** Split prose into runs so explicit URLs inside it become real links. */
function linkRuns(text: string, bold = false): Run[] {
  const runs: Run[] = [];
  let buf = "";
  for (const word of text.split(/(\s+)/)) {
    const href = /\S/.test(word) ? hrefFor(word, true) : undefined;
    if (!href) { buf += word; continue; }
    if (buf) { runs.push({ text: buf, bold }); buf = ""; }
    runs.push({ text: word, href, bold });
  }
  if (buf) runs.push({ text: buf, bold });
  return runs.length ? runs : [{ text, bold }];
}

/** Bold the **marked** keywords, and keep URLs inside them clickable. */
function richRuns(text: string): Run[] {
  return inlineRuns(text).flatMap((r) => linkRuns(r.text, r.bold));
}

/** Fill the template with the tailored résumé; returns .docx bytes. */
export async function fillDocxTemplate(templateBytes: Buffer, resumeText: string): Promise<Buffer> {
  const zip = await JSZip.loadAsync(templateBytes);
  const docFile = zip.file("word/document.xml");
  if (!docFile) throw new Error("That .docx has no word/document.xml — is it a real Word file?");
  const xml = await docFile.async("string");

  const bodyOpen = xml.indexOf("<w:body>");
  const bodyClose = xml.lastIndexOf("</w:body>");
  if (bodyOpen === -1 || bodyClose === -1) throw new Error("Unexpected .docx structure.");
  const head = xml.slice(0, bodyOpen + "<w:body>".length);
  const bodyXml = xml.slice(bodyOpen + "<w:body>".length, bodyClose);
  const tail = xml.slice(bodyClose);

  const sectPr = bodyXml.match(/<w:sectPr[\s\S]*?<\/w:sectPr>/)?.[0] ?? "";
  const paras = [...bodyXml.matchAll(/<w:p(?:\s[^>]*)?>[\s\S]*?<\/w:p>/g)].map((m) => readParagraph(m[0]));
  const withText = paras.filter((p) => p.text.trim());
  if (!withText.length) throw new Error("That .docx template looks empty.");

  // Pick a prototype paragraph for each role in the document.
  const bulletProto = withText.find((p) => p.isBullet) ?? withText[withText.length - 1];
  const entryProto = withText.find((p) => !p.isBullet && p.hasTab)
    ?? withText.find((p) => !p.isBullet) ?? withText[0];
  // A real section heading — never the name/title block at the top, which is
  // also capitalised but styled completely differently.
  const headingProto =
    withText.find((p) => !p.isBullet && isKnownSectionName(p.text)) ??
    withText.slice(3).find((p) => {
      const t = p.text.trim();
      const letters = t.replace(/[^A-Za-z]/g, "");
      return !p.isBullet && t.length <= 40 && letters.length > 2 && letters === letters.toUpperCase();
    }) ??
    entryProto;
  const nameProto = withText[0];
  const titleProto = withText[1] ?? nameProto;
  const contactProto = withText.find((p) => p.text.includes("@")) ?? titleProto;
  const bodyProto = withText.find((p) => !p.isBullet && !p.hasTab) ?? entryProto;

  const doc = parseResume(resumeText);
  const rels = relMap();
  const out: string[] = [];

  if (doc.name) out.push(buildParagraph(nameProto, [{ text: doc.name, bold: true }]));
  if (doc.title) out.push(buildParagraph(titleProto, [{ text: doc.title, bold: true }]));
  if (doc.contact) {
    const runs: Run[] = [];
    splitContact(doc.contact).forEach((part, i) => {
      if (i) runs.push({ text: "  \u2022  " });
      runs.push(part.href ? { text: part.text, href: part.href } : { text: part.text });
    });
    out.push(buildParagraph(contactProto, runs, rels));
  }

  for (const b of doc.blocks) {
    if (b.kind === "heading") {
      out.push(buildParagraph(headingProto, [{ text: b.text.toUpperCase(), bold: true }]));
    } else if (b.kind === "entry") {
      // Keep the template's two-column look when it has a right-aligned tab stop.
      const runs: Run[] = entryProto.hasTab
        ? [{ text: b.left, bold: true }, { tab: true, text: "" }, { text: b.right, bold: !b.dates }]
        : [{ text: `${b.left}  ${b.right}`, bold: true }];
      out.push(buildParagraph(entryProto, runs));
    } else if (b.kind === "bullet") {
      const runs: Run[] = b.lead
        ? [{ text: b.lead + " ", bold: true }, ...richRuns(b.rest)]
        : richRuns(b.rest);
      out.push(buildParagraph(bulletProto, runs, rels));
    } else {
      out.push(buildParagraph(bodyProto, richRuns(b.text), rels));
    }
  }

  // <w:hyperlink r:id=...> needs the relationship namespace; not every template
  // declares it, and Word rejects the file outright if it is missing.
  const R_NS = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
  let newHead = head;
  if (rels.items.length && !/xmlns:r=/.test(newHead)) {
    newHead = newHead.replace(/<w:document\b/, `<w:document xmlns:r="${R_NS}"`);
  }

  zip.file("word/document.xml", newHead + out.join("") + sectPr + tail);
  if (rels.items.length) {
    const relsPath = "word/_rels/document.xml.rels";
    const current = zip.file(relsPath) ? await zip.file(relsPath)!.async("string") : null;
    zip.file(relsPath, mergeRels(current, rels));
  }
  return zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE" });
}
