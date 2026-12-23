import { db } from "./db";
import { isResponse, stage } from "./pipeline";
import { diagnose, headline, type Finding, type Snapshot } from "./coach-checks";

// What the coach knows.
//
// The old context was written before stages, follow-ups, outreach and
// interview practice existed, so the coach was blind to half the app — it
// could not see that you had three overdue follow-ups or an interview you had
// not prepared for, which are the most useful things it could possibly say.
//
// It also handed over totals and nothing else. Totals are not a diagnosis:
// "12 applications, 0 responses" is only useful once something says that is
// the problem. So the findings are computed first, deterministically, and the
// model is given them as facts to reason about rather than numbers to guess at.

/** Read the whole search into the shape the checks expect. */
export async function buildSnapshot(): Promise<Snapshot> {
  const [profile, loops, matches, applications, outreach, cvs, tailorings, interviews] = await Promise.all([
    db.profile.findFirst(),
    db.loop.findMany({ include: { _count: { select: { matches: true } } } }),
    db.match.findMany({ select: { status: true, score: true, createdAt: true, loopId: true } }),
    db.application.findMany({
      select: { result: true, appliedAt: true, lastActivityAt: true, nextActionAt: true, cvId: true, matchId: true },
    }),
    db.outreach.findMany({ select: { status: true, sentAt: true, sendCount: true } }),
    db.cv.findMany({ select: { id: true, label: true } }),
    db.tailoring.findMany({ where: { tailored: true }, select: { matchId: true } }),
    db.interview.findMany({ select: { matchId: true } }),
  ]);

  const tailoredFor = new Set(tailorings.map((t) => t.matchId).filter(Boolean));
  const practisedFor = new Set(interviews.map((i) => i.matchId).filter(Boolean));
  // Interviews worth preparing for are the ones with a date attached, not
  // every application ever sent.
  const atInterview = applications.filter((a) => a.result === "screening" || a.result === "interview");

  return {
    cvSet: Boolean(profile?.cvText?.trim()),
    cvScore: profile?.cvReviewScore ?? 0,
    cvCount: cvs.length,
    loops: loops.map((l) => ({
      title: l.title, active: l.active, matches: l._count.matches,
      lastRunAt: l.lastRunAt, schedule: l.schedule,
    })),
    matches: matches.map((m) => ({ status: m.status, score: m.score, createdAt: m.createdAt })),
    applications: applications.map((a) => ({
      result: a.result, appliedAt: a.appliedAt, lastActivityAt: a.lastActivityAt,
      nextActionAt: a.nextActionAt, cvId: a.cvId, tailored: tailoredFor.has(a.matchId),
    })),
    outreach: outreach.map((o) => ({ status: o.status, sentAt: o.sentAt, sendCount: o.sendCount })),
    interviewsBooked: atInterview.length,
    interviewsPractised: atInterview.filter((a) => practisedFor.has(a.matchId)).length,
    cvLabels: Object.fromEntries(cvs.map((c) => [c.id, c.label])),
  };
}

export async function buildFindings(): Promise<{ findings: Finding[]; headline: string }> {
  const findings = diagnose(await buildSnapshot());
  return { findings, headline: headline(findings) };
}

/** The context handed to the model, findings first. */
export async function buildCoachContext(): Promise<string> {
  const snap = await buildSnapshot();
  const findings = diagnose(snap);

  const applied = snap.applications.length;
  const replies = snap.applications.filter((a) => isResponse(a.result)).length;
  const respRate = applied ? Math.round((replies / applied) * 100) : 0;
  const totalMatches = snap.matches.length;
  const avgFit = totalMatches ? Math.round(snap.matches.reduce((n, m) => n + m.score, 0) / totalMatches) : 0;

  const byStage = new Map<string, number>();
  for (const a of snap.applications) byStage.set(a.result, (byStage.get(a.result) ?? 0) + 1);
  const stages = [...byStage.entries()].map(([k, n]) => `${n} ${stage(k).l.toLowerCase()}`).join(", ") || "none";

  const loopLines = snap.loops.map((l) =>
    `  - "${l.title}" (${l.active ? "active" : "paused"}, ${l.schedule}): ${l.matches} jobs found` +
    `${l.lastRunAt ? "" : ", never run"}`).join("\n");

  const sentOutreach = snap.outreach.filter((o) => o.status !== "draft").length;
  const repliedOutreach = snap.outreach.filter((o) => o.status === "replied").length;

  return [
    "WHAT JOBLOOP HAS ALREADY WORKED OUT (deterministic, from their data — treat as fact, " +
      "do not recompute or contradict these numbers):",
    findings.length
      ? findings.map((f) => `  [${f.severity}] ${f.title} — ${f.detail} Suggested: ${f.fix}`).join("\n")
      : "  Nothing is currently wrong.",
    `CV: ${snap.cvSet ? "on file" : "NOT SET"}, ATS score ${snap.cvScore || "not checked"}, ${snap.cvCount} saved variant(s).`,
    `Loops (${snap.loops.filter((l) => l.active).length} active of ${snap.loops.length}):\n${loopLines || "  none"}`,
    `Jobs: ${totalMatches} found, average fit ${avgFit}. ` +
      `${snap.matches.filter((m) => m.status === "new").length} unreviewed, ` +
      `${snap.matches.filter((m) => m.status === "shortlisted").length} shortlisted.`,
    `Applications: ${applied} sent — ${stages}. ${replies} replies (${respRate}%).`,
    `Direct outreach: ${snap.outreach.length} written, ${sentOutreach} sent, ${repliedOutreach} replied.`,
    `Interviews: ${snap.interviewsBooked} reached interview stage, ${snap.interviewsPractised} practised for.`,
  ].join("\n\n");
}
