// Finding a human to email about a job.
//
// The hard part is not drafting the note, it is that you do not know who to
// send it to. An earlier version of this file assumed you already had the
// recruiter's name and could only guess addresses from it — which is why the
// Outreach page went unused: its first question was the one thing the feature
// was supposed to answer.
//
// So there are two sources, both Hunter's, and only the first needs no name:
//
//   1. domain-search  people Hunter observed at the company and published
//   2. email-finder   Hunter's inference of one address, from a name you typed
//
// Nothing is manufactured locally to fill a gap — see the note further down.
//
// Everything is then screened through Hunter's `email-insight`, which is free
// and needs no API key at all.

export type Candidate = {
  email: string;
  /** Where it came from, which is what decides how much to trust it.
   *
   *  `hunter`         domain-search — a person Hunter observed and published
   *  `hunter-pattern` email-finder — Hunter's inference from a name you typed
   *  `legacy`         saved before JobLoop stopped building addresses, so it
   *                   may be one of those. Provenance unknown; never trusted. */
  source: "hunter" | "hunter-pattern" | "legacy";
  /** Hunter's confidence, when it came from Hunter. */
  score?: number;
  /** Their job title, when Hunter knows it. */
  position?: string;
  name?: string;
  /** Screening results — see `screen()`. Absent when the check did not run. */
  mx?: boolean;
  gibberish?: boolean;
  webmail?: boolean;
  disposable?: boolean;
};

function norm(s: string): string {
  return s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z]/g, "");
}

export function splitName(fullName: string): { first: string; last: string } {
  const parts = (fullName || "").trim().split(/\s+/).filter(Boolean);
  return { first: norm(parts[0] ?? ""), last: parts.length > 1 ? norm(parts[parts.length - 1]) : "" };
}

/** Strip a domain down to its bare host. */
export function cleanDomain(domain: string): string {
  return domain.trim().toLowerCase()
    .replace(/^https?:\/\//, "").replace(/^www\./, "").replace(/\/.*$/, "").replace(/[^a-z0-9.\-]/g, "");
}

// Hosts that belong to a job board, not to the employer. A posting's URL is
// the obvious place to look for a company's domain, but most postings live on
// somebody else's site, and emailing jobs@greenhouse.io reaches nobody.
const BOARD_HOSTS = [
  "linkedin.com", "indeed.com", "glassdoor.com", "ziprecruiter.com", "monster.com",
  "greenhouse.io", "lever.co", "ashbyhq.com", "workable.com", "bamboohr.com",
  "smartrecruiters.com", "jobvite.com", "recruitee.com", "teamtailor.com", "breezy.hr",
  "remoteok.com", "remotive.com", "jobicy.com", "himalayas.app", "arbeitnow.com",
  "weworkremotely.com", "adzuna.com", "wellfound.com", "angel.co", "remoteworkpadi.com",
  "google.com", "bit.ly", "job-boards.greenhouse.io",
];

function isBoardHost(host: string): boolean {
  return BOARD_HOSTS.some((b) => host === b || host.endsWith(`.${b}`));
}

// Companies hang their job pages off a subdomain — careers.askable.com — but
// nobody has an email address there. Mail lives on the parent domain.
const JOB_SUBDOMAINS = ["careers", "career", "jobs", "job", "apply", "boards", "talent", "hiring", "hire", "work", "join", "recruiting", "people"];

function mailHost(host: string): string {
  const parts = host.split(".");
  // Only strip when something sensible is left: careers.askable.com -> askable.com,
  // but careers.io stays as it is.
  if (parts.length > 2 && JOB_SUBDOMAINS.includes(parts[0])) return parts.slice(1).join(".");
  return host;
}

/** Work out the employer's own domain, and say how sure we are.
 *
 *  `certain` means it was read off the employer's own site. A guess from the
 *  company name is offered because a wrong domain you can correct beats an
 *  empty box, but the page must not present it as fact. */
export function deriveDomain(company: string, jobUrl: string): { domain: string; certain: boolean } {
  if (jobUrl) {
    try {
      const host = cleanDomain(new URL(jobUrl).hostname);
      if (host && !isBoardHost(host)) return { domain: mailHost(host), certain: true };
    } catch {
      // not a URL we can read; fall through to the name
    }
  }
  // Some company names already are domains — "Lemon.io", "Monzo.com". Stripping
  // the dot out of those to build a slug produced lemonio.com, which is a
  // different company's domain or nobody's.
  const bare = company.trim().toLowerCase().replace(/[\s,]+$/, "");
  if (/^[a-z0-9][a-z0-9-]*(\.[a-z0-9-]+)*\.[a-z]{2,}$/.test(bare)) {
    return { domain: cleanDomain(bare), certain: true };
  }

  // A company name is not a domain, but "Modern Family Law" -> modernfamilylaw.com
  // is right often enough to save typing, and wrong visibly rather than silently.
  const slug = norm(company);
  return slug ? { domain: `${slug}.com`, certain: false } : { domain: "", certain: false };
}

// JobLoop no longer builds addresses.
//
// It used to generate careers@ / jobs@ / hr@ from the domain, and eight shapes
// of first.last@ from a name, and offer them beside real contacts. Verifying
// them settled what they were worth: careers@stripe.com comes back **invalid**
// — the mailbox does not exist. Of the eight name shapes, at most one can be
// right, so seven are wrong by construction.
//
// Shown next to a person Hunter actually found, they read as equally real.
// They are not, and nothing free can tell them apart: email-insight reads MX
// records, which belong to the domain, so every invented address at a company
// screens identically to every other one.
//
// So an address now has to come from Hunter or it does not appear.

// ---------------------------------------------------------------- Hunter --

/** Hunter's free screening endpoint. No API key, no quota.
 *
 *  Worth being exact about what this does and does not prove: the MX result
 *  is for the *domain*, so it says the company can receive mail at all, never
 *  that one particular address exists. Verifying a single address needs the
 *  paid `email-verifier`. So this demotes addresses that cannot work; it
 *  never promotes one to "correct". */
export async function screen(email: string): Promise<Partial<Candidate>> {
  try {
    const res = await fetch(`https://api.hunter.io/v2/email-insight?email=${encodeURIComponent(email)}`, {
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) return {};
    const j = (await res.json()) as {
      data?: { gibberish?: boolean; mx_records?: boolean; webmail?: boolean; disposable?: boolean };
    };
    const d = j.data;
    if (!d) return {};
    return { mx: d.mx_records, gibberish: d.gibberish, webmail: d.webmail, disposable: d.disposable };
  } catch {
    return {};   // screening is a bonus; never fail outreach because it is down
  }
}

export function hunterConfigured(): boolean {
  return Boolean(process.env.HUNTER_API_KEY);
}

// Hunter's free plan allows 25 domain searches a month. Pressing "Look again"
// on the same company twice would spend two of them for the same answer, so
// results are held for an hour. People do not change employer that fast.
const PEOPLE_TTL_MS = 60 * 60 * 1000;
const peopleCache = new Map<string, { at: number; rows: Candidate[] }>();

/** How many searches this process has spent, for the UI to report. */
export function hunterSearchesUsed(): number {
  return spent;
}
let spent = 0;

/** Who actually works there, without knowing a name.
 *
 *  This is the endpoint that makes the feature usable, and the one the old
 *  code was missing. It takes a domain and returns people, with their role
 *  and department, so "who do I email at this company" has an answer. */
export async function hunterPeople(domain: string, limit = 10): Promise<Candidate[]> {
  const key = process.env.HUNTER_API_KEY;
  const d = cleanDomain(domain);
  if (!key || !d) return [];
  const hit = peopleCache.get(d);
  if (hit && Date.now() - hit.at < PEOPLE_TTL_MS) return hit.rows;

  const q = new URLSearchParams({ domain: d, api_key: key, limit: String(limit) });
  // Whoever handles hiring, most senior first.
  q.set("department", "hr,executive");
  try {
    const res = await fetch(`https://api.hunter.io/v2/domain-search?${q}`, { signal: AbortSignal.timeout(12000) });
    if (!res.ok) return [];
    const j = (await res.json()) as {
      data?: { emails?: { value?: string; confidence?: number; first_name?: string; last_name?: string; position?: string }[] };
    };
    const rows = (j.data?.emails ?? [])
      .filter((e) => e.value)
      .map((e) => ({
        email: e.value as string,
        source: "hunter" as const,
        score: e.confidence,
        position: e.position ?? undefined,
        name: [e.first_name, e.last_name].filter(Boolean).join(" ") || undefined,
      }));
    // Cache even an empty result: a company Hunter knows nothing about will
    // still know nothing about it a minute later, and asking again costs.
    peopleCache.set(d, { at: Date.now(), rows });
    spent++;
    return rows;
  } catch {
    return [];
  }
}

/** Hunter's name-based lookup. Only useful once you have a name. */
export async function hunterFind(domain: string, fullName: string): Promise<Candidate | null> {
  const key = process.env.HUNTER_API_KEY;
  const d = cleanDomain(domain);
  const { first, last } = splitName(fullName);
  if (!key || !d || !first) return null;
  const q = new URLSearchParams({ domain: d, api_key: key, first_name: first });
  if (last) q.set("last_name", last);
  try {
    const res = await fetch(`https://api.hunter.io/v2/email-finder?${q}`, { signal: AbortSignal.timeout(12000) });
    if (!res.ok) return null;
    const j = (await res.json()) as { data?: { email?: string; score?: number; position?: string } };
    if (!j.data?.email) return null;
    return { email: j.data.email, source: "hunter-pattern", score: j.data.score, position: j.data.position ?? undefined, name: fullName };
  } catch {
    return null;
  }
}

/** Does this mailbox actually exist?
 *
 *  The free screening can only say a domain accepts mail. This checks the one
 *  address, which is what turns "likely" into something you can rely on before
 *  spending a real send on it. Separate quota from domain search — 50 a month
 *  on the free plan — so it is only ever called on the address you picked.
 *
 *  Hunter answers 202 while it is still working; it is polled briefly rather
 *  than reported as unknown.
 */
export type Verdict = {
  /** valid | invalid | accept_all | webmail | disposable | unknown */
  status: string;
  score: number;
  /** Plain-English line for the UI. */
  note: string;
  /** Whether it is safe to send. `accept_all` is a maybe, not a yes. */
  safe: boolean;
};

const VERDICTS: Record<string, { note: string; safe: boolean }> = {
  valid: { note: "Confirmed — this mailbox exists", safe: true },
  invalid: { note: "Does not exist. Sending here will bounce", safe: false },
  accept_all: { note: "The server accepts anything, so this cannot be confirmed either way", safe: true },
  webmail: { note: "A personal mailbox (Gmail and the like), not a company one", safe: true },
  disposable: { note: "A throwaway address", safe: false },
  unknown: { note: "Hunter could not decide", safe: true },
};

export async function verifyAddress(email: string): Promise<Verdict | null> {
  const key = process.env.HUNTER_API_KEY;
  if (!key || !email.includes("@")) return null;
  const url = `https://api.hunter.io/v2/email-verifier?email=${encodeURIComponent(email)}&api_key=${encodeURIComponent(key)}`;

  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(12000) });
      if (res.status === 202) {           // still checking — wait and ask again
        await new Promise((r) => setTimeout(r, 1500));
        continue;
      }
      if (!res.ok) return null;
      const j = (await res.json()) as { data?: { status?: string; score?: number } };
      const status = j.data?.status ?? "unknown";
      const meta = VERDICTS[status] ?? VERDICTS.unknown;
      return { status, score: j.data?.score ?? 0, note: meta.note, safe: meta.safe };
    } catch {
      return null;
    }
  }
  return null;
}

// ---------------------------------------------------------------- ranking --

// Whose job it is to read about candidates.
const HIRING_ROLE = /recruit|talent|hiring|people ops|people team|human resources|\bhr\b|staffing|sourcer/i;
// Worth writing to at a small company, where there is no recruiter at all.
const LEADER_ROLE = /founder|chief|\bceo\b|\bcto\b|head of engineering|engineering manager|vp /i;

/** How much to trust a candidate, highest first.
 *
 *  A person Hunter published beats an address Hunter inferred from a name —
 *  and anything the screening ruled out sinks to the bottom whatever its
 *  source. */
export function rank(c: Candidate): number {
  if (c.mx === false) return -100;          // the domain cannot receive mail
  if (c.disposable) return -50;
  if (c.gibberish) return -20;
  // A person Hunter published outranks an address Hunter worked out, which
  // outranks one saved back when JobLoop invented them.
  let n = c.source === "hunter" ? 60 : c.source === "hunter-pattern" ? 30 : 5;
  if (typeof c.score === "number") n += c.score / 10;
  // Hunter ranks by how sure it is the address is right, which is not the
  // same as who you should write to. A co-founder scores higher than the Head
  // of Talent at the same company, but the recruiter is the correct recipient
  // for a job enquiry — so whose job it is beats how confident Hunter is.
  if (c.position) n += HIRING_ROLE.test(c.position) ? 30 : LEADER_ROLE.test(c.position) ? 5 : 0;
  if (c.webmail) n -= 8;                    // a personal gmail is rarely the right route
  return n;
}

/** Everything worth trying for one company, best first.
 *
 *  `fullName` is optional on purpose — the whole point is that it works
 *  without one. */
export async function findCandidates(domain: string, fullName?: string): Promise<Candidate[]> {
  const d = cleanDomain(domain);
  if (!d) return [];

  const out: Candidate[] = [];
  const add = (c: Candidate) => { if (!out.some((x) => x.email === c.email)) out.push(c); };

  // Hunter first when configured, so real people outrank guesses.
  for (const p of await hunterPeople(d)) add(p);
  if (fullName) {
    const named = await hunterFind(d, fullName);
    if (named) add(named);
  }

  // Screen them all. Free, so there is no reason not to, and it is what stops
  // the page offering seven addresses that cannot possibly work.
  const screened = await Promise.all(
    out.slice(0, 16).map(async (c) => ({ ...c, ...(await screen(c.email)) })),
  );
  return screened.sort((a, b) => rank(b) - rank(a));
}

/** A one-line, honest summary of what we know about an address. */
export function candidateNote(c: Candidate): string {
  if (c.mx === false) return "This domain cannot receive email";
  if (c.disposable) return "Disposable address";
  if (c.gibberish) return "Looks made up";
  if (c.source === "hunter") return [c.position, typeof c.score === "number" ? `${c.score}% confidence` : ""].filter(Boolean).join(" · ") || "Found by Hunter";
  if (c.source === "hunter-pattern") {
    return ["Hunter's best guess at their address", typeof c.score === "number" ? `${c.score}% confidence` : ""].filter(Boolean).join(" · ");
  }
  if (c.source === "legacy") return "Saved before addresses were Hunter-only — verify before sending";
  if (c.webmail) return "Personal mailbox, not a company one";
  return "Guessed from the usual name pattern";
}

export type Chosen = {
  /** The address to put in the draft. "" when there is nothing to send to. */
  email: string;
  /** The candidate behind that address — whose name and role the note is
   *  written to. Not always `candidates[0]`: a bounce moves it down the list,
   *  and drafting to the wrong person's name would be worse than not naming
   *  anyone. */
  candidate: Candidate | null;
  /** Hunter's verdict on it, when one was bought. */
  verdict: Verdict | null;
  /** How many verifications this cost, out of the monthly 50. */
  spent: number;
  /** True when every address checked would bounce — the draft needs a human. */
  allBad: boolean;
};

/** Pick who the draft is addressed to, and pay to be sure when it matters.
 *
 *  Ranking already puts a published person first, but when Hunter has nobody
 *  and you typed a name, the winner is an address Hunter *worked out* from
 *  that name. `screen()` cannot test it: MX records belong to the domain, so
 *  every address at a company screens identically. Only a verification can
 *  tell a live mailbox from a dead one, and those are finite.
 *
 *  So: a published person is taken on trust, because Hunter observed them and
 *  a verification would buy nothing. An inferred address is checked,
 *  and if it would bounce the next candidate is tried — up to `budget`, so one
 *  draft can never spend more than a fixed slice of the month. */
export async function chooseRecipient(candidates: Candidate[], budget = 2): Promise<Chosen> {
  const top = candidates[0];
  if (!top) return { email: "", candidate: null, verdict: null, spent: 0, allBad: false };

  // Hunter published this person; it is a sighting, not a guess, so do not
  // pay to re-ask. An address Hunter *worked out* from a name still gets one.
  if (top.source === "hunter") return { email: top.email, candidate: top, verdict: null, spent: 0, allBad: false };

  let spent = 0;
  let firstVerdict: Verdict | null = null;

  for (const c of candidates) {
    if (spent >= budget) break;
    if (c.mx === false) continue;          // already known undeliverable, free
    const v = await verifyAddress(c.email);
    if (!v) break;                          // no key, or Hunter is down — stop paying
    spent++;
    if (!firstVerdict) firstVerdict = v;
    if (v.safe) return { email: c.email, candidate: c, verdict: v, spent, allBad: false };
  }

  // Nothing came back safe within budget. Keep the best-ranked address and let
  // the verdict say why it is doubtful, rather than silently sending to it.
  return { email: top.email, candidate: top, verdict: firstVerdict, spent, allBad: firstVerdict !== null && !firstVerdict.safe };
}
