// Verify a tailored résumé kept the original's arrangement.
// A recruiter reads the document, so section headings and their order are
// non-negotiable — only the content inside them may change.

const KNOWN = /^(summary|profile|objective|about|skills?|technical skills?|core skills?|competencies|experience|professional experience|work experience|employment|education|projects?|personal projects?|certifications?|awards?|publications?|languages?|interests?|volunteering|references?)\b/i;

// A heading is a short, bullet-free line that is ALL-CAPS or a known section name.
export function extractHeadings(text: string): string[] {
  const out: string[] = [];
  const lines = text.split("\n");
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i].replace(/\*\*/g, "").trim();
    if (!l || l.length > 60) continue;
    if (/^[●•*\-–—]/.test(l)) continue;        // bullet
    if (/[.;,]$/.test(l)) continue;            // sentence fragment
    if (l.includes("@") || /\d{4}\s*[-–—]/.test(l)) continue; // contact / date range
    const letters = l.replace(/[^A-Za-z]/g, "");
    if (!letters) continue;

    if (KNOWN.test(l)) { out.push(l.replace(/[:\s]+$/, "")); continue; }

    // An ALL-CAPS line is a heading only if it is multi-word and not part of the
    // name/contact block at the top — "JANE DOE" and "ALX" are not sections.
    const isCaps = letters.length >= 3 && letters === letters.toUpperCase();
    const words = l.split(/\s+/).filter(Boolean).length;
    if (isCaps && words >= 2 && i >= 3) out.push(l.replace(/[:\s]+$/, ""));
  }
  return out;
}

const norm = (s: string) => s.toLowerCase().replace(/[^a-z]/g, "");

export type StructureDiff = {
  ok: boolean;
  missing: string[];   // headings dropped from the original
  added: string[];     // headings invented by the model
  reordered: boolean;
  detail: string;
};

export function compareStructure(original: string, tailored: string): StructureDiff {
  const a = extractHeadings(original);
  const b = extractHeadings(tailored);
  const an = a.map(norm), bn = b.map(norm);

  const missing = a.filter((h, i) => !bn.includes(an[i]));
  const added = b.filter((h, i) => !an.includes(bn[i]));

  // Order check across the headings both versions share.
  const shared = an.filter((h) => bn.includes(h));
  const inB = bn.filter((h) => shared.includes(h));
  const reordered = shared.some((h, i) => inB[i] !== h);

  const ok = missing.length === 0 && added.length === 0 && !reordered;
  const parts: string[] = [];
  if (missing.length) parts.push(`dropped ${missing.join(", ")}`);
  if (added.length) parts.push(`invented ${added.join(", ")}`);
  if (reordered) parts.push("re-ordered your sections");

  return {
    ok, missing, added, reordered,
    detail: ok
      ? `All ${a.length} section${a.length === 1 ? "" : "s"} kept in your original order.`
      : `Layout changed — ${parts.join("; ")}. Regenerate to restore it.`,
  };
}

// Instruction fed back to the model when the layout drifted.
export function structureRepairNote(original: string, diff: StructureDiff): string {
  const headings = extractHeadings(original);
  return [
    "Your previous output changed the résumé's layout, which is not allowed.",
    diff.detail,
    `Reproduce EXACTLY these section headings, with this exact wording and in this exact order:`,
    headings.map((h, i) => `${i + 1}. ${h}`).join("\n"),
    "Do not add, remove, rename or re-order any section. Only the content inside sections may change.",
  ].join("\n\n");
}
