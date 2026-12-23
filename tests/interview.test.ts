import { analyseDelivery, readiness, category, CATEGORIES, fmtSecs } from "@/lib/interview";

const ok = (c: boolean, what: string) => console.log(c ? `  PASS ${what}` : `  FAIL ${what}`);
const has = (notes: string[], re: RegExp) => notes.some((n) => re.test(n));

// A real rambling answer, the kind that loses an interview.
const RAMBLE =
  "So yeah, um, I think basically what happened was, you know, we had like a situation where, " +
  "um, the system was kind of slow, and I mean I was sort of responsible for it, and actually " +
  "I think maybe I probably could have, you know, done something about it, like, basically I " +
  "looked at it and um it was kind of a mess honestly, right, so yeah.";

// The same ground, answered properly.
const GOOD =
  "At my last role the checkout page was taking four seconds to load and conversion was dropping " +
  "month on month. I was responsible for front-end performance, so the first thing I did was " +
  "instrument the page properly, because nobody could agree on where the time was going. That " +
  "showed two thirds of it was a single vendor bundle we were loading before anything rendered. " +
  "I rewrote the bundle splitting so that bundle loaded after first paint, and moved the cart " +
  "state off the critical path into a request that resolved alongside it. The harder part was " +
  "the rollout, because the cart was shared with the mobile web app, so I put it behind a flag " +
  "and ramped it over two weeks while watching the error rate. I cut load time from 4.2 seconds " +
  "to under one, and conversion recovered by eleven percent over the following quarter. The " +
  "instrumentation stayed, and the team has used it on every performance change since.";

function main() {
  console.log("-- the rambling answer --");
  const bad = analyseDelivery(RAMBLE, 95, "behavioural");
  ok(bad.fillerCount >= 10, `${bad.fillerCount} fillers counted (rate ${bad.fillerRate}/100)`);
  ok(has(bad.notes, /filler words/i), "filler note raised");
  ok(bad.hedges.length >= 2, `hedging caught: ${bad.hedges.slice(0, 4).join(", ")}`);
  ok(has(bad.notes, /hedging/i), "hedging note raised");
  ok(bad.star.result === false, "no result detected");
  ok(has(bad.notes, /no outcome/i), "missing-outcome note raised");
  console.log("   notes:", bad.notes.length);
  for (const n of bad.notes) console.log("     -", n);

  console.log("\n-- the good answer --");
  const good = analyseDelivery(GOOD, 90, "behavioural");  // ~140 wpm, a real pace
  ok(good.fillerCount === 0, `no fillers (got ${good.fillerCount})`);
  ok(good.hedges.length === 0, "no hedging");
  ok(good.star.situation && good.star.action && good.star.result, "STAR situation, action and result all present");
  ok(good.hasResult, "a concrete result found");
  ok(good.notes.length === 0, good.notes.length ? `expected clean, got: ${good.notes.join(" | ")}` : "nothing to complain about");

  console.log("\n-- overlapping fillers counted once --");
  const d = analyseDelivery("You know, I know the answer, you know.", 10);
  const youKnow = d.fillers.find((f) => f.word === "you know")?.n ?? 0;
  ok(youKnow === 2, `"you know" counted twice (got ${youKnow})`);
  ok(!d.fillers.some((f) => f.word === "know"), "the 'know' inside it is not double-counted");

  console.log("\n-- pace --");
  ok(analyseDelivery("word ".repeat(200), 60).pace === 200, "200 words in 60s = 200 wpm");
  ok(has(analyseDelivery("word ".repeat(200), 60).notes, /slow down/i), "too fast is flagged");
  ok(has(analyseDelivery("word ".repeat(80), 60).notes, /hesitant/i), "too slow is flagged");
  ok(analyseDelivery("some words here", 0).pace === 0, "no clock means no invented pace");
  // A sample too small to mean anything must report nothing, not nonsense.
  ok(analyseDelivery("word ".repeat(46), 1).pace === 0, "46 words in 1s reports no pace, not 2760 wpm");
  ok(!has(analyseDelivery("word ".repeat(46), 1).notes, /words a minute/i), "and raises no pace note");
  ok(analyseDelivery("word ".repeat(10), 30).pace === 0, "10 words over 30s is too few to judge");
  ok(analyseDelivery("word ".repeat(30), 12).pace === 150, "30 words in 12s is measurable (150 wpm)");

  console.log("\n-- length against the category band --");
  const long = analyseDelivery(GOOD, 400, "motivation");
  ok(has(long.notes, /stopped listening/i), `over-long flagged: "${long.notes[0]?.slice(0, 60)}…"`);
  const short = analyseDelivery("Yes.", 8, "behavioural");
  ok(has(short.notes, /too thin/i), "too-short flagged");
  ok(category("motivation").seconds[1] < category("behavioural").seconds[1], "a 'why them' answer is allowed less time than a story");

  console.log("\n-- empty and edge cases --");
  const none = analyseDelivery("", 30);
  ok(none.words === 0 && none.notes[0] === "Nothing was recorded.", "empty transcript says so and stops");
  ok(analyseDelivery("x", 1).words === 1, "a one-word answer does not crash");
  ok(category("nonsense").v === "behavioural", "an unknown category falls back, not undefined");
  ok(CATEGORIES.length === 5, `${CATEGORIES.length} categories`);
  ok(CATEGORIES.every((c) => c.seconds[0] < c.seconds[1]), "every band is the right way round");

  console.log("\n-- formatting and readiness --");
  ok(fmtSecs(45) === "45s" && fmtSecs(90) === "1m 30s" && fmtSecs(120) === "2m", "durations read naturally");
  const r = readiness([{ a: "x", score: 80 }, { a: "y", score: 60 }, { a: "" }]);
  ok(r.total === 3 && r.answered === 2 && r.avg === 70, `2 of 3 answered, avg 70 (got ${r.answered}/${r.total}, ${r.avg})`);
  ok(readiness([]).avg === 0, "an empty session does not divide by zero");
  ok(readiness([{ a: "x" }]).avg === 0, "an answer with no score yet does not count as zero");
}
main();
