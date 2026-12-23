import { diagnose, headline, type Snapshot } from "@/lib/coach-checks";

const ok = (c: boolean, what: string) => console.log(c ? `  PASS ${what}` : `  FAIL ${what}`);
const day = 86_400_000;
const ago = (d: number) => new Date(Date.now() - d * day);

const base: Snapshot = {
  cvSet: true, cvScore: 80, cvCount: 1,
  loops: [{ title: "Frontend Developer", active: true, matches: 20, lastRunAt: ago(1), schedule: "daily" }],
  matches: [], applications: [], outreach: [],
  interviewsBooked: 0, interviewsPractised: 0, cvLabels: {},
};
const snap = (over: Partial<Snapshot>): Snapshot => ({ ...base, ...over });
const app = (over: Partial<Snapshot["applications"][number]> = {}) => ({
  result: "applied", appliedAt: ago(20), lastActivityAt: ago(20),
  nextActionAt: null, cvId: null, tailored: false, ...over,
});
const match = (over: Partial<Snapshot["matches"][number]> = {}) => ({
  status: "new", score: 80, createdAt: ago(2), ...over,
});
const ids = (s: Snapshot) => diagnose(s).map((f) => f.id);

function main() {
  console.log("-- blockers stop everything else being said --");
  const noCv = diagnose(snap({ cvSet: false, matches: [match()], applications: [app()] }));
  ok(noCv.length === 1 && noCv[0].id === "no-cv", `only the blocker is raised (got ${noCv.map((f) => f.id).join(", ")})`);
  ok(noCv[0].severity === "blocking", "marked blocking");
  const noLoops = diagnose(snap({ loops: [] }));
  ok(noLoops.length === 1 && noLoops[0].id === "no-loops", "no loops is also a full stop");

  console.log("\n-- a loop that finds nothing --");
  ok(ids(snap({ loops: [{ title: "Quantum Chef", active: true, matches: 0, lastRunAt: ago(1), schedule: "daily" }] }))
      .includes("barren-loops"), "a run-but-empty loop is flagged");
  ok(!ids(snap({ loops: [{ title: "New one", active: true, matches: 0, lastRunAt: null, schedule: "daily" }] }))
      .includes("barren-loops"), "a loop that has never run is not blamed for finding nothing");

  console.log("\n-- the shortlist bottleneck --");
  const stalled = snap({ matches: Array.from({ length: 6 }, () => match({ status: "shortlisted" })) });
  ok(ids(stalled).includes("shortlist-stall"), "shortlisted but nothing sent");
  const sending = snap({
    matches: Array.from({ length: 6 }, () => match({ status: "shortlisted" })),
    applications: Array.from({ length: 5 }, () => app()),
  });
  ok(!ids(sending).includes("shortlist-stall"), "not raised once applications are going out");

  console.log("\n-- volume without replies --");
  const silent = snap({
    matches: Array.from({ length: 20 }, () => match({ score: 80, status: "applied" })),
    applications: Array.from({ length: 12 }, () => app()),
  });
  const f = diagnose(silent).find((x) => x.id === "no-replies");
  ok(Boolean(f), "12 applications and no replies is raised");
  ok(f!.fix.includes("CV or the application"), "with good fit, it blames the CV not the targeting");
  const silentBadFit = snap({
    matches: Array.from({ length: 20 }, () => match({ score: 40 })),
    applications: Array.from({ length: 12 }, () => app()),
  });
  const f2 = diagnose(silentBadFit).find((x) => x.id === "no-replies");
  ok(f2!.fix.includes("not a strong match"), "with poor fit, it blames the loops");
  ok(f2!.href === "/loops", "and sends you to the loops, not the CV");

  console.log("\n-- things going quiet --");
  ok(ids(snap({ applications: [app(), app()] })).includes("quiet-applications"), "two silent applications raised");
  ok(!ids(snap({ applications: [app({ lastActivityAt: ago(2) }), app({ lastActivityAt: ago(1) })] }))
      .includes("quiet-applications"), "recent ones are left alone");
  ok(!ids(snap({ applications: [app({ nextActionAt: new Date(Date.now() + 3 * day) }), app({ nextActionAt: new Date(Date.now() + 3 * day) })] }))
      .includes("quiet-applications"), "ones you already set a reminder on are left alone");
  ok(ids(snap({ applications: [app({ nextActionAt: ago(1) })] })).includes("followups-due"), "an overdue reminder is raised");
  ok(!ids(snap({ applications: [app({ result: "rejected", lastActivityAt: ago(40) })] })).includes("quiet-applications"),
     "a closed application is not something to chase");

  console.log("\n-- channels --");
  ok(ids(snap({ applications: Array.from({ length: 9 }, () => app()) })).includes("no-outreach"),
     "nine portal applications and no direct email");
  ok(ids(snap({ outreach: [{ status: "sent", sentAt: ago(9), sendCount: 1 }, { status: "sent", sentAt: ago(9), sendCount: 1 }] }))
      .includes("outreach-unchased"), "sent once and left");
  ok(!ids(snap({ outreach: [{ status: "sent", sentAt: ago(9), sendCount: 2 }, { status: "sent", sentAt: ago(9), sendCount: 2 }] }))
      .includes("outreach-unchased"), "already followed up is not nagged");
  ok(ids(snap({ outreach: [{ status: "draft", sentAt: null, sendCount: 0 }, { status: "draft", sentAt: null, sendCount: 0 }] }))
      .includes("outreach-drafts"), "drafts that never went out");

  console.log("\n-- the end of the funnel --");
  ok(ids(snap({ interviewsBooked: 2, interviewsPractised: 0 })).includes("unpractised"), "interviews with no practice");
  ok(!ids(snap({ interviewsBooked: 2, interviewsPractised: 2 })).includes("unpractised"), "practised ones are not nagged");

  console.log("\n-- which CV actually works --");
  const cvs = snap({
    cvLabels: { a: "Frontend CV", b: "Generic CV" },
    applications: [
      ...Array.from({ length: 6 }, () => app({ cvId: "a", result: "interview" })),
      ...Array.from({ length: 6 }, () => app({ cvId: "b" })),
    ],
  });
  const cvFinding = diagnose(cvs).find((x) => x.id === "cv-performance");
  ok(Boolean(cvFinding), `compared: "${cvFinding?.title}"`);
  ok(cvFinding!.title.includes("Frontend CV") && cvFinding!.title.includes("100%"), "names the winner and its rate");
  const tooFew = snap({
    cvLabels: { a: "A", b: "B" },
    applications: [app({ cvId: "a", result: "interview" }), app({ cvId: "b" })],
  });
  ok(!ids(tooFew).includes("cv-performance"), "two applications is not enough to compare");

  console.log("\n-- ordering and headline --");
  const messy = snap({
    cvScore: 50,
    matches: Array.from({ length: 20 }, () => match()),
    applications: Array.from({ length: 12 }, () => app()),
    outreach: [{ status: "draft", sentAt: null, sendCount: 0 }, { status: "draft", sentAt: null, sendCount: 0 }],
  });
  const all = diagnose(messy);
  const severities = all.map((x) => x.severity);
  ok(severities.indexOf("problem") < severities.lastIndexOf("opportunity"), "problems rank above opportunities");
  ok(all.every((x) => x.fix && x.href && x.cta), "every finding carries a fix and somewhere to do it");
  ok(headline(diagnose(snap({ cvSet: false }))) === "No CV on file", "headline takes the blocker");
  ok(headline([]) === "Nothing is blocking you", "an empty diagnosis still reads properly");

  console.log("\n-- a healthy search --");
  const healthy = snap({
    matches: Array.from({ length: 20 }, () => match({ status: "applied", score: 82 })),
    applications: Array.from({ length: 10 }, (_, i) => app({
      result: i < 3 ? "interview" : "applied",
      lastActivityAt: ago(1), tailored: true,
    })),
    outreach: [{ status: "replied", sentAt: ago(5), sendCount: 2 }],
  });
  const good = diagnose(healthy);
  ok(!good.some((x) => x.severity === "blocking" || x.severity === "problem"),
     `no problems raised (got: ${good.map((x) => x.id).join(", ") || "none"})`);
  ok(good.some((x) => x.id === "working"), "and it says what is going right");
}
main();
