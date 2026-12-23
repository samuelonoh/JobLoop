// The shape of a cover letter, measured from a document rather than assumed.
//
// A template supplies arrangement: how it greets, how many paragraphs it runs
// to, roughly how long they are, and how it signs off. Those are facts we can
// count, so they are counted and handed to the writer as hard numbers instead
// of being left to its own sense of "concise".

const SIGN_OFF = /^(sincerely|regards|best regards|kind regards|yours (sincerely|faithfully|truly)|best|thank you|respectfully|warm regards|cheers)\b[,.]?$/i;
const SALUTATION = /^(dear|hello|hi|good (morning|afternoon|day)|to whom)\b/i;

export type CoverShape = {
  /** Body paragraphs between the salutation and the sign-off. */
  paragraphs: number;
  /** Words in those body paragraphs. */
  words: number;
  /** The greeting line as written, e.g. "Hello Hiring Manager,". */
  salutation: string;
  /** The closing word as written, e.g. "Sincerely,". */
  signOff: string;
  /** Lines after the sign-off — name, email, phone. */
  signature: string[];
};

/** Split text into paragraphs. A blank line separates them; where a document
 *  has none (PDF extraction often strips them), a line ending in a full stop
 *  followed by a new sentence is treated as the break. */
export function paragraphsOf(text: string): string[] {
  const clean = text.replace(/\r/g, "").trim();
  if (!clean) return [];

  const byBlank = clean.split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean);
  if (byBlank.length > 1) return byBlank.map((p) => p.replace(/\s*\n\s*/g, " "));

  // No blank lines: rebuild paragraphs from sentence ends at a line break.
  const lines = clean.split("\n").map((l) => l.trim()).filter(Boolean);
  const out: string[] = [];
  let buf: string[] = [];
  for (const line of lines) {
    buf.push(line);
    if (/[.!?][")']?$/.test(line)) { out.push(buf.join(" ")); buf = []; }
  }
  if (buf.length) out.push(buf.join(" "));
  return out;
}

/** Measure a cover letter's arrangement. */
export function coverShape(text: string): CoverShape {
  const lines = text.replace(/\r/g, "").split("\n").map((l) => l.trim());
  const nonEmpty = lines.filter(Boolean);

  const salutation = nonEmpty.find((l) => SALUTATION.test(l)) ?? "";
  const signOffAt = nonEmpty.findIndex((l) => SIGN_OFF.test(l));
  const signOff = signOffAt === -1 ? "" : nonEmpty[signOffAt];
  const signature = signOffAt === -1 ? [] : nonEmpty.slice(signOffAt + 1);

  // The body is everything between the greeting and the closing.
  const startAt = salutation ? nonEmpty.indexOf(salutation) + 1 : 0;
  const endAt = signOffAt === -1 ? nonEmpty.length : signOffAt;
  const body = nonEmpty.slice(startAt, Math.max(startAt, endAt)).join("\n");

  const paras = paragraphsOf(body);
  return {
    paragraphs: paras.length,
    words: body.split(/\s+/).filter(Boolean).length,
    salutation,
    signOff,
    signature,
  };
}

/** How the writer is told to match a template's arrangement. */
export function coverShapeBrief(shape: CoverShape): string {
  const lines = [
    `- Write exactly ${shape.paragraphs} body paragraphs between the greeting and the sign-off. Not ${shape.paragraphs - 1}, not ${shape.paragraphs + 1}.`,
    `- Aim for about ${shape.words} words across those paragraphs (within ~15%), so each paragraph has the same weight as the template's.`,
  ];
  if (shape.salutation) lines.push(`- Open with the same style of greeting as "${shape.salutation}", addressed to this employer.`);
  if (shape.signOff) lines.push(`- Close with "${shape.signOff}" followed by the candidate's name.`);
  if (shape.signature.length > 1) {
    lines.push(`- After the name, repeat the candidate's own contact lines (${shape.signature.length - 1} line(s): email, phone), taken from THEIR résumé.`);
  }
  return lines.join("\n");
}

/** Does a draft match the template's arrangement? Returns what is wrong. */
export function coverShapeFault(template: CoverShape, draft: CoverShape): string | null {
  if (template.paragraphs && draft.paragraphs !== template.paragraphs) {
    return `it has ${draft.paragraphs} body paragraph${draft.paragraphs === 1 ? "" : "s"} instead of the template's ${template.paragraphs}`;
  }
  if (template.words >= 150 && draft.words < template.words * 0.6) {
    return `it is ${draft.words} words against the template's ${template.words} — far too thin for this shape`;
  }
  return null;
}
