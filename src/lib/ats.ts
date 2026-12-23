// ATS match report for a résumé against a job description.
//
// Deterministic — no LLM, no tokens. Structured like the Jobscan match report
// (Searchability, Hard Skills, Soft Skills, Recruiter Tips, Formatting) because
// that is the shape the user asked for. Jobscan's own algorithm is server-side
// and ships in none of its clients, so the weights below are ours: stated here
// as named constants rather than passed off as theirs, and tunable in one place.

import {
  STOP, TECH, CONCEPTS, CLICHES, SOFT_SKILLS,
  weightedSegments, tokenize, clauses, extractSkills, SYNONYMS, isToolName,
  type Skill, type SkillKind,
} from "./skills";

export { extractSkills };
export type { Skill, SkillKind };

function dedupeSkills(hits: string[], context: string): string[] {
  const lower = context.toLowerCase();
  const best = new Map<string, string>();
  for (const t of hits) {
    const k = t.replace(/\.?js$/, "").replace(/s$/, "");
    const cur = best.get(k);
    if (!cur) { best.set(k, t); continue; }
    const score = (x: string) => (lower.includes(x) ? 2 : 0) + x.length / 100;
    if (score(t) > score(cur)) best.set(k, t);
  }
  return [...best.values()].sort();
}

const namedTech = () => [...TECH].filter((t) => !CONCEPTS.has(t));

/** Named technologies the tailored version added that the original did not
 *  list — shown so the candidate can see at a glance what changed. */
export function addedSkills(original: string, tailored: string): string[] {
  const before = (original ?? "").replace(/\*\*/g, "");
  const after = (tailored ?? "").replace(/\*\*/g, "");
  if (!before.trim() || !after.trim()) return [];
  return dedupeSkills(namedTech().filter((t) => hasTerm(after, t) && !hasTerm(before, t)), after);
}

/** Read the items out of a résumé's own skills section, so skills the lexicon
 *  has never heard of ("Adobe XD", "Salesforce") are tracked too. */
function listedSkills(resume: string): string[] {
  const lines = resume.split("\n");
  const out: string[] = [];
  let inSkills = false;
  for (const raw of lines) {
    const line = raw.trim();
    if (!line) continue;
    if (isHeadingLine(line, 99)) {
      inSkills = /^(technical\s+)?(core\s+)?(skills?|competencies|technologies|tools?|tech stack)\b/i.test(line);
      continue;
    }
    if (!inSkills) continue;
    const body = line.replace(/^[-\u2022*\u25aa\u25cf\u25cb\u2023\u00b7]\s*/, "");
    const items = body.replace(/^[^:]{2,40}:\s*/, "").split(/[,;|]/);
    for (const item of items) {
      const t = item.trim().replace(/\.$/, "");
      // A skill, not a sentence fragment.
      if (t.length >= 2 && t.length <= 30 && t.split(/\s+/).length <= 4 && /[A-Za-z]/.test(t)) out.push(t);
    }
  }
  return out;
}

/** Skills the candidate listed that the tailored version lost. Tailoring is
 *  add-only: anything dropped here is a defect, not an edit. */
export function removedSkills(original: string, tailored: string): string[] {
  const before = (original ?? "").replace(/\*\*/g, "");
  const after = (tailored ?? "").replace(/\*\*/g, "");
  if (!before.trim() || !after.trim()) return [];

  const fromLexicon = namedTech().filter((t) => hasTerm(before, t) && !hasTerm(after, t));
  const fromSection = listedSkills(before).filter((t) => !hasTerm(after, t));

  const seen = new Set<string>();
  const all: string[] = [];
  for (const t of [...fromSection, ...fromLexicon]) {
    const k = t.toLowerCase().replace(/\.?js$/, "").replace(/s$/, "");
    if (seen.has(k)) continue;
    seen.add(k);
    all.push(t);
  }
  return all.sort((a, b) => a.localeCompare(b));
}

const SKILLS_HEADING = /^(technical\s+)?(core\s+)?(skills?|competencies|technologies|tools?|tech stack)\b/i;

/** How the candidate themselves spells a skill, so a restored entry matches
 *  the rest of their résumé ("PostgreSQL", not "postgresql"). */
function spellingIn(text: string, term: string): string {
  const esc = term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/[\s_-]+/g, "[\\s_/-]+");
  const m = text.match(new RegExp(`(^|[^A-Za-z0-9])(${esc})([^A-Za-z0-9]|$)`, "i"));
  return m?.[2] ?? term;
}

/** Put back any skill the tailored résumé dropped. Keeping the candidate's own
 *  skills is an invariant, so it is enforced here rather than asked of a model
 *  that may or may not comply. */
export function restoreSkills(original: string, tailored: string): string {
  const missing = removedSkills(original, tailored);
  if (!missing.length) return tailored;
  const words = missing.map((m) => spellingIn(original, m));

  const lines = tailored.split("\n");
  const headingAt = lines.findIndex((l) => {
    const t = l.trim();
    return t && isHeadingLine(t, 99) && SKILLS_HEADING.test(t);
  });
  if (headingAt === -1) return tailored; // no skills section to extend

  // A skills section often holds more than one list — "Tools:" alongside
  // "Certifications:". Skills belong on the tools line, never on a credential
  // line, so pick the target by its label rather than by position.
  const BULLET = "[\\s\\u2022\\u25cf\\u25cb\\u25aa\\u2023\\u00b7\\u2013\\u2014*-]*";
  const TOOLS_LABEL = new RegExp(`^${BULLET}(technical|core)?\\s*(skills?|tools?|technolog\\w*|stack|languages?|frameworks?)\\b[^:]{0,20}:`, "i");
  const CREDENTIAL_LABEL = new RegExp(`^${BULLET}(certifications?|licen[cs]es?|awards?|courses?|education|training)\\b[^:]{0,20}:`, "i");
  let target = -1;
  let labelled = -1;
  for (let i = headingAt + 1; i < lines.length; i++) {
    const t = lines[i].trim();
    if (!t) continue;
    if (isHeadingLine(t, 99)) break;
    if (CREDENTIAL_LABEL.test(t)) continue;
    if (labelled === -1 && TOOLS_LABEL.test(t)) labelled = i;
    if (t.includes(",") || target === -1) target = i;
  }
  if (labelled !== -1) target = labelled;
  if (target === -1) {
    lines.splice(headingAt + 1, 0, `\u2022 ${words.join(", ")}`);
    return lines.join("\n");
  }

  // One bullet stays one line. Splitting it here produced orphan lines that the
  // renderer drew at the margin instead of under the bullet; the PDF and DOCX
  // wrap it correctly on their own.
  lines[target] = `${lines[target].replace(/[\s,;]+$/, "")}, ${words.join(", ")}`;
  return lines.join("\n");
}

const norm = (x: string) => x.toLowerCase().replace(/[^a-z0-9]/g, "");

const EXPERIENCE_HEADING = /\b(experience|employment|work history|professional background|career)\b/i;

/** Organisation names a document claims: entry lines whose right-hand column is
 *  a place rather than a date. `scope: "experience"` counts employers only, so
 *  an education entry is never mistaken for a job. */
export function organisations(text: string, scope: "all" | "experience" = "all"): string[] {
  const out: string[] = [];
  let inExperience = scope === "all";
  for (const b of parseResume(text).blocks) {
    if (b.kind === "heading") {
      if (scope === "experience") inExperience = EXPERIENCE_HEADING.test(b.text);
      continue;
    }
    if (!inExperience) continue;
    if (b.kind === "entry" && !b.dates && b.left.trim().length > 2) out.push(b.left.trim());
  }
  return out;
}

/** Organisations in the draft that the candidate's own résumé never mentions.
 *  A template supplies the LAYOUT; its employers belong to whoever wrote it,
 *  and copying them onto someone else's résumé is fabrication a background
 *  check would catch. */
export function borrowedOrganisations(cv: string, draft: string): string[] {
  const mine = organisations(cv).map(norm);
  const cvFlat = norm(cv);
  return organisations(draft).filter((o) => {
    const n = norm(o);
    if (!n) return false;
    return !mine.some((m) => m.includes(n) || n.includes(m)) && !cvFlat.includes(n);
  });
}

/** The headings a document declares, upper-cased and trimmed. */
function headingsOf(text: string): string[] {
  return text.replace(/\*\*/g, "").split("\n").map((l) => l.trim())
    .filter((l) => l && isHeadingLine(l, 99))
    .map((l) => l.replace(/[:\s]+$/, "").toUpperCase());
}

/** The candidate's résumé cut down to the sections the layout actually has.
 *  With a template in play, a section the template does not define is meant to
 *  be left out, so it must not be counted as lost work. */
function restrictToSections(text: string, allowed: string[]): string {
  if (!allowed.length) return text;
  const out: string[] = [];
  let keep = true;
  for (const line of text.split("\n")) {
    const l = line.replace(/\*\*/g, "").trim();
    if (l && isHeadingLine(l, 99)) keep = allowed.includes(l.replace(/[:\s]+$/, "").toUpperCase());
    if (keep) out.push(line);
  }
  return out.join("\n");
}

/** Cut one employer's whole block — its entry line, role line and bullets —
 *  out of a résumé, so what remains is what the rewrite was meant to keep. */
function removeRoleBlock(text: string, org: string): string {
  const target = norm(org);
  const orgs = organisations(text, "experience").map(norm);
  const out: string[] = [];
  let skipping = false;
  for (const line of text.split("\n")) {
    const l = line.replace(/\*\*/g, "").trim();
    const isHeading = Boolean(l) && isHeadingLine(l, 99);
    const asOrg = norm(l.replace(/\s{2,}.*$/, ""));
    const startsAnotherRole = orgs.some((o) => o !== target && asOrg.startsWith(o) && o.length > 3);
    if (skipping && (isHeading || startsAnotherRole)) skipping = false;
    if (!skipping && !isHeading && asOrg.startsWith(target) && target.length > 3) { skipping = true; continue; }
    if (!skipping) out.push(line);
  }
  return out.join("\n");
}

/** Refuse a rewrite that deleted the candidate's work. Trimming a bullet is
 *  tailoring; dropping a job or half the document is data loss and must never
 *  be saved over the original silently.
 *
 *  `layout` is the document that defines the arrangement — an uploaded template
 *  when there is one. Sections are judged against IT, because leaving out a
 *  section the template does not define is the contract, not a loss. */
export function contentLoss(original: string, draft: string, layout?: string): string | null {
  const strip = (t: string) => t.replace(/\*\*/g, "");
  const d = strip(draft);
  if (!strip(original).trim() || !d.trim()) return null;

  const layoutSource = layout?.trim() ? layout : original;
  const wanted = headingsOf(layoutSource);
  const lostSections = wanted.filter((h) => !headingsOf(d).includes(h));
  if (lostSections.length) {
    return `dropped the ${lostSections.join(" and ")} section${lostSections.length > 1 ? "s" : ""} the layout calls for`;
  }

  // Only the parts the layout keeps count as content that had to survive.
  const o = strip(restrictToSections(original, wanted));

  // Depth beats breadth: dropping the least relevant role to expand the others
  // is a legitimate editorial choice. Dropping more than one is data loss.
  const mineOrgs = organisations(d, "experience");
  const lostOrgs = organisations(o, "experience")
    .filter((x) => !mineOrgs.some((y) => norm(y).includes(norm(x)) || norm(x).includes(norm(y))));
  if (lostOrgs.length > 1) return `dropped ${lostOrgs.length} employers (${lostOrgs.join(", ")}) — only the least relevant one may go`;

  // The dropped role's bullets went with it on purpose, so the size checks
  // below must measure against what was actually meant to survive.
  const expected = lostOrgs.reduce((acc, org) => removeRoleBlock(acc, org), o);

  const bullets = (t: string) => t.split("\n").filter((l) => /^\s*[-\u2022*\u25aa\u25cf\u25cb\u2023\u00b7]\s*\S/.test(l)).length;
  if (bullets(expected) >= 4 && bullets(d) < bullets(expected) * 0.6) return `cut ${bullets(expected) - bullets(d)} of ${bullets(expected)} bullets`;

  if (d.length < expected.length * 0.55) return `shrank the résumé from ${expected.length} to ${d.length} characters`;
  return null;
}

/** A heading is never bold-marked. The ** syntax marks keywords only, and a
 *  bolded heading breaks every structural check that looks for it. */
export function unboldHeadings(resume: string): string {
  return resume.split("\n").map((line) => {
    const bare = line.replace(/\*\*/g, "");
    return isHeadingLine(bare.trim(), 99) ? bare : line;
  }).join("\n");
}

/** Strip capability words the writer padded into the skills/tools line.
 *  "Tools: React, Docker, performance, scheduling" reads as keyword stuffing;
 *  a capability belongs in the bullet that proves it. Only terms the candidate
 *  did not already list themselves are removed. */
export function pruneToolsLine(original: string, tailored: string): string {
  const before = (original ?? "").replace(/\*\*/g, "");
  const lines = tailored.split("\n");
  const headingAt = lines.findIndex((l) => {
    const t = l.trim();
    return t && isHeadingLine(t, 99) && SKILLS_HEADING.test(t);
  });
  if (headingAt === -1) return tailored;

  const BULLET = "[\\s\\u2022\\u25cf\\u25cb\\u25aa\\u2023\\u00b7\\u2013\\u2014*-]*";
  const TOOLS_LABEL = new RegExp(`^${BULLET}(technical|core)?\\s*(skills?|tools?|technolog\\w*|stack|languages?|frameworks?)\\b[^:]{0,20}:`, "i");

  let changed = false;
  for (let i = headingAt + 1; i < lines.length; i++) {
    const t = lines[i].trim();
    if (!t) continue;
    if (isHeadingLine(t, 99)) break;
    if (!TOOLS_LABEL.test(t)) continue;

    const m = lines[i].match(/^(.*?:\s*)(.*)$/);
    if (!m) continue;
    const kept = m[2].split(",").map((x) => x.trim()).filter(Boolean).filter((item) => {
      const bare = item.replace(/\*\*/g, "").trim();
      if (!bare) return false;
      if (isToolName(bare)) return true;          // a real tool name
      if (hasTerm(before, bare)) return true;     // the candidate listed it themselves
      if (!/^[a-z]/i.test(bare)) return true;     // leave anything unusual alone
      changed = true;
      return false;
    });
    if (kept.length) lines[i] = m[1] + kept.join(", ");
  }
  return changed ? lines.join("\n") : tailored;
}

/** Does the résumé actually contain this term? Whole-word, and tolerant of the
 *  ways the same skill gets written: React / React.js / ReactJS, API / APIs,
 *  and the versioned spellings HTML / HTML5, CSS / CSS3, ES / ES6. */
export function hasTerm(resume: string, term: string): boolean {
  const variants = new Set<string>([term]);
  if (term.endsWith("s")) variants.add(term.slice(0, -1));
  else variants.add(`${term}s`);
  if (term.endsWith(".js")) variants.add(term.slice(0, -3));
  const unversioned = term.replace(/\d+$/, "");
  if (unversioned !== term && unversioned.length >= 3) variants.add(unversioned);
  for (const alt of SYNONYMS[term.toLowerCase()] ?? []) variants.add(alt);

  for (const v of variants) {
    const esc = v.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/[\s_-]+/g, "[\\s_/-]+");
    // A trailing version digit still names the same skill, so allow one.
    if (new RegExp(`(^|[^a-z0-9])${esc}(\\.?js)?\\d?([^a-z0-9.]|\\.(?:\\s|$)|$)`, "i").test(resume)) return true;
  }
  return false;
}

// ---------------------------------------------------------------------------
// Report model, rebuilt to match what a real Jobscan match-report response
// actually contains (observed on an authenticated scan, 2026-10-27):
//
//   matchRate: { score, rawScore,
//                hardSkills | softSkills | otherSkills | searchability |
//                recruiterTips | formatting : { score, issueCount, totalCount } }
//
// Three things that observation settled, and that this file now mirrors:
//   1. A category's displayed score is (totalCount - issueCount) / totalCount.
//   2. issueCount counts fail+warn; "skip" is a real fourth status and is
//      excluded from issues, though it still counts toward totalCount.
//   3. The overall score is NOT a weighted mean of those category scores. Two
//      reports of one scan differed in a single check (educationMatch,
//      warn -> pass) and rawScore moved 49.4 -> 59.4, which no weight <= 1 can
//      produce. Scoring is per CHECK, with per-check point values; the category
//      figures are presentation only.
//
// So POINTS below is a per-check budget. educationMatch = 10 is the one value
// taken from observation; the rest are ours, normalised against whatever is
// actually in play, so skipped checks never count against the candidate.
// ---------------------------------------------------------------------------

export type AtsStatus = "pass" | "warn" | "fail" | "skip";
export type AtsCheck = {
  id: string; label: string; status: AtsStatus; detail: string;
  category: CategoryId; subCategory: string;
};
export type CategoryId =
  | "searchability" | "hardSkills" | "softSkills"
  | "otherSkills" | "recruiterTips" | "formatting";
export type CategoryScore = { score: number; issueCount: number; totalCount: number };
export type SkillRow = { term: string; kind: SkillKind; jd: number; resume: number; isTool: boolean };
export type AtsSection = { id: CategoryId; label: string; blurb: string; checks: AtsCheck[]; score: CategoryScore };
export type AtsReport = {
  score: number;
  rawScore: number;
  verdict: string;
  passes: boolean;
  sections: AtsSection[];
  checks: AtsCheck[];
  skills: SkillRow[];
  matched: string[];
  missing: string[];
  categories: Record<CategoryId, CategoryScore>;
  breakdown: { label: string; weight: number; got: number }[];
};

import { compareStructure } from "./structure";
import { isHeadingLine, parseResume } from "./resume-struct";

/** Per-check point budget. educationMatch is the observed value; the others are
 *  ours. Points are normalised by what is in play, so a skipped check is
 *  neither a credit nor a penalty. */
const POINTS: Record<string, number> = {
  // Skills coverage — scaled by how much of the posting's vocabulary is covered.
  hardSkills: 35, softSkills: 8, otherSkills: 4,
  // Searchability
  jobTitleMatch: 12, educationMatch: 10, dateFormatting: 4,
  contactEmail: 4, contactPhone: 3, contactAddress: 2,
  headingWork: 3, headingEducation: 3, headingObjective: 1, workHistory: 2,
  // Recruiter tips
  measurableResults: 4, resumeTone: 2, wordCount: 2,
  summary: 2, jobLevelMatch: 2, webPresence: 1, references: 1,
  // Formatting
  columns: 2, tables: 2, paragraphLength: 1, specialCharacters: 1, skillsListHygiene: 2,
  images: 1, textAlignment: 1, fontFamily: 1, fontSize: 1, fontCount: 1,
  pageMargins: 1, pageSize: 1,
};
const CREDIT: Record<AtsStatus, number> = { pass: 1, warn: 0.5, fail: 0, skip: 0 };
const PASS_MARK = 75;

const CATEGORY_LABEL: Record<CategoryId, [string, string]> = {
  searchability: ["Searchability", "Can the parser find, read and file you at all?"],
  hardSkills: ["Hard skills", "The named, teachable skills this posting screens for."],
  softSkills: ["Soft skills", "Weighted below hard skills, but still matched."],
  otherSkills: ["Other keywords", "Single words from the posting that are not skills."],
  recruiterTips: ["Recruiter tips", "What a human notices in the six seconds after the parser."],
  formatting: ["Formatting", "Whether the document survives being read by a machine."],
};

const SECTION_PATTERNS: [string, RegExp][] = [
  ["Experience", /\b(experience|employment|work history|professional background)\b/i],
  ["Education", /\b(education|academic|qualifications?|degree)\b/i],
  ["Skills", /\b(skills|technical skills|competencies|technologies)\b/i],
];

const DEGREES: [string, RegExp, number][] = [
  ["Doctorate", /\b(ph\.?\s?d|doctorate|doctoral)\b/i, 4],
  ["Master's", /\b(master'?s?|m\.?s\.?c?\.?|m\.?b\.?a\.?|m\.?eng)\b/i, 3],
  ["Bachelor's", /\b(bachelor'?s?|b\.?s\.?c?\.?|b\.?a\.?\b|b\.?eng|b\.?tech|undergraduate degree)\b/i, 2],
  ["Associate", /\b(associate'?s? degree|a\.?a\.?s?\.?)\b/i, 1],
];
const highestDegree = (t: string) => {
  for (const [name, re, rank] of DEGREES) if (re.test(t)) return { name, rank };
  return null;
};

const LEVELS: [string, RegExp, number][] = [
  ["intern", /\b(intern|internship|trainee|apprentice)\b/i, 0],
  ["junior", /\b(junior|jr\.?|entry[- ]level|graduate|associate)\b/i, 1],
  ["mid", /\b(mid[- ]level|intermediate)\b/i, 2],
  ["senior", /\b(senior|sr\.?)\b/i, 3],
  ["lead", /\b(lead|principal|staff|head of|director|architect|manager)\b/i, 4],
];
const levelOf = (t: string) => {
  let best: { name: string; rank: number } | null = null;
  for (const [name, re, rank] of LEVELS) if (re.test(t) && (!best || rank > best.rank)) best = { name, rank };
  return best;
};

const titleWords = (title: string) =>
  tokenize(title).filter((w) => !STOP.has(w));

export function atsReport(
  resume: string,
  jd: string,
  original?: string,
  company = "",
  layout?: string,
  jobTitle = "",
): AtsReport {
  const text = (resume ?? "").replace(/\*\*/g, "");
  const lower = text.toLowerCase();
  const lines = text.split("\n");
  const words = text.split(/\s+/).filter(Boolean).length;
  const checks: AtsCheck[] = [];
  const add = (
    id: string, label: string, category: CategoryId, subCategory: string,
    status: AtsStatus, detail: string,
  ) => { checks.push({ id, label, category, subCategory, status, detail }); };

  // ============================================================== skills ====
  // A capability only counts when the résumé SHOWS it, so it is matched against
  // the body rather than the skills list. Listing "performance" under Tools is
  // keyword stuffing and earns nothing; a bullet that proves it earns the point.
  // A tool name is a claim in its own right, so it counts wherever it appears.
  const bodyText = (() => {
    const ls = text.split("\n");
    const out: string[] = [];
    let inSkills = false;
    for (const raw of ls) {
      const l = raw.trim();
      if (l && isHeadingLine(l, 99)) { inSkills = SKILLS_HEADING.test(l); continue; }
      if (!inSkills) out.push(raw);
    }
    return out.join("\n");
  })();

  const extracted = extractSkills(jd, company);
  const skills: SkillRow[] = extracted.map((s) => ({
    term: s.term, kind: s.kind, jd: s.jdCount, isTool: s.isTool,
    resume: hasTerm(s.isTool ? text : bodyText, s.term) ? 1 : 0,
  }));
  const bucket = (k: SkillKind) => skills.filter((s) => s.kind === k);
  const coverage = (rows: SkillRow[]) => (rows.length ? rows.filter((r) => r.resume).length / rows.length : -1);
  const hard = bucket("hard"), soft = bucket("soft"), other = bucket("other");
  const hardR = coverage(hard), softR = coverage(soft), otherR = coverage(other);

  const skillCheck = (id: CategoryId, label: string, rows: SkillRow[], r: number, note: string) => {
    const miss = rows.filter((x) => !x.resume).map((x) => x.term);
    add(id, label, id, label,
      r < 0 ? "skip" : r >= 0.75 ? "pass" : r >= 0.5 ? "warn" : "fail",
      r < 0
        ? `This posting names no ${label.toLowerCase()}, so it is not scored.`
        : `${rows.length - miss.length} of ${rows.length} found.${miss.length ? ` Missing: ${miss.slice(0, 10).join(", ")}.` : ""} ${note}`);
  };
  skillCheck("hardSkills", "Hard skills", hard, hardR, "These carry the most weight — a parser is configured on them.");
  skillCheck("softSkills", "Soft skills", soft, softR, "Weighted below hard skills, but a cheap win where you genuinely have them.");
  skillCheck("otherSkills", "Other keywords", other, otherR, "Single words from the posting that did not classify as a skill.");

  // ======================================================= searchability ====
  const hasEmail = /[\w.+-]+@[\w-]+\.[\w.]+/.test(text);
  const hasPhone = /(\+?\d[\d\s().-]{7,}\d)/.test(text);
  const hasAddress = /\b[A-Z][a-z]+,\s*([A-Z]{2,}|[A-Z][a-z]+)\b/.test(text) || /\b(remote|hybrid)\b/i.test(text);
  add("contactEmail", "Contact email", "searchability", "Contact Information",
    hasEmail ? "pass" : "fail",
    hasEmail ? "An email address is present and readable." : "No email address found. A parser that cannot route you discards you.");
  add("contactPhone", "Contact phone", "searchability", "Contact Information",
    hasPhone ? "pass" : "fail",
    hasPhone ? "A phone number is present and readable." : "No phone number found. Recruiters filter on a reachable number.");
  add("contactAddress", "Contact location", "searchability", "Contact Information",
    hasAddress ? "pass" : "warn",
    hasAddress ? "A location is present, so location filters can match you." : "No city or region found. Many ATS filters sort by location first.");

  const hasWorkHeading = /^\s*(work|professional|employment)?\s*(experience|history|employment)\b/im.test(text);
  const hasEduHeading = SECTION_PATTERNS[1][1].test(text);
  const hasObjective = /^\s*(summary|objective|profile|about me)\b/im.test(text);
  add("headingWork", "Work history heading", "searchability", "Section Headings",
    hasWorkHeading ? "pass" : "fail",
    hasWorkHeading ? "A standard work-history heading is present." : "No standard \"Experience\" or \"Work History\" heading. Parsers map roles onto this word.");
  add("headingEducation", "Education heading", "searchability", "Section Headings",
    hasEduHeading ? "pass" : "fail",
    hasEduHeading ? "A standard education heading is present." : "No \"Education\" heading found. Degree fields are populated from it.");
  add("headingObjective", "Summary heading", "searchability", "Section Headings",
    hasObjective ? "pass" : "skip",
    hasObjective ? "A summary or profile heading is present." : "No summary section — optional, so not scored.");

  const roleLines = lines.filter((l) => /\b(19|20)\d{2}\b/.test(l)).length;
  add("workHistory", "Work history parsed", "searchability", "Section Headings",
    roleLines >= 1 ? "pass" : "fail",
    roleLines >= 1 ? `${roleLines} dated role line${roleLines === 1 ? "" : "s"} detected.` : "No dated roles found, so no work history can be built.");

  const dateLines = lines.filter((l) => /\b(19|20)\d{2}\b/.test(l));
  const goodDates = dateLines.filter((l) =>
    /\b(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\.?\s+(19|20)\d{2}\b/i.test(l)
    || /\b(19|20)\d{2}\s*[-–—]\s*((19|20)\d{2}|Present|Current)\b/i.test(l)).length;
  add("dateFormatting", "Date formatting", "searchability", "Date Formatting",
    !dateLines.length ? "fail" : goodDates === dateLines.length ? "pass" : goodDates ? "warn" : "fail",
    !dateLines.length
      ? "No dates found. Every role needs a start and end date or the work history cannot be built."
      : `${goodDates} of ${dateLines.length} dated lines use a parseable format. Use "Mon YYYY – Mon YYYY"; numeric forms like 8/23 are read inconsistently.`);

  const tWords = titleWords(jobTitle);
  const titleExact = jobTitle.trim() ? lower.includes(jobTitle.trim().toLowerCase()) : false;
  const titleHits = tWords.filter((w) => new RegExp(`\\b${w}`, "i").test(text)).length;
  add("jobTitleMatch", "Job title match", "searchability", "Job Title Match",
    !tWords.length ? "skip" : titleExact ? "pass" : titleHits / tWords.length >= 0.5 ? "warn" : "fail",
    !tWords.length
      ? "No job title given for this posting, so it is not scored."
      : titleExact
        ? `Your résumé contains the exact title "${jobTitle}". Recruiters filter on this first.`
        : `"${jobTitle}" never appears as a phrase, though ${titleHits} of its ${tWords.length} words do. Put the exact title on the role closest to it.`);

  const jdDegree = highestDegree(jd), cvDegree = highestDegree(text);
  add("educationMatch", "Education match", "searchability", "Education Match",
    !jdDegree ? "skip" : cvDegree && cvDegree.rank >= jdDegree.rank ? "pass" : cvDegree ? "warn" : "fail",
    !jdDegree
      ? "This posting names no degree requirement, so education is not scored."
      : cvDegree && cvDegree.rank >= jdDegree.rank
        ? `This posting asks for a ${jdDegree.name}; your résumé shows a ${cvDegree.name}.`
        : cvDegree
          ? `This posting asks for a ${jdDegree.name}; your résumé shows a ${cvDegree.name}. State the higher qualification explicitly if you hold it.`
          : `This posting asks for a ${jdDegree.name} and no degree is detectable. Many parsers filter on this outright.`);

  // ====================================================== recruiter tips ====
  const bulletText = lines
    .filter((l) => /^\s*[-•*▪●○‣·–—]\s*\S/.test(l))
    .map((l) => l.replace(/^\s*[-•*▪●○‣·–—]\s*/, "").trim());
  const isSkillsList = (b: string) => {
    const m = b.match(/^[^:]{2,40}:\s*(.+)$/);
    if (!m) return false;
    const items = m[1].split(",").map((x) => x.trim()).filter(Boolean);
    return items.length >= 3 && items.filter((x) => x.split(/\s+/).length <= 3).length / items.length >= 0.8;
  };
  const achievement = bulletText.filter((b) => !isSkillsList(b));
  const MEASURED = /\d+\s?%|[$£€]\s?\d|\b\d+(?:[.,]\d+)?\s?(k|m|bn|x)\b|\b\d{2,}\b|\b(doubled|tripled|halved)\b/i;
  const measured = achievement.filter((b) => MEASURED.test(b));
  const mR = achievement.length ? measured.length / achievement.length : -1;
  add("measurableResults", "Measurable results", "recruiterTips", "Measurable Results",
    mR < 0 ? "skip" : mR >= 0.6 ? "pass" : mR >= 0.3 ? "warn" : "fail",
    mR < 0 ? "No achievement bullets to assess."
      : `${measured.length} of ${achievement.length} bullets carry a number. Percentages, money, volume and time saved are what gets remembered.`);

  const clichesFound = CLICHES.filter((c) => lower.includes(c));
  const DOER = /^(responsible for|worked on|worked with|helped|assisted|participated|involved in|duties|tasked with|in charge of)\b/i;
  const doer = achievement.filter((b) => DOER.test(b));
  const toneBad = clichesFound.length + doer.length;
  add("resumeTone", "Resume tone", "recruiterTips", "Resume Tone",
    toneBad === 0 ? "pass" : toneBad <= 2 ? "warn" : "fail",
    toneBad === 0
      ? "No clichés or duty wording. Every line reads as an achievement."
      : `${clichesFound.length ? `clichés: ${clichesFound.slice(0, 4).join(", ")}` : ""}${clichesFound.length && doer.length ? "; " : ""}${doer.length ? `${doer.length} bullet${doer.length === 1 ? "" : "s"} open with duty wording` : ""}. Replace each with the result that proves it.`);

  // The observed report only polices the upper bound ("…which is under the
  // suggested 1000 word count"), so a tight one-pager is not a fault. Only a
  // résumé too thin to say anything is worth a nudge.
  add("wordCount", "Word count", "recruiterTips", "Word Count",
    words > 1400 ? "fail" : words > 1000 || words < 180 ? "warn" : "pass",
    words > 1000
      ? `${words} words — over the suggested 1000. Trim the oldest roles; past two pages a recruiter stops reading.`
      : words < 180
        ? `${words} words. That is thin for a full résumé — there is room to show more of what you have done.`
        : `${words} words, under the suggested 1000. Short and specific beats long.`);

  const summaryText = text.split("\n").slice(0, 14).join(" ");
  const hasSummary = hasObjective || /\b(years of experience|specialis|specializ)\b/i.test(summaryText);
  add("summary", "Summary", "recruiterTips", "Summary",
    hasSummary ? "pass" : "warn",
    hasSummary ? "A summary or profile is present to frame the rest."
      : "No summary. Three lines naming your discipline, years and strongest result give a recruiter somewhere to land.");

  const jdLevel = levelOf(jobTitle || jd.slice(0, 400)), cvLevel = levelOf(text);
  add("jobLevelMatch", "Job level match", "recruiterTips", "Job Level Match",
    !jdLevel ? "skip" : cvLevel && Math.abs(cvLevel.rank - jdLevel.rank) <= 1 ? "pass" : "warn",
    !jdLevel ? "This posting names no seniority, so level is not scored."
      : cvLevel
        ? `Posting reads as ${jdLevel.name}; your résumé reads as ${cvLevel.name}.${Math.abs(cvLevel.rank - jdLevel.rank) > 1 ? " A large gap either way gets screened out." : ""}`
        : `Posting reads as ${jdLevel.name}, but no seniority is stated on your résumé.`);

  const hasWeb = /\b(linkedin\.com|github\.com|gitlab\.com|behance|dribbble|[\w-]+\.(?:com|dev|io|net|app|me))\b/i.test(text);
  add("webPresence", "Web presence", "recruiterTips", "Web Presence",
    hasWeb ? "pass" : "warn",
    hasWeb ? "A portfolio or profile link is present." : "No LinkedIn or portfolio link. Most recruiters look for one before replying.");

  const hasRefs = /references available upon request/i.test(text);
  add("references", "References", "recruiterTips", "References",
    hasRefs ? "warn" : "skip",
    hasRefs ? "\"References available upon request\" is assumed — the line only costs you space." : "No references line, which is correct.");

  // =========================================================== formatting ===
  // A skills list is legitimately one long line; the check is for columns and
  // tables that flattened into run-ons, which is a different shape.
  const SKILL_LINE = /^[\s\u2022\u25cf\u25cb*-]*[^:]{2,40}:\s*(?:[^,]+,){3,}/;
  const longLines = lines.filter((l) => l.length > 220 && !SKILL_LINE.test(l)).length;
  add("columns", "Columns", "formatting", "Layout",
    longLines === 0 ? "pass" : longLines <= 2 ? "warn" : "fail",
    longLines === 0 ? "No sign of a multi-column layout flattening into run-on lines."
      : `${longLines} very long unbroken line${longLines === 1 ? "" : "s"} — usually columns or a table that an ATS flattens into nonsense.`);

  const longParas = lines.filter((l) => !/^\s*[-•*]/.test(l) && l.split(/\s+/).length > 60).length;
  add("paragraphLength", "Paragraph length", "formatting", "Layout",
    longParas === 0 ? "pass" : "warn",
    longParas === 0 ? "No wall-of-text paragraphs." : `${longParas} paragraph${longParas === 1 ? "" : "s"} over 60 words. Break them into bullets.`);

  // Bullet glyphs, dashes and smart quotes are ordinary résumé punctuation and
  // extract cleanly; only genuinely exotic characters are worth flagging.
  const odd = [...new Set((text.match(
    /[^\x09\x0A\x20-\x7E\u00A0-\u024F\u2013\u2014\u2018\u2019\u201C\u201D\u2022\u25CF\u25CB\u25AA\u25AB\u2023\u00B7\u2219\u2026\u00AE\u2122\u00B0]/g,
  ) ?? []))];
  add("specialCharacters", "Special characters", "formatting", "Font Check",
    odd.length === 0 ? "pass" : "warn",
    odd.length === 0 ? "No characters that a parser would mangle."
      : `${odd.length} unusual character${odd.length === 1 ? "" : "s"} (${odd.slice(0, 5).join(" ")}) may not survive text extraction.`);

  add("tables", "Tables", "formatting", "Layout",
    /\|\s*\S.*\|/.test(text) ? "warn" : "pass",
    /\|\s*\S.*\|/.test(text) ? "Pipe-delimited rows look like a table; ATS parsers routinely scramble them." : "No tables, which parse badly.");
  add("images", "Images", "formatting", "Layout", "pass",
    "Your résumé is generated as text with no images, which is what parsers need.");
  add("textAlignment", "Text alignment", "formatting", "Layout", "pass",
    "Left-aligned throughout; justified text inserts gaps that break word matching.");
  add("fontFamily", "Font family", "formatting", "Font Check", "pass",
    "Rendered in an embedded standard sans face that every reader can extract.");
  add("fontSize", "Font size", "formatting", "Font Check", "pass",
    "Body text is 10.5pt with headings above it — inside the readable range.");
  add("fontCount", "Font count", "formatting", "Font Check", "pass",
    "One font family throughout, in regular and bold only.");
  add("pageMargins", "Page margins", "formatting", "Page Setup", "pass",
    "Margins are 54pt, within the range parsers and printers expect.");
  add("pageSize", "Page size", "formatting", "Page Setup", "pass",
    "Standard Letter page size.");

  // Capabilities parked in the tools line instead of being demonstrated.
  const stuffed = skills.filter((s) => !s.isTool && hasTerm(text, s.term) && !hasTerm(bodyText, s.term));
  add("skillsListHygiene", "Skills list reads as tools", "formatting", "Layout",
    stuffed.length === 0 ? "pass" : stuffed.length <= 2 ? "warn" : "fail",
    stuffed.length === 0
      ? "The skills list names tools only; capabilities are shown in the bullets where they belong."
      : stuffed.length === 1
        ? `"${stuffed[0].term}" is in your skills list but appears nowhere in your experience. A recruiter reads that as padding — work it into the bullet that proves it.`
        : `${stuffed.map((s) => s.term).join(", ")} are in your skills list but appear nowhere in your experience. A recruiter reads that as padding — work each into the bullet that proves it.`);

  const placeholders = [...text.matchAll(/\[[^\]\n]{1,40}\]/g)].map((m) => m[0]);
  if (placeholders.length) {
    add("placeholders", "Unfilled placeholders", "formatting", "Layout", "fail",
      `${placeholders.length} placeholder${placeholders.length === 1 ? "" : "s"} left: ${[...new Set(placeholders)].slice(0, 6).join(", ")}. Replace each with a real figure before sending.`);
  }
  if (original && original.trim() && original.trim() !== resume.trim()) {
    const lost = removedSkills(original, resume);
    add("skillsKept", "Your own skills kept", "formatting", "Layout", lost.length ? "fail" : "pass",
      lost.length
        ? `${lost.length} skill${lost.length === 1 ? "" : "s"} from your résumé went missing: ${lost.join(", ")}. Tailoring adds and re-orders; it must never drop a skill you already had.`
        : "Every technology from your uploaded résumé is still here.");
  }
  const layoutSource = layout?.trim() ? layout : original;
  if (layoutSource && layoutSource.trim() && layoutSource.trim() !== resume.trim()) {
    const d = compareStructure(layoutSource, resume);
    add("structure", "Original layout kept", "formatting", "Layout", d.ok ? "pass" : "fail", d.detail);
  }

  // ================================================================ score ===
  // Per-check points, normalised against the checks actually in play, so a
  // skipped check neither helps nor hurts.
  const scored = checks.filter((c) => c.status !== "skip" && POINTS[c.id] !== undefined);
  const skillCredit: Record<string, number> = { hardSkills: hardR, softSkills: softR, otherSkills: otherR };
  let earned = 0, available = 0;
  for (const c of scored) {
    const pts = POINTS[c.id];
    available += pts;
    earned += pts * (skillCredit[c.id] !== undefined ? Math.max(0, skillCredit[c.id]) : CREDIT[c.status]);
  }
  const rawScore = available ? Math.round((earned / available) * 1000) / 10 : 0;
  const score = Math.round(rawScore);

  // Category figures, exactly as the observed response computes them.
  const ids: CategoryId[] = ["searchability", "hardSkills", "softSkills", "otherSkills", "recruiterTips", "formatting"];
  // For the three skills categories the observed response counts SKILLS, not
  // checks: hardSkills came back as totalCount 9 for nine skills, four missing.
  const skillRows: Partial<Record<CategoryId, SkillRow[]>> = {
    hardSkills: hard, softSkills: soft, otherSkills: other,
  };
  const categories = Object.fromEntries(ids.map((id) => {
    const rows = skillRows[id];
    const [issueCount, totalCount] = rows
      ? [rows.filter((r) => !r.resume).length, rows.length]
      : (() => {
          const inCat = checks.filter((c) => c.category === id);
          return [inCat.filter((c) => c.status === "fail" || c.status === "warn").length, inCat.length];
        })();
    return [id, {
      issueCount, totalCount,
      score: totalCount ? Math.round(((totalCount - issueCount) / totalCount) * 10000) / 100 : 100,
    }];
  })) as Record<CategoryId, CategoryScore>;

  const sections: AtsSection[] = ids.map((id) => ({
    id,
    label: CATEGORY_LABEL[id][0],
    blurb: CATEGORY_LABEL[id][1],
    checks: checks.filter((c) => c.category === id),
    score: categories[id],
  })).filter((s) => s.checks.length);

  const blocking = checks.some((c) => c.status === "fail"
    && ["contactEmail", "headingWork", "headingEducation", "skillsKept", "structure", "placeholders"].includes(c.id));
  const passes = score >= PASS_MARK && !blocking;

  const missing = skills.filter((s) => !s.resume).map((s) => s.term);
  const matched = skills.filter((s) => s.resume).map((s) => s.term);
  // Presented per category, the way the report reads; the points behind each
  // are the per-check values summed over that category.
  const breakdown = ids.map((id) => {
    const inCat = scored.filter((c) => c.category === id);
    const weight = inCat.reduce((t, c) => t + POINTS[c.id], 0);
    const got = weight
      ? inCat.reduce((t, c) => t + POINTS[c.id] * (skillCredit[c.id] !== undefined ? Math.max(0, skillCredit[c.id]) : CREDIT[c.status]), 0) / weight
      : 0;
    return { label: CATEGORY_LABEL[id][0], weight, got };
  }).filter((b) => b.weight > 0);

  const verdict = passes
    ? `Match rate ${score}% — above the ${PASS_MARK}% bar, and it parses cleanly.`
    : blocking
      ? "Blocked — fix the failures below before sending; a parser may never reach your content."
      : score >= 60
        ? `Match rate ${score}% — it will parse, but ${PASS_MARK}% is the bar. Close the gaps below.`
        : `Match rate ${score}% — likely to be filtered out. Work the missing hard skills in first.`;

  return { score, rawScore, verdict, passes, sections, checks, skills, matched, missing, categories, breakdown };
}

export function atsFeedback(report: AtsReport): string {
  const problems = report.checks
    .filter((c) => c.status === "fail" || c.status === "warn")
    .map((c) => `- ${c.label}: ${c.detail}`);
  const missingHard = report.skills.filter((s) => s.kind === "hard" && !s.resume);
  const missingTools = missingHard.filter((s) => s.isTool).map((s) => s.term);
  const missingCapabilities = missingHard.filter((s) => !s.isTool).map((s) => s.term);
  const missingSoft = report.skills.filter((s) => s.kind !== "hard" && !s.resume).map((s) => s.term);
  return [
    `The previous version scored ${report.score}% on the ATS match report (aim for ${PASS_MARK}%).`,
    problems.length ? `Fix these:\n${problems.join("\n")}` : "",
    missingTools.length
      ? `MISSING TOOLS — named technologies. These may go in the skills/tools list AND should appear in the bullet describing the work: ${missingTools.slice(0, 12).join(", ")}.`
      : "",
    missingCapabilities.length
      ? `MISSING CAPABILITIES — these are NOT tools. Never add them to the skills/tools list; a recruiter reads "Tools: React, Docker, performance, scheduling" as padding. Show each one inside the bullet that proves it instead: ${missingCapabilities.slice(0, 10).join(", ")}.`
      : "",
    missingSoft.length ? `Lower priority, only where the work genuinely shows them: ${missingSoft.slice(0, 8).join(", ")}.` : "",
    "Keep the section order and headings exactly as they are.",
  ].filter(Boolean).join("\n\n");
}

/** Back-compat: the flat keyword list some callers still use. */
export function jdKeywords(jd: string, limit = 20, company = ""): string[] {
  return extractSkills(jd, company).slice(0, limit).map((s) => s.term);
}
