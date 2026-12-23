// One source of truth for how a plain-text résumé is understood, shared by the
// PDF renderer and the DOCX template filler so they can never drift apart.

export function sanitizeText(s: string): string {
  return (s ?? "")
    .replace(/\r/g, "")
    .replace(/^#{1,6}\s*/gm, "")
    .replace(/[●○▪■‣⁃·∙]/g, "•")
    .replace(/[‐-―]/g, "-")
    .replace(/[‘’‛]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/…/g, "...")
    .replace(/ /g, " ")
    .replace(/[ -​]/g, " ")
    .replace(/[^\x09\x0A\x20-\xFF•]/g, "");
}

/** Résumés read better with bare links: https://www.x.com/y -> x.com/y */
/** Drop the **bold** markers, leaving plain text. */
export function stripBold(s: string): string {
  return s.replace(/\*\*(.*?)\*\*/g, "$1");
}

/** Split text on **bold** markers into runs a renderer can draw. */
export function inlineRuns(s: string): { text: string; bold: boolean }[] {
  const out: { text: string; bold: boolean }[] = [];
  const re = /\*\*(.+?)\*\*/g;
  let last = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(s))) {
    if (m.index > last) out.push({ text: s.slice(last, m.index), bold: false });
    out.push({ text: m[1], bold: true });
    last = m.index + m[0].length;
  }
  if (last < s.length) out.push({ text: s.slice(last), bold: false });
  return out.length ? out : [{ text: s, bold: false }];
}

export function tidyLinks(s: string): string {
  return s.replace(/https?:\/\//gi, "").replace(/\bwww\./gi, "").replace(/\/(?=\s|$)/g, "");
}

const EMAIL_RE = /[\w.+-]+@[\w-]+(?:\.[\w-]+)+/;
// Loose: a bare domain counts (contact lines are written that way).
const URL_RE = /(?:https?:\/\/)?(?:www\.)?[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,24}(?:\/[^\s]*)?/;
// Strict: body prose is full of "React.js" and "Node.js", so only an explicit
// scheme or a www. prefix may become a link there.
const STRICT_URL_RE = /(?:https?:\/\/|www\.)[^\s]+/;
const PHONE_RE = /\+?\d[\d\s().-]{6,}\d/;

/** The real destination behind a piece of contact text. Display text may be
 *  shortened (x.com/y) but the link must still be absolute, or a viewer
 *  resolves it against the file and reports "file not found". */
export function hrefFor(raw: string, strict = false): string | undefined {
  const t = raw.trim().replace(/[.,;:\u2022|]+$/, "");
  if (!t) return undefined;

  const em = t.match(EMAIL_RE);
  if (em) return `mailto:${em[0]}`;

  const um = t.match(strict ? STRICT_URL_RE : URL_RE);
  if (um) {
    const u = um[0].replace(/[.,;:)\]]+$/, "");
    return /^https?:\/\//i.test(u) ? u : `https://${u}`;
  }

  if (!strict) {
    const pm = t.match(PHONE_RE);
    if (pm && pm[0].replace(/\D/g, "").length >= 7) {
      return `tel:${pm[0].replace(/[^\d+]/g, "")}`;
    }
  }
  return undefined;
}

export type ContactPart = { text: string; href?: string };

/** Split a contact line on its separators, keeping each part's destination. */
export function splitContact(s: string): ContactPart[] {
  return s
    .split(/\s*[\u2022|]\s*/)
    .map((p) => p.trim())
    .filter(Boolean)
    .map((raw) => {
      const href = hrefFor(raw);
      return href ? { text: tidyLinks(raw), href } : { text: raw };
    });
}

export const DATE_RE = /\s+((?:(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\.?\s+)?\d{4}\s*(?:-|to)\s*(?:Present|Current|Now|Date|(?:(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\.?\s+)?\d{4}))\s*$/i;
export const REMOTE_RE = /\s*(\((?:Remote|Hybrid|On-?site)\)|\s(?:Remote|Hybrid))\s*$/i;
const HEADING_RE = /^(summary|profile|objective|about|skills?|technical skills?|core skills?|core competencies|competencies|experience|professional experience|work experience|employment|education|projects?|personal projects?|certifications?|awards?|publications?|languages?|interests?|volunteering|references?)\b/i;

/** Does this read like a real section name (SKILLS, EXPERIENCE, EDUCATION...)? */
export function isKnownSectionName(text: string): boolean {
  const t = text.trim();
  return HEADING_RE.test(t) && t.split(/\s+/).length <= 4;
}

export function isHeadingLine(line: string, index: number): boolean {
  // A model will happily write "**SKILLS**". Bold markers are formatting, never
  // part of the heading, and every guardrail depends on this answer.
  const l = stripBold(line.trim()).trim();
  if (!l || l.length > 60 || /^[•*\-]/.test(l)) return false;
  if (HEADING_RE.test(l) && l.split(/\s+/).length <= 4) return true;
  const letters = l.replace(/[^A-Za-z]/g, "");
  const caps = letters.length >= 3 && letters === letters.toUpperCase();
  return caps && l.split(/\s+/).length >= 2 && index >= 3;
}

/** "Adept Engineering Lagos, NG" -> head "Adept Engineering", tail "Lagos, NG" */
// Places that appear on a résumé's employer line without a comma, so
// "Adept Engineering USA" splits as cleanly as "Jak Technologies Lagos, NG".
const PLACES = new Set([
  "usa", "u.s.a.", "us", "u.s.", "uk", "u.k.", "uae", "eu", "emea", "apac", "latam",
  "nigeria", "ghana", "kenya", "egypt", "morocco", "rwanda", "tanzania", "uganda",
  "southafrica", "canada", "mexico", "brazil", "argentina", "chile", "colombia",
  "england", "scotland", "wales", "ireland", "france", "germany", "spain", "portugal",
  "italy", "netherlands", "belgium", "sweden", "norway", "denmark", "finland", "poland",
  "romania", "ukraine", "turkey", "greece", "switzerland", "austria", "czechia",
  "india", "pakistan", "bangladesh", "china", "japan", "korea", "singapore", "malaysia",
  "indonesia", "philippines", "vietnam", "thailand", "australia", "newzealand",
  "israel", "saudiarabia", "qatar", "kuwait", "jordan", "lebanon",
  // the common city-only spellings
  "london", "manchester", "dublin", "berlin", "paris", "madrid", "amsterdam", "lisbon",
  "lagos", "abuja", "accra", "nairobi", "cairo", "johannesburg", "capetown",
  "toronto", "vancouver", "montreal", "sydney", "melbourne", "dubai", "singapore",
  "bangalore", "bengaluru", "mumbai", "delhi", "hyderabad", "chennai", "pune",
  "remote", "worldwide", "global", "hybrid", "onsite",
]);

const isPlaceWord = (w: string) => PLACES.has(w.toLowerCase().replace(/[^a-z.]/g, ""));

export function splitLocation(line: string): { head: string; tail: string } | null {
  if (line.length > 70 || /[:;]/.test(line) || line.split(/\s+/).length > 9) return null;

  const c = line.lastIndexOf(",");
  if (c > 0) {
    const after = line.slice(c + 1).trim();
    if (/^[A-Z][A-Za-z.]{1,19}$/.test(after)) {
      const before = line.slice(0, c).trimEnd();
      const m = before.match(/\s([A-Z][A-Za-z.'\-]+)$/);
      if (m) {
        const head = before.slice(0, before.length - m[0].length).trim();
        if (head) return { head, tail: `${m[1]}, ${after}` };
      }
    }
    return null;
  }

  // No comma: "Adept Engineering USA", "Filly Coder Ghana". Only split when the
  // trailing word is a place we recognise, or the employer's own name goes with it.
  const words = line.trim().split(/\s+/);
  if (words.length < 2) return null;
  for (const take of [2, 1]) {
    if (words.length - take < 1) continue;
    const tail = words.slice(-take).join(" ");
    if (!tail.split(/\s+/).every(isPlaceWord)) continue;
    const head = words.slice(0, -take).join(" ");
    if (!head || !/[A-Za-z]/.test(head)) continue;
    return { head, tail };
  }
  return null;
}


export type Block =
  | { kind: "heading"; text: string }
  | { kind: "entry"; left: string; right: string; dates: boolean }
  | { kind: "bullet"; lead: string; rest: string }
  | { kind: "body"; text: string };

export type ResumeDoc = {
  name: string;
  title: string;
  contact: string;
  blocks: Block[];
};

/** Turn résumé text into the structure both renderers build from. */
export function parseResume(raw: string): ResumeDoc {
  const lines = sanitizeText(raw).split("\n").map((l) => l.trimEnd());
  let i = 0;
  const name = stripBold((lines[i] ?? "").trim());
  if (name) i++;

  let title = "";
  const t1 = stripBold((lines[i] ?? "").trim());
  if (t1 && !t1.includes("@") && !isHeadingLine(t1, i) && t1.length <= 52) { title = t1; i++; }

  let contact = "";
  const t2 = stripBold((lines[i] ?? "").trim());
  if (t2 && (t2.includes("@") || t2.includes("\u2022"))) { contact = t2; i++; }

  // A contact line that wrapped in the source arrives as a second line opening
  // with the separator — "\u2022 https://portfolio.dev". It is still the header,
  // not a skills bullet, so fold it back in.
  while (contact) {
    const next = stripBold((lines[i] ?? "").trim());
    if (!next || next.length > 90 || isHeadingLine(next, i)) break;
    const isContinuation = /^[\u2022\u25cf|]\s*\S/.test(next)
      && !/^[\u2022\u25cf|]\s*[^:]{2,40}:\s/.test(next)
      && /(@|https?:\/\/|www\.|\+?\d[\d\s().-]{6,}\d|[\w-]+\.(?:com|dev|io|net|app|me|co))/i.test(next);
    if (!isContinuation) break;
    contact = `${contact} ${next.replace(/^[\u2022\u25cf|]\s*/, "\u2022 ")}`.trim();
    i++;
  }

  const blocks: Block[] = [];
  for (; i < lines.length; i++) {
    const marked = lines[i].trim();          // keeps **bold** markers
    const t = stripBold(marked);             // plain text, for structure detection
    if (!t) continue;

    if (isHeadingLine(t, i)) { blocks.push({ kind: "heading", text: t }); continue; }

    const bullet = marked.match(/^[•*\-]\s+(.*)$/);
    if (bullet) {
      const body = bullet[1];
      const lead = body.match(/^((?:[^:]|:\/\/)[^:]{1,47}:)(?:\s+(.*))?$/);
      // The lead-in is drawn bold already, so its own markers are redundant.
      blocks.push({ kind: "bullet", lead: lead ? stripBold(lead[1]) : "", rest: lead ? (lead[2] ?? "") : body });
      continue;
    }

    // "Jak Technologies Lagos, Nigeria (Remote)" must split as
    // left="Jak Technologies", right="Lagos, Nigeria (Remote)" — so peel the
    // Remote marker off first and re-attach it to whatever the right side is.
    const rm = t.match(REMOTE_RE);
    const core = rm ? t.slice(0, t.length - rm[0].length).trim() : t;
    const remote = rm ? rm[1].trim() : "";
    const withRemote = (tail: string) => (remote ? `${tail} ${remote}`.trim() : tail);

    const dm = core.match(DATE_RE);
    if (dm) {
      blocks.push({
        kind: "entry",
        left: core.slice(0, core.length - dm[0].length).trim(),
        right: withRemote(dm[1].trim()),
        dates: true,
      });
      continue;
    }
    const lm = splitLocation(core);
    if (lm) {
      blocks.push({ kind: "entry", left: lm.head, right: withRemote(lm.tail), dates: false });
      continue;
    }
    if (remote) {
      blocks.push({ kind: "entry", left: core, right: remote, dates: false });
      continue;
    }

    // Text extracted from a PDF keeps the original hard line breaks, so a long
    // bullet arrives as a bullet followed by orphan lines. Those belong to the
    // bullet — glue them back on so the renderer re-wraps them under its
    // indent instead of drawing them out at the margin. A line that opens a
    // genuine new paragraph (previous bullet ended in a full stop, this one
    // starts with a capital) is left alone.
    const last = blocks[blocks.length - 1];
    if (last?.kind === "bullet") {
      const continues = !/[.!?]$/.test(last.rest.trim()) || /^[a-z(]/.test(t);
      if (continues) {
        last.rest = `${last.rest.trim()} ${marked.trim()}`.trim();
        continue;
      }
    }

    blocks.push({ kind: "body", text: marked });
  }
  return { name, title, contact, blocks };
}
