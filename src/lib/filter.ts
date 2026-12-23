// One filter applied to every job, from every source, after fetching.
//
// Each source handles search differently: some accept a query string and return
// whatever their API thinks is relevant, some return a whole feed. Trusting
// each of them produced loops full of jobs nobody asked for — a search for
// "backend engineer, node" returning "Freelance Copywriter". So the sources
// fetch, and the rules live here, applied the same way to all of them.
//
// This also runs BEFORE scoring, so a job that was never wanted does not cost
// an AI call to find that out.

import type { RawJob } from "./sources";

// What someone means when they type a job family into the Title box. Asking
// for "frontend" means React and UI roles too, not only the postings that
// happen to use the word "frontend" in their title.
const RELATED: [RegExp, string[]][] = [
  [/^front[- ]?end|^ui\b|^web dev/i, ["frontend", "front-end", "front end", "react", "vue", "angular", "svelte", "javascript", "typescript", "ui engineer", "ui developer", "web developer", "web engineer"]],
  [/^back[- ]?end/i, ["backend", "back-end", "back end", "node", "python", "java", "golang", "ruby", "api engineer", "server", "platform engineer"]],
  [/^full[- ]?stack/i, ["full stack", "fullstack", "full-stack", "software engineer", "web developer"]],
  [/^(software|developer|engineer)/i, ["software engineer", "software developer", "developer", "engineer", "programmer"]],
  [/^mobile|^ios|^android/i, ["mobile", "ios", "android", "react native", "flutter", "swift", "kotlin"]],
  [/^market/i, ["marketing", "growth", "demand generation", "seo", "content", "brand", "campaign", "social media"]],
  [/^sales|^account exec/i, ["sales", "account executive", "business development", "account manager", "sdr", "bdr", "sales executive"]],
  [/^design|^ux/i, ["design", "designer", "ux", "ui", "product design", "visual", "brand design"]],
  [/^data|^analyst|^analytic/i, ["data", "analyst", "analytics", "data scientist", "machine learning", "ml engineer", "bi "]],
  [/^devops|^sre|^infra|^cloud|^platform/i, ["devops", "sre", "site reliability", "infrastructure", "platform", "cloud", "kubernetes"]],
  [/^product manager|^product owner|^\bpm\b/i, ["product manager", "product owner", "program manager", "product lead"]],
  [/^(customer )?support|^customer success/i, ["support", "customer success", "customer service", "help desk", "helpdesk"]],
  [/^(qa|quality|test)/i, ["qa", "quality assurance", "test engineer", "sdet", "automation engineer"]],
  [/^(hr|people|recruit|talent)/i, ["hr", "people", "recruiter", "recruiting", "talent"]],
  [/^(finance|account(ing|ant))/i, ["finance", "accountant", "accounting", "financial", "controller", "bookkeep"]],
  [/^(writ|content|copy)/i, ["writer", "content", "copywriter", "editor", "technical writer"]],
];

/** Expand a search term into the wordings a posting might actually use. The
 *  literal term is always included, so an unrecognised one still works. */
export function expandTerm(term: string): string[] {
  const t = term.trim().toLowerCase();
  if (!t) return [];
  const hit = RELATED.find(([re]) => re.test(t));
  return [...new Set([t, ...(hit ? hit[1] : [])])];
}

/** Does the job's title match any of the search terms?
 *
 *  Matching is on the TITLE only. Job descriptions mention half the industry's
 *  vocabulary in passing — a sales role whose blurb says "work with our React
 *  team" is not a React job. */
export function matchesKeywords(job: RawJob, terms: string[]): boolean {
  if (!terms.length) return true;             // nothing asked for = everything
  const title = job.title.toLowerCase();
  return terms.some((t) => title.includes(t));
}

/** Is the job in the place the user asked for?
 *
 *  A remote job advertised as "Worldwide" or "Anywhere" counts as being in
 *  whatever place they named; "USA" does not count for someone in Nigeria. */
export function matchesLocation(job: RawJob, location: string): boolean {
  const want = location.trim().toLowerCase();
  if (!want) return true;

  const loc = (job.location || "").trim().toLowerCase();
  if (!loc) return true;                       // unstated: let the score judge

  // Named place wins outright.
  const parts = want.split(/[,/]/).map((p) => p.trim()).filter(Boolean);
  if (parts.some((p) => loc.includes(p))) return true;

  // "Worldwide" or a bare "Remote" is open to anyone, so it counts.
  if (/\b(worldwide|anywhere|global)\b/.test(loc)) return true;
  if (/^(fully |100% )?remote$|^home ?office$|^distributed$/.test(loc)) return true;

  // Anything else names a region that is not the one asked for:
  // "Remote - US", "EMEA, LATAM", "Berlin".
  return false;
}

const REMOTE_RE = /remote|worldwide|anywhere|distributed|home ?office/i;
const HYBRID_RE = /hybrid|flexible|part[- ]remote/i;

export function matchesRemote(job: RawJob, remoteOnly: boolean): boolean {
  if (!remoteOnly) return true;
  return REMOTE_RE.test(`${job.location} ${job.title}`);
}

/** Does the posting work the way the loop wants — remote, hybrid or on-site?
 *
 *  Postings are inconsistent about saying so, so only a clear contradiction
 *  rejects: an on-site search keeps anything that does not announce itself as
 *  remote, rather than demanding the words "on site". */
export function matchesWorkplace(job: RawJob, want: string): boolean {
  if (!want) return true;
  const text = `${job.location} ${job.title}`;
  const remote = REMOTE_RE.test(text);
  const hybrid = HYBRID_RE.test(text);
  if (want === "remote") return remote || hybrid;
  if (want === "hybrid") return hybrid;
  if (want === "onsite") return !remote || hybrid;
  return true;
}

export type LoopFilter = {
  keywords: string;
  location: string;
  remoteOnly: boolean;
  /** Advanced, all optional. An empty value means the rule is not applied. */
  excludeWords?: string;
  employmentType?: string;
  seniority?: string;
  minSalary?: number;
  workplace?: string;
};

// Employment type is rarely a field on a posting, so it is read from the words
// the posting uses about itself — title first, then the opening of the body.
const EMPLOYMENT: Record<string, RegExp> = {
  "full-time": /\b(full[- ]?time|permanent|fte)\b/i,
  "part-time": /\b(part[- ]?time)\b/i,
  contract: /\b(contract|contractor|freelance|consultant|b2b|fixed[- ]term)\b/i,
  internship: /\b(intern|internship|trainee|graduate programme|placement)\b/i,
};

// Seniority is almost always in the title; the body says "senior" about
// colleagues too often to be trusted.
const SENIORITY: Record<string, RegExp> = {
  entry: /\b(junior|jr\.?|entry[- ]level|graduate|intern|associate|trainee|i)\b/i,
  mid: /\b(mid[- ]level|intermediate|ii|2)\b/i,
  senior: /\b(senior|sr\.?|iii)\b/i,
  lead: /\b(lead|principal|staff|head|director|manager|architect|vp)\b/i,
};

/** Does the posting say it is this kind of employment? */
export function matchesEmployment(job: RawJob, want: string): boolean {
  if (!want) return true;
  const re = EMPLOYMENT[want];
  if (!re) return true;
  return re.test(`${job.title} ${job.description.slice(0, 600)}`);
}

/** Senior roles and junior roles share a vocabulary, so this reads the title
 *  and rejects a clear mismatch rather than demanding a positive match — a
 *  bare "Frontend Engineer" is not excluded from a senior search. */
export function matchesSeniority(job: RawJob, want: string): boolean {
  if (!want) return true;
  const title = job.title;
  if (SENIORITY[want]?.test(title)) return true;
  const others = Object.entries(SENIORITY).filter(([k]) => k !== want);
  const claimsOther = others.some(([, re]) => re.test(title));
  return !claimsOther;
}

/** Salary is free text when it exists at all, so only an explicit annual
 *  figure at or above the floor counts; a posting that states nothing passes. */
export function matchesSalary(job: RawJob, min: number): boolean {
  if (!min) return true;
  const text = `${job.title} ${job.description.slice(0, 1200)}`;
  const found = [...text.matchAll(/[$£€]\s?(\d{1,3}(?:[,.]\d{3})+|\d{2,3})\s?(k\b)?/gi)]
    .map((m) => {
      const n = Number(m[1].replace(/[,.]/g, ""));
      return m[2] ? n * 1000 : n;
    })
    .filter((n) => n >= 1000);
  if (!found.length) return true;
  return Math.max(...found) >= min;
}

export function matchesExcluded(job: RawJob, words: string): boolean {
  const terms = words.split(",").map((w) => w.trim().toLowerCase()).filter(Boolean);
  if (!terms.length) return true;
  const title = job.title.toLowerCase();
  return !terms.some((t) => title.includes(t));
}

/** Apply every rule, and report what each one removed so a loop run can say
 *  why it ended up with the number of jobs it did. */
export function filterJobs(jobs: RawJob[], f: LoopFilter) {
  // Each thing typed is expanded into the related wordings before matching.
  const terms = [...new Set(
    f.keywords.split(",").flatMap((k) => expandTerm(k)),
  )];
  let droppedKeyword = 0, droppedLocation = 0, droppedRemote = 0;

  let droppedAdvanced = 0;
  const kept = jobs.filter((j) => {
    if (!matchesKeywords(j, terms)) { droppedKeyword++; return false; }
    if (!matchesRemote(j, f.remoteOnly)) { droppedRemote++; return false; }
    if (!matchesWorkplace(j, f.workplace ?? "")) { droppedRemote++; return false; }
    if (!matchesLocation(j, f.location)) { droppedLocation++; return false; }
    if (!matchesExcluded(j, f.excludeWords ?? "")
      || !matchesEmployment(j, f.employmentType ?? "")
      || !matchesSeniority(j, f.seniority ?? "")
      || !matchesSalary(j, f.minSalary ?? 0)) { droppedAdvanced++; return false; }
    return true;
  });

  return { kept, droppedKeyword, droppedLocation, droppedRemote, droppedAdvanced };
}
