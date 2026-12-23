import { isResponse } from "./pipeline";

// Insights.
//
// Most of what this page used to show is now said better elsewhere: the coach
// states what is wrong and what to do, and the overview shows where things
// stand today. A chart that leaves you to work out the conclusion is worse
// than a sentence that states it.
//
// What is left is the one question neither of those can answer: *is it going
// better than it was?* That needs two periods compared, and it is worth a
// page of its own. Everything here is therefore about change and comparison,
// and every comparison refuses to rank on a sample too small to mean
// anything — the fastest way to make a statistic lie is to compute it from
// three applications.

/** Below this, a rate is noise. Two replies out of three is not 67%. */
export const MIN_SAMPLE = 5;

export type Period = {
  applied: number;
  replies: number;
  rate: number;
  found: number;
};

export type Comparison = {
  current: Period;
  previous: Period;
  /** Change in percentage points, applications and replies. */
  rateDelta: number;
  appliedDelta: number;
  repliesDelta: number;
  /** Enough in both halves to be worth comparing at all. */
  comparable: boolean;
  /** The conclusion, in a sentence. */
  verdict: string;
};

const pct = (n: number, d: number) => (d ? Math.round((n / d) * 100) : 0);

type AppRow = { result: string; appliedAt: Date };
type MatchRow = { createdAt: Date };

// Windows are half-open — (from, to] — so the two periods can never both
// claim the same record, and "the last 30 days" means strictly more recent
// than 30 days ago. `weekly()` below buckets the same way, so a figure read
// off the trend agrees with the one in the comparison.
function period(apps: AppRow[], found: MatchRow[], from: number, to: number): Period {
  const inRange = apps.filter((a) => {
    const t = a.appliedAt.getTime();
    return t > from && t <= to;
  });
  const replies = inRange.filter((a) => isResponse(a.result)).length;
  return {
    applied: inRange.length,
    replies,
    rate: pct(replies, inRange.length),
    found: found.filter((m) => {
      const t = m.createdAt.getTime();
      return t > from && t <= to;
    }).length,
  };
}

/** This window against the one before it. */
export function compare(apps: AppRow[], found: MatchRow[], days = 30, now = Date.now()): Comparison {
  const span = days * 86_400_000;
  const current = period(apps, found, now - span, now);
  const previous = period(apps, found, now - span * 2, now - span);

  const comparable = current.applied >= MIN_SAMPLE && previous.applied >= MIN_SAMPLE;
  const rateDelta = current.rate - previous.rate;

  let verdict: string;
  if (current.applied === 0 && previous.applied === 0) {
    verdict = `No applications in the last ${days * 2} days. Nothing to compare yet.`;
  } else if (previous.applied === 0) {
    verdict = `You started applying in this period — ${current.applied} sent. Come back next month for a comparison.`;
  } else if (current.applied === 0) {
    verdict = `Nothing sent in the last ${days} days, after ${previous.applied} the month before. The search has stalled.`;
  } else if (!comparable) {
    verdict = `Only ${current.applied} and ${previous.applied} applications to compare. Too few to read anything into the rates.`;
  } else if (rateDelta >= 5) {
    verdict = `Reply rate is up ${rateDelta} points — ${previous.rate}% to ${current.rate}%. Whatever changed, keep it.`;
  } else if (rateDelta <= -5) {
    verdict = `Reply rate is down ${Math.abs(rateDelta)} points — ${previous.rate}% to ${current.rate}%. Something changed for the worse.`;
  } else if (current.applied > previous.applied * 1.3) {
    verdict = `Sending more (${previous.applied} → ${current.applied}) at about the same rate. Volume is doing the work, not quality.`;
  } else if (current.applied < previous.applied * 0.7) {
    verdict = `Sending less (${previous.applied} → ${current.applied}) at about the same rate. Output is the thing that dropped.`;
  } else {
    verdict = `Steady — ${current.applied} applications at ${current.rate}%, much as last month.`;
  }

  return {
    current, previous, rateDelta,
    appliedDelta: current.applied - previous.applied,
    repliesDelta: current.replies - previous.replies,
    comparable, verdict,
  };
}

export type Stage = { label: string; value: number };
export type Leak = {
  stages: Stage[];
  /** The step that loses the most, stated plainly. Null when nothing is lost. */
  worst: { from: string; to: string; lost: number; kept: number; note: string } | null;
};

/** The funnel, plus which step actually leaks.
 *
 *  A funnel chart shows five bars getting shorter, which everyone already
 *  expects. The useful part is which gap is the big one, and that is a
 *  sentence, not a bar. */
export function leaks(stages: Stage[]): Leak {
  let worst: Leak["worst"] = null;
  for (let i = 1; i < stages.length; i++) {
    const a = stages[i - 1], b = stages[i];
    if (a.value === 0) continue;
    const lost = a.value - b.value;
    const kept = pct(b.value, a.value);
    if (lost <= 0) continue;
    if (!worst || lost > worst.lost) {
      worst = {
        from: a.label, to: b.label, lost, kept,
        note: `${lost} of ${a.value} ${a.label.toLowerCase()} never became ${b.label.toLowerCase()} — ${kept}% carried through.`,
      };
    }
  }
  return { stages, worst };
}

export type Ranked<T> = {
  rows: (T & { rate: number; enough: boolean })[];
  /** Best and worst, only when both have enough behind them. */
  spread: { best: T & { rate: number }; worst: T & { rate: number }; gap: number } | null;
  /** What to say when nothing can be ranked yet. */
  blocked: string | null;
};

/** Rank by reply rate, refusing to rank on too little.
 *
 *  Saying "this CV converts at 100%" from one application is the fastest way
 *  to make the page lie, so anything under the threshold is shown but never
 *  ranked, and the page says how many more are needed. */
export function rankByReplies<T extends { label: string; applied: number; replies: number }>(
  rows: T[],
  minSample = MIN_SAMPLE,
): Ranked<T> {
  const withRate = rows.map((r) => ({ ...r, rate: pct(r.replies, r.applied), enough: r.applied >= minSample }));
  withRate.sort((a, b) => (b.enough ? 1 : 0) - (a.enough ? 1 : 0) || b.rate - a.rate || b.applied - a.applied);

  const solid = withRate.filter((r) => r.enough);
  if (solid.length < 2) {
    const short = rows.filter((r) => r.applied < minSample).length;
    return {
      rows: withRate,
      spread: null,
      blocked: solid.length === 0
        ? `Not enough yet — ${minSample} applications on at least two of these before the rates mean anything.`
        : `Only one has ${minSample}+ applications behind it. ${short} more ${short === 1 ? "needs" : "need"} volume before this is a fair comparison.`,
    };
  }
  const best = solid[0], worst = solid[solid.length - 1];
  return {
    rows: withRate,
    spread: { best, worst, gap: best.rate - worst.rate },
    blocked: null,
  };
}

/** Activity per week, oldest first, for a trend. */
export function weekly(
  found: MatchRow[],
  apps: AppRow[],
  weeks = 8,
  now = Date.now(),
): { label: string; found: number; applied: number; replies: number }[] {
  const WEEK = 7 * 86_400_000;
  return Array.from({ length: weeks }, (_, i) => {
    const idx = weeks - 1 - i;
    const start = now - (idx + 1) * WEEK;
    const end = now - idx * WEEK;
    const inWeek = apps.filter((a) => {
      const t = a.appliedAt.getTime();
      return t > start && t <= end;
    });
    return {
      label: new Date(end).toLocaleDateString(undefined, { month: "short", day: "numeric" }),
      found: found.filter((m) => {
        const t = m.createdAt.getTime();
        return t > start && t <= end;
      }).length,
      applied: inWeek.length,
      replies: inWeek.filter((a) => isResponse(a.result)).length,
    };
  });
}
