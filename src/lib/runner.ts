import { db, SELF } from "./db";
import { checkBoard } from "./boards";
import { sources, freeSources, type RawJob } from "./sources";
import { filterJobs } from "./filter";
import { scoreJob } from "./claude";

export type RunResult = {
  loopId: string;
  fetched: number;
  excluded: number;
  newMatches: number;
  kept: number;
  /** Whether this run was allowed to use sources that cost money. */
  usedPaid: boolean;
  /** Removed by the loop's own rules, before any scoring happened. */
  droppedKeyword: number;
  droppedLocation: number;
  droppedRemote: number;
  droppedAdvanced: number;
};

// Run one loop: fetch jobs from all sources, dedupe, score new ones, store
// them all.
//
// The fit score ranks a job; it does not gate it. Scoring compares a posting to
// the CV on file, so a career change — a sales role against a developer CV —
// always scores low. Discarding on that would hide exactly the jobs someone is
// deliberately looking for, and the posting has already cost an AI call by the
// time the score exists. Everything is kept; the Matches page filters by score
// when you want it to.
/** How one run differs from the loop's standing settings.
 *
 *  A schedule passes nothing, so it searches the free boards with the loop as
 *  saved. A button the user pressed can name the paid board it means and the
 *  filters chosen in its dialog — those apply to this run only. */
export type RunOptions = {
  /** Allow sources that cost money. Never true on a schedule. */
  includePaid?: boolean;
  /** Restrict the paid half of the run to these source names. */
  only?: string[];
};

/** The sources one run may use.
 *
 *  Free boards always. Paid boards only when the caller asked, and then only
 *  the ones it named — each has its own button, so a run knows which it meant.
 *  Naming none means every configured paid board. */
export function selectSources(includePaid: boolean, only?: string[]) {
  if (!includePaid) return freeSources;
  const wanted = (only ?? []).map((n) => n.trim().toLowerCase()).filter(Boolean);
  return [...freeSources, ...sources.filter((s) => s.paid && (!wanted.length || wanted.includes(s.name)))];
}

export async function runLoop(loopId: string, opts: RunOptions | boolean = {}): Promise<RunResult> {
  // The old boolean call still works; a schedule passes nothing at all.
  const { includePaid = false, only } = typeof opts === "boolean" ? { includePaid: opts, only: undefined } : opts;

  const loop = await db.loop.findUnique({ where: { id: loopId } });
  if (!loop) throw new Error(`loop ${loopId} not found`);

  const profile = await db.profile.findFirst();
  const cvText = profile?.cvText ?? "";

  // Company blocklist (case-insensitive substring match).
  const blocked = (profile?.excludeCompanies ?? "")
    .split(/[\n,]/).map((s) => s.trim().toLowerCase()).filter(Boolean);
  const isBlocked = (company: string) => {
    const c = company.toLowerCase();
    return blocked.some((b) => c.includes(b));
  };

  // 1. Fetch from every source (failures per-source are non-fatal).
  const params = {
    keywords: loop.keywords,
    location: loop.location,
    remoteOnly: loop.remoteOnly,
    employmentType: loop.employmentType,
    seniority: loop.seniority,
    workplace: loop.workplace,
    postedWithin: loop.postedWithin,
    maxApplicants: loop.maxApplicants,
  };
  // Ask each source twice: once with the search term, because their own APIs
  // rank relevance better than we can, and once with nothing, because a term
  // narrows their result set and buries titles that still match. Both are plain
  // HTTP, so the extra pass costs nothing but a moment.
  const broad = { ...params, keywords: "" };
  const active = selectSources(includePaid, only);
  const batches = await Promise.allSettled([
    ...active.map((s) => s.search(params)),
    // The second, unfiltered pass is for free sources only: a paid run should
    // cost exactly one call, and paid sources honour the search term anyway.
    ...(loop.keywords.trim() ? freeSources.map((s) => s.search(broad)) : []),
  ]);
  const byUrl = new Map<string, RawJob>();
  for (const b of batches) {
    if (b.status !== "fulfilled") continue;
    for (const j of b.value) if (j.jobUrl && !byUrl.has(j.jobUrl)) byUrl.set(j.jobUrl, j);
  }
  const fetched: RawJob[] = [...byUrl.values()];

  // 1b. Apply the loop's own rules to everything, whatever source it came from.
  //     Sources disagree about what "search" means — some filter, some hand the
  //     query to an API and return what it likes — so the rules are enforced
  //     here instead. Doing it before scoring also means an unwanted job never
  //     costs an AI call.
  const filtered = filterJobs(fetched, {
    keywords: loop.keywords,
    location: loop.location,
    remoteOnly: loop.remoteOnly,
    excludeWords: loop.excludeWords,
    employmentType: loop.employmentType,
    seniority: loop.seniority,
    minSalary: loop.minSalary,
    workplace: loop.workplace,
  });
  const jobs = filtered.kept;

  // 2. Dedupe by jobUrl, drop ones already stored for this loop.
  const seen = new Set<string>();
  const existing = await db.match.findMany({
    where: { loopId },
    select: { jobUrl: true },
  });
  for (const m of existing) seen.add(m.jobUrl);

  let excluded = 0;
  const fresh = jobs.filter((j) => {
    if (!j.jobUrl || seen.has(j.jobUrl)) return false;
    seen.add(j.jobUrl);
    if (isBlocked(j.company)) { excluded++; return false; }
    return true;
  });

  // 3. Score each new job with Claude, keep the good ones.
  let newMatches = 0;
  let kept = 0;
  for (const job of fresh) {
    let scored;
    try {
      scored = await scoreJob(cvText, job);
    } catch (e) {
      console.error("score failed:", (e as Error).message);
      continue;
    }
    newMatches++;
    await db.match.create({
      data: { userId: SELF,
        loopId,
        jobUrl: job.jobUrl,
        title: job.title,
        company: job.company,
        location: job.location,
        source: job.source,
        description: job.description,
        score: scored.score,
        reason: scored.reason,
      },
    });
    kept++;
  }

  await db.loop.update({
    where: { id: loopId },
    data: { lastRunAt: new Date() },
  });

  return {
    loopId, fetched: fetched.length, excluded, newMatches, kept, usedPaid: includePaid,
    droppedKeyword: filtered.droppedKeyword,
    droppedLocation: filtered.droppedLocation,
    droppedRemote: filtered.droppedRemote,
    droppedAdvanced: filtered.droppedAdvanced,
  };
}

// Run every active loop, regardless of schedule.
/** Refresh the job count on every saved company board.
 *
 *  A board token that worked when it was added can go stale — companies move
 *  ATS, rename their board, or shut it down — and the loop would then quietly
 *  pull nothing from them. Re-checking on a schedule turns that silence into a
 *  visible "token not found" on the Companies page. Boards checked within
 *  `maxAgeHours` are skipped so this stays cheap.
 */
export async function refreshCompanyBoards(maxAgeHours = 24): Promise<{ checked: number; broken: string[] }> {
  const cutoff = new Date(Date.now() - maxAgeHours * 3600_000);
  const companies = await db.company.findMany({
    where: { OR: [{ checkedAt: null }, { checkedAt: { lt: cutoff } }] },
  });

  const broken: string[] = [];
  await Promise.allSettled(companies.map(async (c) => {
    const jobCount = await checkBoard(c.ats, c.slug);
    if (jobCount === null || jobCount === 0) broken.push(`${c.name} (${c.ats}/${c.slug})`);
    await db.company.update({ where: { id: c.id }, data: { jobCount, checkedAt: new Date() } });
  }));
  return { checked: companies.length, broken };
}

export async function runAllLoops(): Promise<RunResult[]> {
  const loops = await db.loop.findMany({ where: { active: true } });
  const results: RunResult[] = [];
  for (const loop of loops) results.push(await runLoop(loop.id));
  return results;
}

// Schedule intervals in ms. "manual" = never auto-runs.
export const SCHEDULE_MS: Record<string, number> = {
  "6h": 6 * 3600_000,
  "12h": 12 * 3600_000,
  daily: 24 * 3600_000,
};

// When is a loop next due? null = manual (no auto-run).
export function nextRunAt(loop: { schedule: string; lastRunAt: Date | null }): Date | null {
  const ms = SCHEDULE_MS[loop.schedule];
  if (!ms) return null;
  return new Date((loop.lastRunAt?.getTime() ?? 0) + ms);
}

// Is a scheduled, active loop due to run now?
export function isDue(loop: { active: boolean; schedule: string; lastRunAt: Date | null }, now = Date.now()): boolean {
  if (!loop.active) return false;
  const next = nextRunAt(loop);
  return next !== null && next.getTime() <= now;
}

// Run only the loops whose schedule is due — the cron/worker entry point.
/** Everything the worker should pick up: loops whose schedule has come round,
 *  and loops somebody pressed Run on.
 *
 *  A queued loop runs even when it is paused or set to "manual" — pressing the
 *  button is the instruction, and a schedule of "manual" means *only* when
 *  asked, not never. */
export async function runDueLoops(): Promise<RunResult[]> {
  const loops = await db.loop.findMany({
    where: { OR: [{ active: true }, { queuedAt: { not: null } }] },
    orderBy: { queuedAt: { sort: "asc", nulls: "last" } },
  });

  const results: RunResult[] = [];
  for (const loop of loops) {
    const asked = loop.queuedAt !== null;
    if (!asked && !isDue(loop)) continue;

    // Clear the request before running, not after. A run that dies partway
    // would otherwise be retried on every tick for ever.
    if (asked) await db.loop.update({ where: { id: loop.id }, data: { queuedAt: null } });

    try {
      results.push(await runLoop(loop.id, asked && loop.queuedPaid));
      await db.loop.update({ where: { id: loop.id }, data: { lastError: "", queuedPaid: false } });
    } catch (e) {
      // One broken loop must not stop the others, and the reason has to reach
      // the person whose loop it is — a silent failure is indistinguishable
      // from a search that found nothing.
      const reason = e instanceof Error ? e.message : String(e);
      console.error(`loop ${loop.id} failed: ${reason}`);
      await db.loop.update({
        where: { id: loop.id },
        data: { lastError: reason.slice(0, 500), lastRunAt: new Date(), queuedPaid: false },
      });
    }
  }
  return results;
}

/** Ask for a loop to run. Returns immediately; the worker does the work. */
export async function queueLoop(loopId: string, includePaid = false): Promise<void> {
  await db.loop.update({
    where: { id: loopId },
    data: { queuedAt: new Date(), queuedPaid: includePaid, lastError: "" },
  });
}

/** Ask for every loop that is due to run now, rather than waiting for the
 *  worker's next tick to notice. */
export async function queueDueLoops(): Promise<number> {
  const loops = await db.loop.findMany({ where: { active: true } });
  const due = loops.filter((l) => isDue(l));
  for (const l of due) await queueLoop(l.id);
  return due.length;
}
