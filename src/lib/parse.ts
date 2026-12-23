import { PDFParse } from "pdf-parse";
import mammoth from "mammoth";

// PDF extraction emits tabs/odd spacing for layout; flatten it to clean text.
export function normalizeText(raw: string): string {
  return raw
    .replace(/\r\n?/g, "\n")
    .replace(/ /g, " ")
    .replace(/\t+/g, " ")
    .replace(/\n?-{1,3} \d+ of \d+ -{1,3}\n?/g, "\n") // pdf-parse page markers
    .split("\n")
    .map((l) => l.replace(/ {2,}/g, " ").trim())
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

// Extract plain text from an uploaded resume/cover file (PDF, DOCX, or text).
export async function extractText(filename: string, buf: Buffer): Promise<string> {
  const ext = (filename.toLowerCase().split(".").pop() ?? "").trim();
  try {
    if (ext === "pdf") {
      const parser = new PDFParse({ data: new Uint8Array(buf) });
      const r = await parser.getText();
      return normalizeText(r.text ?? "");
    }
    if (ext === "docx") {
      const r = await mammoth.extractRawText({ buffer: buf });
      return normalizeText(r.value ?? "");
    }
  } catch {
    return "";
  }
  return normalizeText(buf.toString("utf8").replace(/\u0000/g, ""));
}

export type Contact = { name: string; email: string; phone: string };

// Pull identity details out of a résumé so the profile can self-populate.
export function extractContact(text: string): Contact {
  const email = text.match(/[\w.+-]+@[\w-]+\.[\w.]{2,}/)?.[0] ?? "";
  const phone = (text.match(/\+?\d[\d\s().-]{7,}\d/)?.[0] ?? "").trim();

  // Name: the first early line that reads like a person's name.
  let name = "";
  for (const raw of text.split("\n").slice(0, 8)) {
    const l = raw.replace(/[•·|,]/g, " ").replace(/ {2,}/g, " ").trim();
    if (!l || l.includes("@") || /\d/.test(l)) continue;
    if (/^(curriculum|resume|cv|profile|summary|contact)\b/i.test(l)) continue;
    const words = l.split(/\s+/);
    if (words.length >= 2 && words.length <= 4 && words.every((w) => /^[A-Za-z][A-Za-z'’.-]*$/.test(w))) {
      name = words.join(" ");
      break;
    }
  }
  return { name, email, phone };
}

export type QA = { q: string; a: string };

// Collect a heading's content, following wrapped continuation lines.
function gather(lines: string[], startIdx: number, max = 6): string {
  const out = [lines[startIdx].replace(/^[●•*\-]\s*/, "").replace(/^[^:]*:\s*/, "").trim()];
  for (let i = startIdx + 1; i < Math.min(startIdx + max, lines.length); i++) {
    const l = lines[i];
    if (/^[●•*\-]/.test(l)) break;                       // next bullet
    if (/^[A-Z][A-Z \t&/]{3,}$/.test(l)) break;          // next ALL-CAPS heading
    out.push(l);
  }
  return out.join(" ").replace(/\s{2,}/g, " ").trim();
}

// Pull answers to the screening questions most applications ask, straight from
// the résumé. Deterministic and truthful — only what the document actually says.
export function extractScreeningAnswers(text: string): QA[] {
  const out: QA[] = [];
  const lines = text.split("\n").map((l) => l.trim()).filter(Boolean);
  const c = extractContact(text);

  if (c.name) out.push({ q: "Full name?", a: c.name });
  if (c.email) out.push({ q: "Email address?", a: c.email });
  if (c.phone) out.push({ q: "Phone number?", a: c.phone });

  // Location: the non-email, non-phone fragment of the contact line.
  const contactLine = c.email ? lines.find((l) => l.includes(c.email)) : undefined;
  if (contactLine) {
    const loc = contactLine
      .split(/[•·|]/)
      .map((s) => s.trim())
      .find((s) => s && !s.includes("@") && !/\d{3}/.test(s) && !/^https?:/i.test(s)
        && !/^(linkedin|portfolio|github|website)$/i.test(s));
    if (loc) out.push({ q: "Where are you based?", a: loc.replace(/,(\S)/g, ", $1") });
  }

  // Most recent job title: first "Title  2023 - Present" line under EXPERIENCE.
  const expIdx = lines.findIndex((l) => /^(professional\s+|work\s+)?experience$/i.test(l));
  if (expIdx >= 0) {
    for (let i = expIdx + 1; i < Math.min(expIdx + 6, lines.length); i++) {
      const m = lines[i].match(/^(.+?)\s+((?:19|20)\d{2}\s*[-–—]\s*(?:present|current|(?:19|20)\d{2}))/i);
      if (m && m[1].trim().length > 2) {
        out.push({ q: "Current or most recent job title?", a: m[1].trim() });
        break;
      }
    }
  }

  // Years of experience: span from the earliest year mentioned.
  const thisYear = new Date().getFullYear();
  const years = [...text.matchAll(/\b(?:19|20)\d{2}\b/g)]
    .map((m) => Number(m[0]))
    .filter((y) => y >= 1970 && y <= thisYear + 1);
  if (years.length) {
    const yrs = Math.max(1, thisYear - Math.min(...years));
    out.push({ q: "Years of experience?", a: String(yrs) });
  }

  // Education.
  const eduIdx = lines.findIndex((l) => /^education$/i.test(l));
  if (eduIdx >= 0) {
    const edu = lines.slice(eduIdx + 1, eduIdx + 4).filter((l) => !/^[●•*\-]/.test(l));
    if (edu.length) out.push({ q: "Highest education / qualification?", a: edu.join(" | ").slice(0, 300) });
  }

  // Skills.
  const skillIdx = lines.findIndex((l) => /skills?\s*\/?\s*tools?\s*:/i.test(l) || /^[●•*\-]?\s*technical skills/i.test(l));
  if (skillIdx >= 0) {
    const a = gather(lines, skillIdx);
    if (a) out.push({ q: "Key skills?", a: a.slice(0, 400) });
  }

  // Certifications.
  const certIdx = lines.findIndex((l) => /certification/i.test(l));
  if (certIdx >= 0) {
    const a = gather(lines, certIdx);
    if (a) out.push({ q: "Certifications?", a: a.slice(0, 400) });
  }

  return out;
}

// Seed/sample answers that should give way to real extracted data.
const SEED_ANSWERS = new Set(["yearsofexperience?::5", "workauthorization?::citizen"]);
const qKey = (q: string) => q.toLowerCase().replace(/[^a-z]/g, "");

// Merge extracted answers into whatever the user already has.
// force=true overwrites existing answers; otherwise only fills blanks/seeds.
export function mergeAnswers(existing: QA[], extracted: QA[], force = false): QA[] {
  const result = existing.filter((e) => !SEED_ANSWERS.has(`${e.q}::${e.a}`.toLowerCase().replace(/\s/g, "")));
  for (const x of extracted) {
    const i = result.findIndex((e) => qKey(e.q) === qKey(x.q));
    if (i === -1) result.push(x);
    else if (force || !result[i].a.trim()) result[i] = x;
  }
  return result;
}
