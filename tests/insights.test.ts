import { compare, leaks, rankByReplies, weekly, MIN_SAMPLE } from "@/lib/insights";

const ok = (c: boolean, what: string) => console.log(c ? `  PASS ${what}` : `  FAIL ${what}`);
const NOW = new Date("2026-10-28T12:00:00Z").getTime();
const day = 86_400_000;
const ago = (d: number) => new Date(NOW - d * day);

const apps = (n: number, daysAgo: number, replied = 0) =>
  Array.from({ length: n }, (_, i) => ({ result: i < replied ? "interview" : "applied", appliedAt: ago(daysAgo) }));

function main() {
  console.log("-- period comparison --");
  const better = compare([...apps(10, 10, 3), ...apps(10, 45, 0)], [], 30, NOW);
  ok(better.current.applied === 10 && better.previous.applied === 10, "both windows counted");
  ok(better.current.rate === 30 && better.previous.rate === 0, "rates computed per window");
  ok(better.rateDelta === 30, "delta is in percentage points");
  ok(/up 30 points/.test(better.verdict), `verdict: "${better.verdict}"`);

  const worse = compare([...apps(10, 10, 0), ...apps(10, 45, 4)], [], 30, NOW);
  ok(/down 40 points/.test(worse.verdict), `drop called out: "${worse.verdict}"`);

  const noisy = compare([...apps(2, 10, 1), ...apps(2, 45, 0)], [], 30, NOW);
  ok(!noisy.comparable, "two per window is not comparable");
  ok(/Too few/.test(noisy.verdict), `and says so: "${noisy.verdict}"`);

  const stalled = compare(apps(8, 45, 2), [], 30, NOW);
  ok(/stalled/.test(stalled.verdict), `a stop is called out: "${stalled.verdict}"`);

  const started = compare(apps(8, 10, 1), [], 30, NOW);
  ok(/Come back next month/.test(started.verdict), `a first month says to wait: "${started.verdict}"`);

  const nothing = compare([], [], 30, NOW);
  ok(/Nothing to compare/.test(nothing.verdict), "an empty history does not crash or lie");

  const volume = compare([...apps(20, 10, 2), ...apps(10, 45, 1)], [], 30, NOW);
  ok(/Volume is doing the work/.test(volume.verdict), `more at the same rate: "${volume.verdict}"`);

  console.log("\n-- windows do not overlap --");
  const edge = compare([{ result: "applied", appliedAt: ago(30) }], [], 30, NOW);
  ok(edge.current.applied === 0 && edge.previous.applied === 1, "exactly 30 days ago belongs to the previous window");

  console.log("\n-- where it leaks --");
  const l = leaks([
    { label: "Found", value: 100 }, { label: "Shortlisted", value: 40 },
    { label: "Applied", value: 35 }, { label: "Replied", value: 4 },
  ]);
  ok(l.worst?.from === "Found" && l.worst?.to === "Shortlisted", `biggest leak found (${l.worst?.from} → ${l.worst?.to})`);
  ok(l.worst?.lost === 60 && l.worst?.kept === 40, "lost and kept both reported");
  ok(/60 of 100 found never became shortlisted/.test(l.worst!.note), `stated in words: "${l.worst?.note}"`);
  ok(leaks([{ label: "A", value: 0 }, { label: "B", value: 0 }]).worst === null, "an empty funnel has no leak");
  ok(leaks([{ label: "A", value: 5 }, { label: "B", value: 5 }]).worst === null, "nothing lost means nothing to report");

  console.log("\n-- ranking refuses small samples --");
  const tiny = rankByReplies([
    { label: "CV A", applied: 1, replies: 1 },
    { label: "CV B", applied: 2, replies: 0 },
  ]);
  ok(tiny.spread === null, "1-of-1 is not ranked as 100%");
  ok(Boolean(tiny.blocked) && tiny.blocked!.includes(String(MIN_SAMPLE)), `and says what is needed: "${tiny.blocked}"`);
  ok(tiny.rows.every((r) => !r.enough), "both marked as not enough");

  const oneSolid = rankByReplies([
    { label: "CV A", applied: 10, replies: 5 },
    { label: "CV B", applied: 2, replies: 0 },
  ]);
  ok(oneSolid.spread === null, "one solid row is still not a comparison");
  ok(/Only one/.test(oneSolid.blocked!), `explains why: "${oneSolid.blocked}"`);

  const real = rankByReplies([
    { label: "Generic", applied: 20, replies: 1 },
    { label: "Tailored", applied: 10, replies: 5 },
  ]);
  ok(real.spread !== null, "two solid rows can be compared");
  ok(real.spread!.best.label === "Tailored" && real.spread!.best.rate === 50, "best by rate, not by volume");
  ok(real.spread!.gap === 45, `gap reported (${real.spread!.gap} points)`);
  ok(real.rows[0].label === "Tailored", "sorted best first");

  const mixed = rankByReplies([
    { label: "Small", applied: 1, replies: 1 },
    { label: "Big", applied: 20, replies: 2 },
    { label: "Mid", applied: 8, replies: 3 },
  ]);
  ok(mixed.rows[mixed.rows.length - 1].label === "Small", "under-sampled rows sink below ranked ones");
  ok(mixed.spread!.best.label === "Mid", "the 100% row never wins on one application");

  console.log("\n-- weekly trend --");
  const w = weekly([{ createdAt: ago(3) }], apps(2, 3, 1), 8, NOW);
  ok(w.length === 8, "eight weeks returned");
  ok(w[7].applied === 2 && w[7].replies === 1 && w[7].found === 1, "this week counted in the last bucket");
  ok(w[0].applied === 0, "older weeks are empty, not undefined");
  ok(w.every((x) => typeof x.label === "string" && x.label.length > 0), "every week has a label");
}
main();
