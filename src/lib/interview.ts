// Interview practice: the half that does not need a model.
//
// The old page was a typing exercise — every question visible at once, a
// textarea you could edit for as long as you liked, and a score from an AI
// call. That trains the opposite of what fails in a real interview, where you
// hear one question you have not seen, answer out loud, cannot revise, and
// lose people by rambling.
//
// So delivery is measured here, deterministically, from the transcript and
// the clock: pace, length, filler words, hedging, whether a result was
// actually stated. That costs nothing, returns instantly, and is the feedback
// people most need. The model is kept for what only it can judge — whether
// the answer was any good.

export type Category = {
  v: string;
  l: string;
  /** What this kind of question is testing. */
  hint: string;
  /** What the drafter should produce for it. */
  brief: string;
  /** How long a good answer runs, in seconds. */
  seconds: [number, number];
  /** Its own colour. Borrowing the application pipeline's pills made a
   *  behavioural question look like an application stage. */
  tone: string;
};

export const CATEGORIES: Category[] = [
  {
    v: "opener",
    l: "Opening",
    hint: "The first two minutes, which set everything after them.",
    brief: "The walk-through-your-background question, phrased the way this company would ask it.",
    seconds: [60, 120],
    tone: "cat-opener",
  },
  {
    v: "behavioural",
    l: "Behavioural",
    hint: "A time when… — answered as a story with a result.",
    brief: "A 'tell me about a time when' question aimed at a competency the job ad actually names.",
    seconds: [90, 150],
    tone: "cat-behavioural",
  },
  {
    v: "technical",
    l: "Role-specific",
    hint: "The craft itself. What they will probe hardest.",
    brief: "A question about the specific tools, trade-offs or decisions this role lives in, drawn from the ad.",
    seconds: [60, 150],
    tone: "cat-technical",
  },
  {
    v: "motivation",
    l: "Why them",
    hint: "Why this company, why this role, why now.",
    brief: "A motivation question specific to this company — not one that would suit any employer.",
    seconds: [45, 90],
    tone: "cat-motivation",
  },
  {
    v: "pressure",
    l: "Under pressure",
    hint: "Weakness, failure, conflict, a gap in the CV.",
    brief: "An uncomfortable question this candidate's CV invites — a gap, a short stay, a missing skill the ad asks for.",
    seconds: [45, 100],
    tone: "cat-pressure",
  },
];

export const category = (v: string): Category => CATEGORIES.find((c) => c.v === v) ?? CATEGORIES[1];

// Words that cost you nothing to remove and everything to leave in. Ordered
// longest-first so "you know" is counted before "know".
const FILLERS = [
  "you know", "i mean", "sort of", "kind of", "to be honest", "at the end of the day",
  "um", "uh", "erm", "ah", "like", "basically", "actually", "literally", "obviously",
  "right", "so yeah", "yeah",
];

// Language that quietly withdraws the claim you just made.
const HEDGES = [
  "i think", "i guess", "maybe", "probably", "sort of", "kind of", "i would say",
  "hopefully", "i'm not sure", "im not sure", "a little bit", "somewhat", "perhaps",
];

// Beats of a STAR answer, which is what a behavioural question is scored on.
const STAR = {
  situation: /\b(when i|at my|while i was|during|in my (last|previous|current)|we had|the team was|the problem was)\b/i,
  task: /\b(i was asked|my job|i had to|i was responsible|the goal was|we needed to|i owned)\b/i,
  action: /\b(i built|i wrote|i led|i set up|i changed|i rewrote|i introduced|i negotiated|i decided|i ran|i designed|i migrated)\b/i,
  result: /\b(\d+\s*%|\d+x\b|by \d|from \d+.*to \d+|cut|reduced|increased|grew|saved|shipped|launched|went from|as a result|which meant)\b/i,
};

export type Delivery = {
  words: number;
  seconds: number;
  /** Words per minute. 130–160 is the band people listen to comfortably. */
  pace: number;
  fillers: { word: string; n: number }[];
  fillerCount: number;
  /** Fillers per hundred words — the figure that compares across answers. */
  fillerRate: number;
  hedges: string[];
  /** Did a number, or any stated outcome, appear? */
  hasResult: boolean;
  /** Which STAR beats are present. Only meaningful for behavioural answers. */
  star: { situation: boolean; task: boolean; action: boolean; result: boolean };
  /** The things worth saying out loud, best first. Empty means it was clean. */
  notes: string[];
};

function countPhrase(haystack: string, phrase: string): number {
  const re = new RegExp(`(^|[^a-z])${phrase.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}([^a-z]|$)`, "gi");
  return (haystack.match(re) ?? []).length;
}

/** Everything measurable about how an answer was delivered.
 *
 *  `seconds` is wall-clock from the recorder. With no clock — a typed
 *  answer — pace is left at 0 and the length note is made on words alone,
 *  because inventing a duration would make the pace figure a lie. */
export function analyseDelivery(transcript: string, seconds: number, cat = "behavioural"): Delivery {
  const text = transcript.trim();
  const words = text ? text.split(/\s+/).filter(Boolean).length : 0;
  const lower = ` ${text.toLowerCase()} `;

  let scratch = lower;
  const fillers: { word: string; n: number }[] = [];
  for (const f of FILLERS) {
    const n = countPhrase(scratch, f);
    if (n > 0) {
      fillers.push({ word: f, n });
      // Remove what was counted so "you know" is not also counted as "know".
      scratch = scratch.replace(new RegExp(f.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "gi"), " ");
    }
  }
  fillers.sort((a, b) => b.n - a.n);
  const fillerCount = fillers.reduce((s, f) => s + f.n, 0);

  const hedges = HEDGES.filter((h) => lower.includes(` ${h} `) || lower.includes(` ${h},`));

  const star = {
    situation: STAR.situation.test(text),
    task: STAR.task.test(text),
    action: STAR.action.test(text),
    result: STAR.result.test(text),
  };

  // Pace needs a real sample. Ten words in the first two seconds is 300 wpm
  // arithmetically and means nothing — it is the start of a sentence, or a
  // pasted answer. Below the threshold no figure is shown at all, which is
  // honest; a wrong number is worse than a missing one.
  const PACE_MIN_SECONDS = 12;
  const PACE_MIN_WORDS = 25;
  const measurable = seconds >= PACE_MIN_SECONDS && words >= PACE_MIN_WORDS;
  const pace = measurable ? Math.round((words / seconds) * 60) : 0;
  const fillerRate = words > 0 ? Math.round((fillerCount / words) * 1000) / 10 : 0;

  const c = category(cat);
  const notes: string[] = [];

  if (!words) {
    return { words: 0, seconds, pace: 0, fillers: [], fillerCount: 0, fillerRate: 0, hedges: [], hasResult: false, star, notes: ["Nothing was recorded."] };
  }

  // Length first — it is the thing that loses people.
  if (seconds > 0) {
    const [lo, hi] = c.seconds;
    if (seconds > hi * 1.3) notes.push(`${fmtSecs(seconds)} long. A ${c.l.toLowerCase()} answer should land around ${fmtSecs(hi)} — they stopped listening before you finished.`);
    else if (seconds < lo * 0.6) notes.push(`Only ${fmtSecs(seconds)}. That is too thin to be convincing; aim for ${fmtSecs(lo)}–${fmtSecs(hi)}.`);
  } else if (words > 320) {
    notes.push(`${words} words. Spoken, that runs past two minutes — cut it.`);
  }

  if (pace > 0) {
    if (pace > 180) notes.push(`Speaking at ${pace} words a minute. Slow down — above about 170 people stop following.`);
    else if (pace < 105) notes.push(`Speaking at ${pace} words a minute, which reads as hesitant.`);
  }

  if (fillerRate >= 3) {
    const worst = fillers.slice(0, 3).map((f) => `"${f.word}" ×${f.n}`).join(", ");
    notes.push(`${fillerCount} filler words (${fillerRate} per 100) — ${worst}.`);
  }
  if (hedges.length >= 2) {
    notes.push(`Hedging: ${hedges.slice(0, 3).map((h) => `"${h}"`).join(", ")}. Say it straight, or do not say it.`);
  }

  if (cat === "behavioural") {
    const missing = (["situation", "task", "action", "result"] as const).filter((k) => !star[k]);
    if (missing.includes("result")) notes.push("No outcome. A behavioural answer that never says what happened is a story with the ending cut off.");
    else if (missing.length) notes.push(`STAR is incomplete — missing ${missing.join(" and ")}.`);
  } else if (!star.result && words > 60) {
    notes.push("Nothing concrete — no number, no scale, no outcome. One specific figure is worth a paragraph of adjectives.");
  }

  return { words, seconds, pace, fillers, fillerCount, fillerRate, hedges, hasResult: star.result, star, notes };
}

/** Where an answer sits against its category's band, as a fraction and a
 *  verdict, so the clock can show the shape of it rather than a bare number. */
export function clockState(seconds: number, cat: string): { pct: number; state: "early" | "good" | "over" } {
  const [lo, hi] = category(cat).seconds;
  // The bar fills to the end of the band, then stays full and turns.
  const pct = Math.max(0, Math.min(100, Math.round((seconds / hi) * 100)));
  const state = seconds > hi ? "over" : seconds >= lo ? "good" : "early";
  return { pct, state };
}

export function fmtSecs(s: number): string {
  if (s < 60) return `${Math.round(s)}s`;
  const m = Math.floor(s / 60);
  const r = Math.round(s % 60);
  return r ? `${m}m ${r}s` : `${m}m`;
}

/** A single readiness figure for a session, from the answers given so far. */
export function readiness(items: { a?: string; score?: number }[]): { answered: number; total: number; avg: number } {
  const total = items.length;
  const answered = items.filter((i) => (i.a ?? "").trim()).length;
  const scored = items.filter((i) => (i.a ?? "").trim() && typeof i.score === "number" && i.score > 0);
  const avg = scored.length ? Math.round(scored.reduce((s, i) => s + (i.score ?? 0), 0) / scored.length) : 0;
  return { answered, total, avg };
}
