import { CHASE_AFTER_DAYS, daysSince, isOpen, isResponse } from "./pipeline";

// Why the search is not working, worked out from the data rather than asked.
//
// The coach was a chat box with four canned prompts, which puts the burden on
// you to know what to ask. But the answer is already in the database: if you
// have sent forty applications and had no reply, nothing you type is more
// useful than being told that, with the number attached.
//
// Every check here is deterministic — no model, no tokens, instant, and the
// same answer twice. That matters for a diagnosis: advice that changes when
// you ask again is not advice. The model's job is the conversation below,
// where judgement actually helps.

export type Severity = "blocking" | "problem" | "opportunity" | "good";

export type Finding = {
  id: string;
  severity: Severity;
  /** The headline, which must state the problem, not the category. */
  title: string;
  /** The figures that prove it. Shown as the subtitle. */
  detail: string;
  /** What to do about it. One instruction, not a lecture. */
  fix: string;
  /** Where to go and do it. */
  href: string;
  cta: string;
};

/** Everything the checks read. Taken as a plain snapshot so they can be
 *  tested against any situation without a database behind them. */
export type Snapshot = {
  cvSet: boolean;
  cvScore: number;
  cvCount: number;
  loops: { title: string; active: boolean; matches: number; lastRunAt: Date | null; schedule: string }[];
  matches: { status: string; score: number; createdAt: Date }[];
  applications: {
    result: string;
    appliedAt: Date;
    lastActivityAt: Date;
    nextActionAt: Date | null;
    cvId: string | null;
    tailored: boolean;
  }[];
  outreach: { status: string; sentAt: Date | null; sendCount: number }[];
  /** Match ids that have an interview session, against applications at
   *  interview stage. */
  interviewsBooked: number;
  interviewsPractised: number;
  cvLabels: Record<string, string>;
};

const pct = (n: number, d: number) => (d ? Math.round((n / d) * 100) : 0);

/** Order findings so the thing stopping everything else comes first. */
const RANK: Record<Severity, number> = { blocking: 0, problem: 1, opportunity: 2, good: 3 };

export function diagnose(s: Snapshot): Finding[] {
  const out: Finding[] = [];
  const add = (f: Finding) => out.push(f);

  const totalMatches = s.matches.length;
  const newMatches = s.matches.filter((m) => m.status === "new").length;
  const shortlisted = s.matches.filter((m) => m.status === "shortlisted").length;
  const applied = s.applications.length;
  const replies = s.applications.filter((a) => isResponse(a.result)).length;
  const replyRate = pct(replies, applied);
  const avgFit = totalMatches ? Math.round(s.matches.reduce((n, m) => n + m.score, 0) / totalMatches) : 0;

  // --- things that stop everything else -------------------------------
  if (!s.cvSet) {
    add({
      id: "no-cv", severity: "blocking",
      title: "No CV on file",
      detail: "Scoring, tailoring, cover letters and interview questions all read from it.",
      fix: "Upload your CV and everything else starts working.",
      href: "/profile", cta: "Add your CV",
    });
    return out;   // nothing below this is worth saying yet
  }

  if (s.loops.length === 0) {
    add({
      id: "no-loops", severity: "blocking",
      title: "No loops running",
      detail: "Nothing is searching, so nothing will arrive.",
      fix: "Name the job you want and set it to run daily.",
      href: "/loops", cta: "Create a loop",
    });
    return out;
  }

  // --- the funnel, in the order it leaks ------------------------------

  // A loop that has run and found nothing is searching for the wrong thing.
  const barren = s.loops.filter((l) => l.lastRunAt && l.matches === 0);
  if (barren.length) {
    add({
      id: "barren-loops", severity: "problem",
      title: barren.length === 1 ? `"${barren[0].title}" has found nothing` : `${barren.length} loops have found nothing`,
      detail: `${barren.map((l) => `"${l.title}"`).join(", ")} ${barren.length === 1 ? "has" : "have"} run but returned no jobs.`,
      fix: "Broaden the title, clear the location, or widen the workplace filter — one of those three is too tight.",
      href: "/loops", cta: "Open loops",
    });
  }

  // Jobs arriving faster than they are read.
  if (newMatches >= 15 && newMatches > applied * 3) {
    add({
      id: "unreviewed", severity: "problem",
      title: `${newMatches} jobs waiting to be looked at`,
      detail: `${newMatches} of ${totalMatches} found jobs are still unreviewed.`,
      fix: "Work down the list by fit score and shortlist or dismiss each one. A backlog hides the good ones.",
      href: "/matches?status=new", cta: "Review them",
    });
  }

  // The commonest bottleneck in any job search.
  if (shortlisted >= 3 && applied === 0) {
    add({
      id: "shortlist-stall", severity: "problem",
      title: `${shortlisted} shortlisted, none applied to`,
      detail: "Shortlisting is not applying. Nothing happens until something is sent.",
      fix: "Tailor your CV to the best one and send it today.",
      href: "/matches?status=shortlisted", cta: "Open shortlist",
    });
  } else if (shortlisted >= 5 && applied > 0 && shortlisted > applied * 2) {
    add({
      id: "shortlist-backlog", severity: "opportunity",
      title: `${shortlisted} shortlisted but only ${applied} sent`,
      detail: "The shortlist is growing faster than the applications.",
      fix: "Pick the three best and apply to them before adding more.",
      href: "/matches?status=shortlisted", cta: "Open shortlist",
    });
  }

  // Volume without replies is a targeting or CV problem, not a volume one.
  if (applied >= 10 && replies === 0) {
    add({
      id: "no-replies", severity: "problem",
      title: `${applied} applications, no replies`,
      detail: `A reply rate of 0% across ${applied} applications. Sending more of the same will not change it.`,
      fix: avgFit < 65
        ? `Average fit is only ${avgFit}. Your loops are finding jobs you are not a strong match for — tighten them before sending more.`
        : "Fit scores are fine, so the CV or the application itself is the problem. Run an ATS check and tailor per job.",
      href: avgFit < 65 ? "/loops" : "/tailor", cta: avgFit < 65 ? "Tune your loops" : "Check your CV",
    });
  } else if (applied >= 8 && replyRate > 0 && replyRate < 10) {
    add({
      id: "low-replies", severity: "opportunity",
      title: `Reply rate is ${replyRate}%`,
      detail: `${replies} replies from ${applied} applications.`,
      fix: "Around one in ten is normal for untailored applications. Tailoring per job and emailing a human are what move it.",
      href: "/outreach", cta: "Email someone",
    });
  }

  // Loops that find poor matches waste everything downstream.
  if (totalMatches >= 10 && avgFit < 55) {
    add({
      id: "low-fit", severity: "problem",
      title: `Average fit is only ${avgFit}`,
      detail: `Across ${totalMatches} jobs. Your loops are finding work you are not well matched to.`,
      fix: "Narrow the job title, or update your CV so it reflects what you actually want to do next.",
      href: "/loops", cta: "Tune your loops",
    });
  }

  // --- things already sent, going quiet -------------------------------
  const quiet = s.applications.filter(
    (a) => isOpen(a.result) && !a.nextActionAt && daysSince(a.lastActivityAt) >= CHASE_AFTER_DAYS,
  ).length;
  if (quiet >= 2) {
    add({
      id: "quiet-applications", severity: "opportunity",
      title: `${quiet} applications have gone quiet`,
      detail: `No movement on them for ${CHASE_AFTER_DAYS} days or more, and no follow-up set.`,
      fix: "A short, polite follow-up on each. It is the cheapest reply you will ever get.",
      href: "/applications", cta: "See them",
    });
  }

  const due = s.applications.filter((a) => a.nextActionAt && a.nextActionAt.getTime() <= Date.now()).length;
  if (due > 0) {
    add({
      id: "followups-due", severity: "problem",
      title: `${due} follow-up${due === 1 ? "" : "s"} due today`,
      detail: "You set a reminder and the date has passed.",
      fix: "Send them now, while the application is still recent enough to be remembered.",
      href: "/applications", cta: "Chase them",
    });
  }

  // --- channels not being used ----------------------------------------
  if (applied >= 8 && s.outreach.length === 0) {
    add({
      id: "no-outreach", severity: "opportunity",
      title: "Every application went through a portal",
      detail: `${applied} applications, no direct emails. A portal application joins a queue; an email reaches a person.`,
      fix: "Pick the three jobs you most want and email someone at each company about them.",
      href: "/outreach", cta: "Write one",
    });
  }

  const sentOutreach = s.outreach.filter((o) => o.status !== "draft");
  const unchased = sentOutreach.filter((o) => o.sendCount < 2 && o.status === "sent").length;
  if (unchased >= 2) {
    add({
      id: "outreach-unchased", severity: "opportunity",
      title: `${unchased} emails sent once and left`,
      detail: "One unanswered email is a coin flip. A single follow-up is where most replies come from.",
      fix: "The follow-up is already written for each of them. Send it.",
      href: "/outreach", cta: "Open outreach",
    });
  }

  const drafts = s.outreach.filter((o) => o.status === "draft").length;
  if (drafts >= 2) {
    add({
      id: "outreach-drafts", severity: "opportunity",
      title: `${drafts} emails written but never sent`,
      detail: "They are drafted, addressed and waiting.",
      fix: "Read them once and send them. A draft reaches nobody.",
      href: "/outreach", cta: "Send them",
    });
  }

  // --- the end of the funnel ------------------------------------------
  const unpractised = s.interviewsBooked - s.interviewsPractised;
  if (unpractised > 0) {
    add({
      id: "unpractised", severity: "problem",
      title: `${unpractised} interview${unpractised === 1 ? "" : "s"} with no practice`,
      detail: "You got through the hardest part of the funnel and have not rehearsed for it.",
      fix: "Seven questions from that job ad and your CV, answered out loud. Twenty minutes.",
      href: "/interview", cta: "Practise",
    });
  }

  // Sending the same generic CV everywhere.
  const untailored = s.applications.filter((a) => !a.tailored).length;
  if (applied >= 5 && untailored === applied) {
    add({
      id: "untailored", severity: "opportunity",
      title: "No application used a tailored CV",
      detail: `All ${applied} went out on the same document.`,
      fix: "Tailor to the job ad before sending. It is the single biggest lever on getting past the first filter.",
      href: "/tailor", cta: "Tailor one",
    });
  }

  // Which CV actually gets replies — only once there is enough to compare.
  const byCv = new Map<string, { sent: number; replies: number }>();
  for (const a of s.applications) {
    const k = a.cvId ?? "primary";
    const e = byCv.get(k) ?? { sent: 0, replies: 0 };
    e.sent++;
    if (isResponse(a.result)) e.replies++;
    byCv.set(k, e);
  }
  const comparable = [...byCv.entries()].filter(([, v]) => v.sent >= 5);
  if (comparable.length >= 2) {
    const ranked = comparable
      .map(([k, v]) => ({ k, rate: pct(v.replies, v.sent), sent: v.sent }))
      .sort((a, b) => b.rate - a.rate);
    const best = ranked[0], worst = ranked[ranked.length - 1];
    if (best.rate - worst.rate >= 15) {
      const name = (k: string) => s.cvLabels[k] ?? "your primary CV";
      add({
        id: "cv-performance", severity: "opportunity",
        title: `"${name(best.k)}" gets ${best.rate}% replies, "${name(worst.k)}" gets ${worst.rate}%`,
        detail: `Over ${best.sent} and ${worst.sent} applications.`,
        fix: `Use "${name(best.k)}" as the base for new applications, or work out what it does differently.`,
        href: "/cvs", cta: "Compare CVs",
      });
    }
  }

  // A low CV score is worth saying once there is nothing more urgent.
  if (s.cvScore > 0 && s.cvScore < 65) {
    add({
      id: "weak-cv", severity: "problem",
      title: `Your CV scores ${s.cvScore} out of 100`,
      detail: "That is the score an ATS check gave the document every application starts from.",
      fix: "Fix the CV once and every application after it improves.",
      href: "/profile", cta: "Review your CV",
    });
  }

  // --- something going right, which is worth knowing too ---------------
  if (!out.some((f) => f.severity === "blocking" || f.severity === "problem")) {
    if (applied >= 5 && replyRate >= 15) {
      add({
        id: "working", severity: "good",
        title: `Reply rate is ${replyRate}%`,
        detail: `${replies} replies from ${applied} applications, which is well above average.`,
        fix: "Whatever you changed, keep doing it. More volume at this rate is the fastest route now.",
        href: "/matches", cta: "Find more",
      });
    } else if (totalMatches === 0) {
      add({
        id: "waiting", severity: "good",
        title: "Set up and waiting",
        detail: "Your loops are configured but have not found anything yet.",
        fix: "Run one by hand to see what comes back, rather than waiting for the schedule.",
        href: "/loops", cta: "Run a loop",
      });
    }
  }

  return out.sort((a, b) => RANK[a.severity] - RANK[b.severity]);
}

/** One line for the top of the page, and for the model's context. */
export function headline(findings: Finding[]): string {
  const blocking = findings.find((f) => f.severity === "blocking");
  if (blocking) return blocking.title;
  const problems = findings.filter((f) => f.severity === "problem");
  if (problems.length) return problems[0].title;
  const opportunities = findings.filter((f) => f.severity === "opportunity");
  if (opportunities.length) return `${opportunities.length} thing${opportunities.length === 1 ? "" : "s"} worth doing`;
  return "Nothing is blocking you";
}
