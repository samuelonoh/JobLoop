import type { jsPDF } from "jspdf";
import { jsPDF as JsPDF } from "jspdf";
import { embedFont } from "./pdf-font";
import { parseResume, sanitizeText, tidyLinks, splitContact, hrefFor, inlineRuns, stripBold } from "./resume-struct";
import type { Block } from "./resume-struct";
import type { ContactPart } from "./resume-struct";

export { tidyLinks };

// Links are drawn in this blue and carry a real annotation, so they are
// clickable in every viewer instead of being guessed at from the text.
const LINK_RGB: [number, number, number] = [29, 78, 216];


// jsPDF's built-in fonts are WinAnsi only — anything outside it renders as
// garbage AND corrupts line metrics (text then overflows the page). Map the
// characters résumés actually contain onto safe equivalents.
export const sanitizeForPdf = sanitizeText;

type Run = { text: string; bold: boolean };



// Draw mixed bold/normal runs with real word wrapping and page breaks.
// jsPDF can report a zero-width space, so spacing is measured explicitly and
// same-style words are grouped into one string for drawing.
// Viewers substitute a real bold face for the built-in Helvetica-Bold, and it is
// usually a little wider than jsPDF's metric table. Allow for that so bold
// lead-ins never visually overrun the text that follows.
const HELVETICA_BOLD_FUDGE = 1.045;

function spaceWidth(doc: jsPDF, size: number): number {
  const w = doc.getTextWidth(" ");
  return w > 0.5 ? w : size * 0.278; // helvetica space ~278/1000 em
}

function drawRuns(
  doc: jsPDF, runs: Run[], x: number, startY: number, maxWidth: number,
  size: number, lh: number, margin: number, pageH: number,
  font = "helvetica", boldFudge = 1,
): number {
  type Word = { text: string; bold: boolean };
  const words: Word[] = [];
  for (const run of runs) {
    for (const w of run.text.split(/\s+/)) {
      if (w) words.push({ text: w, bold: run.bold });
    }
  }

  doc.setFontSize(size);
  doc.setFont(font, "normal");
  const sp = spaceWidth(doc, size);

  const lines: Word[][] = [[]];
  let lineW = 0;
  for (const w of words) {
    doc.setFont(font, w.bold ? "bold" : "normal");
    const ww = doc.getTextWidth(w.text) * (w.bold ? boldFudge : 1);
    const extra = lines[lines.length - 1].length ? sp : 0;
    if (lineW + extra + ww > maxWidth && lines[lines.length - 1].length) {
      lines.push([w]);
      lineW = ww;
    } else {
      lines[lines.length - 1].push(w);
      lineW += extra + ww;
    }
  }

  let y = startY;
  for (const line of lines) {
    if (!line.length) continue;
    if (y > pageH - margin) { doc.addPage(); y = margin; }
    let cx = x;
    let idx = 0;
    while (idx < line.length) {
      const bold = line[idx].bold;
      const group: string[] = [];
      while (idx < line.length && line[idx].bold === bold) { group.push(line[idx].text); idx++; }
      const text = group.join(" ");
      doc.setFont(font, bold ? "bold" : "normal");
      doc.text(text, cx, y);
      // Make any explicit URL inside this group clickable.
      let wx = cx;
      for (const w of group) {
        const ww = doc.getTextWidth(w) * (bold ? boldFudge : 1);
        const href = hrefFor(w, true);
        if (href) doc.link(wx, y - size * 0.82, ww, size, { url: href });
        wx += ww + sp;
      }
      cx += doc.getTextWidth(text) * (bold ? boldFudge : 1) + (idx < line.length ? sp : 0);
    }
    y += lh;
  }
  return y;
}

// Type scale and vertical rhythm, in points. Kept together so the document can
// be re-proportioned in one place rather than by hunting magic numbers.
const BASE_TYPE = {
  name: 18,
  title: 18,
  contact: 10.5,
  heading: 12,
  body: 12,
  lineHeight: 15.6,      // ~1.3x body
  entryGap: 6,           // between a company line and the role line under it
  afterBullets: 9,       // blank space before the next company starts
  beforeHeading: 14,     // air above a section heading
  afterHeading: 13,
  margin: 54,
};

type TypeScale = typeof BASE_TYPE;

/** The same proportions at a smaller size. Margins shrink more slowly than
 *  type, so a tightened page still looks deliberate rather than squeezed. */
function scaled(k: number): TypeScale {
  const t = { ...BASE_TYPE };
  for (const key of Object.keys(t) as (keyof TypeScale)[]) t[key] = BASE_TYPE[key] * k;
  t.margin = BASE_TYPE.margin * (0.75 + 0.25 * k);
  return t;
}

/** Render a résumé with real structure: headings + rules, right-aligned
 *  locations/dates, bullets with bold lead-ins, wrapping and page breaks. */
function layoutResume(doc: jsPDF, raw: string, font: string, TYPE: TypeScale): void {
  const boldFudge = font === "helvetica" ? HELVETICA_BOLD_FUDGE : 1;
  const margin = TYPE.margin;
  const pageW = doc.internal.pageSize.getWidth();
  const pageH = doc.internal.pageSize.getHeight();
  const width = pageW - margin * 2;
  const right = pageW - margin;
  let y = margin + 4;

  const brk = (need = 16) => { if (y + need > pageH - margin) { doc.addPage(); y = margin; } };

  // Fit centred text to the page: wrap it, and only shrink if it still won't fit.
  const centredFit = (text: string, startSize: number, minSize: number, maxLines: number) => {
    let size = startSize;
    let lines: string[] = [];
    for (;;) {
      doc.setFontSize(size);
      lines = doc.splitTextToSize(text, width) as string[];
      const widest = Math.max(...lines.map((l) => doc.getTextWidth(l)));
      if ((lines.length <= maxLines && widest <= width) || size <= minSize) break;
      size -= 0.5;
    }
    return { lines, size };
  };
  const drawCentred = (text: string, startSize: number, minSize: number, maxLines: number, bold: boolean, gap: number) => {
    doc.setFont(font, bold ? "bold" : "normal");
    const { lines, size } = centredFit(text, startSize, minSize, maxLines);
    for (const raw of lines) {
      // A wrapped line shouldn't dangle a "•" separator at either end.
      const l = raw.replace(/^\s*[\u2022|]\s*/, "").replace(/\s*[\u2022|]\s*$/, "").trim();
      if (!l) continue;
      brk(size + 4);
      doc.text(l, pageW / 2, y, { align: "center" });
      y += size + gap;
    }
  };

  // The contact line is drawn part by part so each link gets a real annotation
  // pointing at its full URL — the visible text stays short.
  const drawContact = (parts: ContactPart[], startSize: number, minSize: number, maxLines: number) => {
    doc.setFont(font, "normal");
    const pad = (sz: number) => sz * 0.42;
    const layout = (sz: number) => {
      doc.setFontSize(sz);
      const sepW = doc.getTextWidth("\u2022") + pad(sz) * 2;
      const lines: ContactPart[][] = [[]];
      let lw = 0;
      for (const part of parts) {
        const pw = doc.getTextWidth(part.text);
        const cur = lines[lines.length - 1];
        if (cur.length && lw + sepW + pw > width) { lines.push([part]); lw = pw; }
        else { cur.push(part); lw += (cur.length > 1 ? sepW : 0) + pw; }
      }
      return { lines, sepW };
    };

    let size = startSize;
    let { lines, sepW } = layout(size);
    while (lines.length > maxLines && size > minSize) {
      size -= 0.5;
      ({ lines, sepW } = layout(size));
    }

    doc.setFontSize(size);
    for (const line of lines) {
      if (!line.length) continue;
      brk(size + 4);
      const total = line.reduce((t, part, i) => t + doc.getTextWidth(part.text) + (i ? sepW : 0), 0);
      let x = pageW / 2 - total / 2;
      line.forEach((part, i) => {
        if (i) {
          doc.setTextColor(150);
          doc.text("\u2022", x + pad(size), y);
          doc.setTextColor(0);
          x += sepW;
        }
        const w = doc.getTextWidth(part.text);
        if (part.href) {
          doc.setTextColor(...LINK_RGB);
          doc.text(part.text, x, y);
          doc.link(x, y - size * 0.82, w, size, { url: part.href });
          doc.setTextColor(0);
        } else {
          doc.text(part.text, x, y);
        }
        x += w;
      });
      y += size + 3.5;
    }
    y += 5;
  };

  const d = parseResume(raw);

  if (d.name) drawCentred(d.name, TYPE.name, 13, 1, true, 5);
  if (d.title) drawCentred(d.title, TYPE.title, 12, 1, true, 5);
  if (d.contact) drawContact(splitContact(d.contact), TYPE.contact, 8, 2);

  let prev: Block["kind"] | null = null;
  let inEducation = false;
  for (const b of d.blocks) {
    if (b.kind === "heading") {
      brk(TYPE.beforeHeading + TYPE.heading + TYPE.afterHeading + TYPE.lineHeight * 2);
      y += TYPE.beforeHeading;
      doc.setFont(font, "bold"); doc.setFontSize(TYPE.heading);
      inEducation = /\b(education|academic|qualifications?)\b/i.test(b.text);
      doc.text(b.text.toUpperCase(), margin, y);
      y += 5;
      doc.setLineWidth(0.7);
      doc.line(margin, y, right, y);
      y += TYPE.afterHeading;
      prev = "heading";
      continue;
    }

    if (b.kind === "entry") {
      // A company starting after someone else's bullets needs air, or the two
      // roles read as one block.
      if (prev === "bullet") y += TYPE.afterBullets;
      brk();
      doc.setFontSize(TYPE.body);
      // "Software Engineering, ALX Africa" — the school carries the weight, the
      // course does not. Elsewhere the whole left column is the employer.
      const eduSplit = inEducation ? b.left.lastIndexOf(",") : -1;
      let leftW: number;
      if (eduSplit > 0) {
        const course = b.left.slice(0, eduSplit + 1) + " ";
        const school = b.left.slice(eduSplit + 1).trim();
        doc.setFont(font, "normal");
        const courseW = doc.getTextWidth(course);
        doc.text(course, margin, y);
        doc.setFont(font, "bold");
        const schoolW = doc.getTextWidth(school) * boldFudge;
        doc.text(school, margin + courseW, y);
        leftW = courseW + schoolW;
      } else {
        doc.setFont(font, "bold");
        leftW = doc.getTextWidth(b.left) * boldFudge;
        doc.text(b.left, margin, y);
      }
      const rightBold = !b.dates;
      doc.setFont(font, rightBold ? "bold" : "normal");
      const rightW = doc.getTextWidth(b.right) * (rightBold ? boldFudge : 1);
      // If the two columns would collide, drop the right part to its own line.
      if (leftW + 18 + rightW > width) {
        y += TYPE.lineHeight;
        brk();
        doc.text(b.right, margin, y);
      } else {
        doc.text(b.right, right, y, { align: "right" });
      }
      y += TYPE.lineHeight + TYPE.entryGap - 6;
      prev = "entry";
      continue;
    }

    if (b.kind === "bullet") {
      brk();
      doc.setFont(font, "normal"); doc.setFontSize(TYPE.body);
      doc.setFillColor(0, 0, 0);
      doc.circle(margin + 9, y - 3, 1.5, "F");
      const runs: Run[] = b.lead
        ? [{ text: b.lead + " ", bold: true }, ...inlineRuns(b.rest)]
        : inlineRuns(b.rest);
      y = drawRuns(doc, runs, margin + 20, y, width - 20, TYPE.body, TYPE.lineHeight, margin, pageH, font, boldFudge);
      prev = "bullet";
      continue;
    }

    brk();
    y = drawRuns(doc, inlineRuns(b.text), margin, y, width, TYPE.body, TYPE.lineHeight, margin, pageH, font, boldFudge);
    prev = "body";
  }
}

/** Render a résumé, fitted to one page.
 *
 *  A résumé that spills onto a second page for the sake of three lines reads
 *  as padding, so the type is stepped down until it fits rather than letting
 *  it overflow. Full size is tried first and kept whenever it works; the floor
 *  stops it shrinking into something nobody wants to read. */
export function renderResumePdf(
  doc: jsPDF, raw: string, font = "helvetica", maxPages = 1,
): void {
  const w = doc.internal.pageSize.getWidth();
  const h = doc.internal.pageSize.getHeight();

  let chosen = scaled(1);
  if (maxPages > 0) {
    for (const k of [1, 0.96, 0.92, 0.88, 0.84, 0.8, 0.76, 0.72]) {
      const probe = new JsPDF({ unit: "pt", format: [w, h] });
      const probeFont = embedFont(probe);
      const t = scaled(k);
      try {
        layoutResume(probe, raw, probeFont, t);
      } catch {
        continue;   // a probe that throws tells us nothing; try the next size
      }
      chosen = t;
      if (probe.getNumberOfPages() <= maxPages) break;
    }
  }
  layoutResume(doc, raw, font, chosen);
}

/** Cover letters: simple, well-spaced paragraphs. */
export function renderLetterPdf(doc: jsPDF, raw: string, font = "helvetica"): void {
  const margin = 64;
  const pageW = doc.internal.pageSize.getWidth();
  const pageH = doc.internal.pageSize.getHeight();
  const width = pageW - margin * 2;
  let y = margin + 6;
  doc.setFont(font, "normal");
  doc.setFontSize(11);
  for (const para of stripBold(sanitizeForPdf(raw)).split("\n")) {
    if (!para.trim()) { y += 7; continue; }
    for (const l of doc.splitTextToSize(para.trim(), width) as string[]) {
      if (y > pageH - margin) { doc.addPage(); y = margin; }
      // Drawn word by word so an email or URL in the letter is clickable too.
      const sp = spaceWidth(doc, 11);
      let x = margin;
      for (const w of l.split(/\s+/)) {
        if (!w) continue;
        const ww = doc.getTextWidth(w);
        const href = hrefFor(w, true);
        if (href) {
          doc.setTextColor(...LINK_RGB);
          doc.text(w, x, y);
          doc.link(x, y - 11 * 0.82, ww, 11, { url: href });
          doc.setTextColor(0);
        } else {
          doc.text(w, x, y);
        }
        x += ww + sp;
      }
      y += 15.5;
    }
  }
}
