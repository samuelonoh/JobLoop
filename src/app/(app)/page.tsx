import { db } from "@/lib/db";
import { nextRunAt } from "@/lib/runner";
import { Icon, ScoreRing } from "../_ui";
import { isResponse } from "@/lib/pipeline";

export const dynamic = "force-dynamic";

// The home page answers one question: what should I do next?
//
// It is deliberately not a wall of counters. A number on its own tells you
// nothing you can act on — "12 jobs matched" is only useful as "12 jobs are
// waiting for you to look at them", with the way to look at them right there.
// So the page leads with the single next step, then shows the actual jobs,
// then the loops that find them. Figures appear beside the thing they count.

function fmtNext(d: Date | null, active: boolean): string {
  if (!active) return "Paused";
  if (!d) return "When you ask";
  const diff = d.getTime() - Date.now();
  if (diff <= 0) return "Due now";
  const mins = Math.round(diff / 60_000);
  if (mins < 60) return `in ${mins} min`;
  const h = Math.round(mins / 60);
  return h < 24 ? `in ${h} hr${h === 1 ? "" : "s"}` : `in ${Math.round(h / 24)} days`;
}

function ago(d: Date): string {
  const mins = Math.round((Date.now() - d.getTime()) / 60_000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins} min ago`;
  const h = Math.round(mins / 60);
  if (h < 24) return `${h} hr${h === 1 ? "" : "s"} ago`;
  const days = Math.round(h / 24);
  return days < 30 ? `${days} day${days === 1 ? "" : "s"} ago` : d.toLocaleDateString();
}

export default async function Overview() {
  const [profile, loops, counts, apps, waiting] = await Promise.all([
    db.profile.findFirst({ select: { cvText: true, fullName: true } }),
    db.loop.findMany({ orderBy: [{ active: "desc" }, { createdAt: "desc" }], include: { _count: { select: { matches: true } } } }),
    db.match.groupBy({ by: ["status"], _count: { _all: true } }),
    db.application.findMany({ select: { result: true } }),
    db.match.findMany({
      where: { status: "new" },
      orderBy: [{ score: "desc" }, { createdAt: "desc" }],
      take: 6,
      include: { loop: { select: { title: true } } },
    }),
  ]);

  const n = (s: string) => counts.find((c) => c.status === s)?._count._all ?? 0;
  const newCount = n("new");
  const shortlisted = n("shortlisted");
  const total = counts.reduce((sum, c) => sum + c._count._all, 0);
  const applied = apps.length;
  const replies = apps.filter((a) => isResponse(a.result)).length;

  const hasCv = Boolean(profile?.cvText?.trim());
  const activeLoops = loops.filter((l) => l.active);
  const due = activeLoops.filter((l) => (nextRunAt(l)?.getTime() ?? Infinity) <= Date.now());
  const soonest = activeLoops
    .map((l) => nextRunAt(l))
    .filter((d): d is Date => Boolean(d))
    .sort((a, b) => a.getTime() - b.getTime())[0] ?? null;

  const firstName = (profile?.fullName ?? "").trim().split(/\s+/)[0];

  // The one thing to do next, in the order a real search actually unblocks.
  const step = !hasCv
    ? { eyebrow: "Start here", head: "Add your CV", body: "Everything else works off it — JobLoop scores each job against your CV and rewrites it for the ones you like.", cta: "Add your CV", href: "/profile" }
    : loops.length === 0
    ? { eyebrow: "Start here", head: "Create your first loop", body: "A loop is a saved search. Name the job you want and JobLoop keeps looking for it, on whatever schedule you set.", cta: "Create a loop", href: "/loops" }
    : newCount > 0
    ? { eyebrow: "Waiting for you", head: `${newCount} job${newCount === 1 ? "" : "s"} to look at`, body: "Each one is scored against your CV. Shortlist what you like and tailor your CV to it in a click.", cta: "Review jobs", href: "/matches?status=new" }
    : due.length > 0
    ? { eyebrow: "Ready", head: `${due.length} loop${due.length === 1 ? "" : "s"} due to run`, body: "Run them now, or leave them — they go on their own schedule.", cta: "Go to loops", href: "/loops" }
    : shortlisted > 0
    ? { eyebrow: "Next", head: `${shortlisted} shortlisted job${shortlisted === 1 ? "" : "s"}`, body: "Tailor your CV and cover letter to each one, then mark it applied so it shows in your progress.", cta: "Open shortlist", href: "/matches?status=shortlisted" }
    : { eyebrow: "All caught up", head: "Nothing needs you right now", body: soonest ? `Your loops run again ${fmtNext(soonest, true).toLowerCase()}. New jobs land on the Matches page.` : "Turn a loop on and new jobs will start landing on the Matches page.", cta: "View all jobs", href: "/matches" };

  // Progress reads as one sentence, in order, not four separate scoreboards.
  const journey = [
    { l: "Found", v: total, href: "/matches" },
    { l: "Shortlisted", v: shortlisted, href: "/matches?status=shortlisted" },
    { l: "Applied", v: applied, href: "/applications" },
    { l: "Replies", v: replies, href: "/applications" },
  ];

  return (
    <>
      <header className="topbar">
        <div>
          <div className="crumb">Workspace</div>
          <h1>{firstName ? `Hello, ${firstName}` : "Your job search"}</h1>
        </div>
        <a href="/loops" className="btn"><Icon.loops size={17} />New loop</a>
      </header>

      <div className="content">
        {/* The next step, stated once, with the way to do it. */}
        <section className="next">
          <div className="next-text">
            <div className="next-eyebrow">{step.eyebrow}</div>
            <h2>{step.head}</h2>
            <p>{step.body}</p>
          </div>
          <a href={step.href} className="btn btn-lg next-cta">{step.cta}<Icon.arrow size={18} /></a>
        </section>

        {/* Progress — a path, read left to right, not a row of tiles. */}
        {total > 0 && (
          <nav className="journey" aria-label="Your progress">
            {journey.map((j, i) => (
              <a key={j.l} href={j.href} className="journey-step">
                <span className="journey-v">{j.v}</span>
                <span className="journey-l">{j.l}</span>
                {i < journey.length - 1 && <span className="journey-arrow" aria-hidden>→</span>}
              </a>
            ))}
          </nav>
        )}

        {/* The jobs themselves, not a count of them. */}
        {waiting.length > 0 && (
          <section className="sect">
            <div className="sect-head">
              <h2>Waiting for you</h2>
              <a href="/matches?status=new" className="sect-link">See all {newCount} <Icon.arrow size={15} /></a>
            </div>
            <ul className="jobs">
              {waiting.map((m) => (
                <li key={m.id} className="job">
                  <ScoreRing score={m.score} size={46} />
                  <div className="job-main">
                    <a href={`/matches?focus=${m.id}`} className="job-title">{m.title}</a>
                    {/* One run of text, so a wrap never leaves a separator
                        stranded at the end of a line. */}
                    <div className="job-meta">
                      <span className="job-co">{m.company || "Company not listed"}</span>
                      <span>{[m.location, m.loop.title].filter(Boolean).map((t) => ` · ${t}`).join("")}</span>
                    </div>
                  </div>
                  <div className="job-side">
                    <span className="job-when">{ago(m.createdAt)}</span>
                    <a href={m.jobUrl} target="_blank" rel="noreferrer" className="btn btn-sm btn-ghost">Open posting</a>
                  </div>
                </li>
              ))}
            </ul>
          </section>
        )}

        {/* The loops that find them. */}
        <section className="sect">
          <div className="sect-head">
            <h2>Your loops</h2>
            <a href="/loops" className="sect-link">Manage <Icon.arrow size={15} /></a>
          </div>
          {loops.length === 0 ? (
            <div className="blank">
              <b>No loops yet</b>
              <span>Name a job you want and JobLoop keeps looking for it.</span>
              <a href="/loops" className="btn">Create a loop</a>
            </div>
          ) : (
            <ul className="loops-list">
              {loops.map((l) => {
                const at = nextRunAt(l);
                const isDue = l.active && (at?.getTime() ?? Infinity) <= Date.now();
                return (
                  <li key={l.id} className={`loop-row${l.active ? "" : " off"}`}>
                    <span className={`dot-state${l.active ? " on" : ""}`} aria-hidden />
                    <div className="loop-row-main">
                      <a href="/loops" className="loop-row-title">{l.title}</a>
                      <div className="loop-row-meta">
                        {l.location || "Anywhere"}
                        {(l.workplace || l.remoteOnly) && <> · {l.workplace ? l.workplace[0].toUpperCase() + l.workplace.slice(1) : "Remote"}</>}
                      </div>
                    </div>
                    <span className="loop-row-count"><b>{l._count.matches}</b> found</span>
                    <span className={`loop-row-next${isDue ? " due" : ""}`}>{fmtNext(at, l.active)}</span>
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        {total > 0 && newCount === 0 && (
          <p className="caught-up">
            Nothing new since your last run. <a href="/matches">Browse everything you&rsquo;ve found</a>.
          </p>
        )}
      </div>
    </>
  );
}
