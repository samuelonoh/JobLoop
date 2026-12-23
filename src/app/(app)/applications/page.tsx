import { db } from "@/lib/db";
import {
  setResult, logApplication, logExternalApplication,
  addApplicationNote, setFollowUp, clearFollowUp, deleteApplication,
} from "@/app/actions";
import { Icon } from "@/app/_ui";
import { Flash } from "@/app/_toast";
import { SubmitButton } from "@/app/_submit";
import { STAGES, stage, attention, daysSince, isResponse, isOpen } from "@/lib/pipeline";
import type { Prisma } from "@prisma/client";

export const dynamic = "force-dynamic";

// The application tracker.
//
// A job search is lost in the gap between sending something and hearing back:
// applications go quiet, and nobody remembers which ones. So this page is
// built around that gap — what needs chasing today sits at the top, every
// application carries how long it has been silent, and the history of each
// one survives its current stage.

type Search = { result?: string; cv?: string; saved?: string };

function fmtDate(d: Date): string {
  return d.toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
}
function fmtDay(d: Date): string {
  return d.toISOString().slice(0, 10);
}
function sinceLabel(d: Date): string {
  const n = daysSince(d);
  return n === 0 ? "today" : n === 1 ? "yesterday" : `${n} days ago`;
}

export default async function ApplicationsPage({ searchParams }: { searchParams: Promise<Search> }) {
  const sp = await searchParams;
  const resultF = sp.result && STAGES.some((s) => s.v === sp.result) ? sp.result : "";
  const cvF = sp.cv ?? "";   // "" = all, "primary" = no variant, else a cv id

  const where: Prisma.ApplicationWhereInput = {};
  if (resultF) where.result = resultF;
  if (cvF === "primary") where.cvId = null;
  else if (cvF) where.cvId = cvF;

  const [apps, all, cvs, openMatches] = await Promise.all([
    db.application.findMany({
      where,
      orderBy: { appliedAt: "desc" },
      include: {
        cv: { select: { label: true } },
        match: { include: { loop: { select: { title: true } } } },
        events: { orderBy: { at: "desc" } },
      },
    }),
    // Counts are of everything, not of the current filter — a filter that
    // changed its own chip counts would be unreadable.
    db.application.findMany({ select: { result: true, nextActionAt: true, lastActivityAt: true } }),
    db.cv.findMany({ orderBy: { createdAt: "asc" }, select: { id: true, label: true } }),
    // Jobs you could log an application for: found, not yet applied to.
    db.match.findMany({
      where: { application: null, status: { in: ["new", "shortlisted"] } },
      orderBy: [{ status: "asc" }, { score: "desc" }],
      take: 100,
      select: { id: true, title: true, company: true, status: true },
    }),
  ]);

  const countFor = (v: string) => all.filter((a) => a.result === v).length;
  const sent = all.length;
  const replied = all.filter((a) => isResponse(a.result)).length;
  const live = all.filter((a) => isOpen(a.result)).length;
  const offers = countFor("offer");
  const rate = sent ? Math.round((replied / sent) * 100) : 0;

  const needsYou = apps
    .map((a) => ({ a, why: attention(a) }))
    .filter((x): x is { a: (typeof apps)[number]; why: string } => Boolean(x.why));

  const href = (next: Partial<Search>) => {
    const q = new URLSearchParams();
    const r = next.result ?? resultF, c = next.cv ?? cvF;
    if (r) q.set("result", r);
    if (c) q.set("cv", c);
    const s = q.toString();
    return s ? `/applications?${s}` : "/applications";
  };

  const today = fmtDay(new Date());

  /** The CV picker, shared by both ways of logging an application. */
  const cvPicker = (name = "cvId") => (
    <label className="fld">
      <span>CV you sent</span>
      <select name={name} className="select" defaultValue="">
        <option value="">Primary CV</option>
        {cvs.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
      </select>
    </label>
  );

  return (
    <>
      <header className="topbar">
        <div>
          <div className="crumb">Workspace</div>
          <h1>Applications</h1>
        </div>
        <div className="topbar-actions">
          <span className="stat-inline"><b>{live}</b> still in play</span>
          <a href="#log" className="btn"><Icon.check size={16} />Log an application</a>
        </div>
      </header>

      <div className="content">
        <Flash code={sp.saved} />

        {sent === 0 ? (
          <section className="next">
            <div className="next-text">
              <div className="next-eyebrow">Nothing tracked yet</div>
              <h2>Keep every application in one place</h2>
              <p>
                Log a job the moment you apply — from your matches or from anywhere else — and
                JobLoop tracks what stage it reached, when it went quiet, and which CV you sent.
                That is what turns a pile of applications into a response rate you can act on.
              </p>
            </div>
            <a href="#log" className="btn btn-lg next-cta">Log your first one<Icon.arrow size={18} /></a>
          </section>
        ) : (
          <>
            {/* Outcomes, in the order they happen. */}
            <nav className="journey" aria-label="Outcomes">
              <span className="journey-step">
                <span className="journey-v">{sent}</span><span className="journey-l">Sent</span>
                <span className="journey-arrow" aria-hidden>→</span>
              </span>
              <a href={href({ result: "" })} className="journey-step">
                <span className="journey-v">{replied}</span>
                <span className="journey-l">Replied{sent ? ` · ${rate}%` : ""}</span>
                <span className="journey-arrow" aria-hidden>→</span>
              </a>
              <a href={href({ result: "interview" })} className="journey-step">
                <span className="journey-v">{countFor("interview")}</span><span className="journey-l">Interviewing</span>
                <span className="journey-arrow" aria-hidden>→</span>
              </a>
              <a href={href({ result: "offer" })} className="journey-step">
                <span className="journey-v">{offers}</span><span className="journey-l">Offers</span>
              </a>
            </nav>

            {/* What is actually asking for something today. */}
            {needsYou.length > 0 && (
              <section className="sect">
                <div className="sect-head">
                  <h2>Needs you today</h2>
                  <span className="hint">{needsYou.length} of {live} still in play</span>
                </div>
                <ul className="chase">
                  {needsYou.map(({ a, why }) => (
                    <li key={a.id} className="chase-row">
                      <span className="chase-why">{why}</span>
                      <div className="chase-main">
                        <a href={`#app-${a.id}`} className="chase-title">{a.match.title}</a>
                        <div className="chase-meta">
                          {a.match.company || "Company not listed"} · applied {sinceLabel(a.appliedAt)}
                          {a.nextAction && <> · {a.nextAction}</>}
                        </div>
                      </div>
                      <form action={clearFollowUp} className="inline-form">
                        <input type="hidden" name="id" value={a.id} />
                        <SubmitButton className="btn btn-sm btn-ghost" pendingLabel="Saving…">I followed up</SubmitButton>
                      </form>
                    </li>
                  ))}
                </ul>
              </section>
            )}
          </>
        )}

        {/* Log one. Open by default while there is nothing to look at. */}
        <section className="sect" id="log">
          <details className="logger" open={sent === 0}>
            <summary><Icon.check size={15} />Log an application</summary>

            <div className="logger-body">
              <div className="logger-col">
                <h4>A job JobLoop found</h4>
                <p className="hint">Marks it applied on Matches too, so it stops showing up as waiting.</p>
                {openMatches.length === 0 ? (
                  <p className="hint">Nothing left to log — every job you have found is already tracked.</p>
                ) : (
                  <form action={logApplication} className="logger-form">
                    <label className="fld">
                      <span>Which job</span>
                      <select name="matchId" className="select" required defaultValue="">
                        <option value="" disabled>Pick a job…</option>
                        {openMatches.map((m) => (
                          <option key={m.id} value={m.id}>
                            {m.title}{m.company ? ` — ${m.company}` : ""}
                          </option>
                        ))}
                      </select>
                    </label>
                    <div className="logger-row">
                      {cvPicker()}
                      <label className="fld">
                        <span>Date applied</span>
                        <input type="date" name="appliedAt" defaultValue={today} max={today} className="input" />
                      </label>
                    </div>
                    <label className="fld">
                      <span>Notes <i>optional</i></span>
                      <input name="notes" placeholder="Referred by Ada · asked for salary expectation" className="input" />
                    </label>
                    <SubmitButton className="btn" pendingLabel="Saving…">Log it</SubmitButton>
                  </form>
                )}
              </div>

              <div className="logger-col">
                <h4>A job from somewhere else</h4>
                <p className="hint">Applied direct, or through a site JobLoop does not search. Tracked the same way.</p>
                <form action={logExternalApplication} className="logger-form">
                  <div className="logger-row">
                    <label className="fld">
                      <span>Job title</span>
                      <input name="title" required placeholder="Frontend Engineer" className="input" />
                    </label>
                    <label className="fld">
                      <span>Company</span>
                      <input name="company" placeholder="Stripe" className="input" />
                    </label>
                  </div>
                  <label className="fld">
                    <span>Link to the posting <i>optional</i></span>
                    <input name="jobUrl" type="url" placeholder="https://…" className="input" />
                  </label>
                  <div className="logger-row">
                    {cvPicker("cvId")}
                    <label className="fld">
                      <span>Date applied</span>
                      <input type="date" name="appliedAt" defaultValue={today} max={today} className="input" />
                    </label>
                  </div>
                  <SubmitButton className="btn" pendingLabel="Saving…">Log it</SubmitButton>
                </form>
              </div>
            </div>
          </details>
        </section>

        {sent > 0 && (
          <section className="sect">
            <div className="sect-head">
              <h2>{resultF ? stage(resultF).l : "Everything you have sent"}</h2>
              <span className="hint">{apps.length} shown</span>
            </div>

            {/* Filters */}
            <div className="filters">
              <div className="filter-row">
                <span className="filter-key">Stage</span>
                <a href={href({ result: "" })} className={`filter-opt${resultF ? "" : " on"}`}>
                  All<span className="filter-count">{sent}</span>
                </a>
                {STAGES.filter((s) => countFor(s.v) > 0).map((s) => (
                  <a key={s.v} href={href({ result: s.v })} className={`filter-opt${resultF === s.v ? " on" : ""}`}>
                    {s.l}<span className="filter-count">{countFor(s.v)}</span>
                  </a>
                ))}
              </div>
              {cvs.length > 0 && (
                <div className="filter-row">
                  <span className="filter-key">CV sent</span>
                  <a href={href({ cv: "" })} className={`filter-opt${cvF ? "" : " on"}`}>All</a>
                  <a href={href({ cv: "primary" })} className={`filter-opt${cvF === "primary" ? " on" : ""}`}>Primary</a>
                  {cvs.map((c) => (
                    <a key={c.id} href={href({ cv: c.id })} className={`filter-opt${cvF === c.id ? " on" : ""}`}>{c.label}</a>
                  ))}
                </div>
              )}
            </div>

            {apps.length === 0 ? (
              <div className="blank">
                <b>Nothing here</b>
                <span>No application matches this filter.</span>
                <a href="/applications" className="btn btn-ghost">Clear filters</a>
              </div>
            ) : (
              <ul className="apps">
                {apps.map((a) => {
                  const st = stage(a.result);
                  const why = attention(a);
                  return (
                    <li key={a.id} id={`app-${a.id}`} className={`app${isOpen(a.result) ? "" : " closed"}`}>
                      <div className="app-head">
                        <div className="app-main">
                          <a href={a.match.jobUrl} target="_blank" rel="noreferrer" className="app-title">
                            {a.match.title}
                          </a>
                          <div className="app-meta">
                            <span className="app-co">{a.match.company || "Company not listed"}</span>
                            {a.match.location && <> · {a.match.location}</>}
                            {" · "}sent {fmtDate(a.appliedAt)}
                            {" · "}{a.cv?.label ?? "Primary CV"}
                          </div>
                        </div>
                        <div className="app-state">
                          {why && <span className="app-flag">{why}</span>}
                          <span className={`pill ${st.tone}`}><span className="dot" />{st.l}</span>
                        </div>
                      </div>

                      <div className="app-bar">
                        {/* Stage moves on change, so it is one action, not two. */}
                        <form action={setResult} className="inline-form">
                          <input type="hidden" name="id" value={a.id} />
                          <select name="result" defaultValue={a.result} className="select select-sm" aria-label="Stage">
                            {STAGES.map((s) => <option key={s.v} value={s.v}>{s.l}</option>)}
                          </select>
                          <SubmitButton className="btn btn-sm btn-ghost" pendingLabel="Saving…">Move</SubmitButton>
                        </form>

                        {isOpen(a.result) && (
                          <form action={setFollowUp} className="inline-form">
                            <input type="hidden" name="id" value={a.id} />
                            <input type="date" name="nextActionAt" className="input select-sm"
                              defaultValue={a.nextActionAt ? fmtDay(a.nextActionAt) : ""} aria-label="Follow up on" />
                            <input name="nextAction" className="input select-sm" placeholder="Chase recruiter"
                              defaultValue={a.nextAction} aria-label="Follow-up note" />
                            <SubmitButton className="btn btn-sm btn-ghost" pendingLabel="Saving…">Remind me</SubmitButton>
                          </form>
                        )}

                        <span className="app-quiet">
                          {isOpen(a.result) ? `Quiet ${sinceLabel(a.lastActivityAt)}` : `Closed ${sinceLabel(a.lastActivityAt)}`}
                        </span>
                      </div>

                      <details className="app-more">
                        <summary>History &amp; notes{a.events.length ? ` (${a.events.length})` : ""}</summary>
                        <div className="app-more-body">
                          <ol className="timeline">
                            {a.events.map((e) => (
                              <li key={e.id} className={`tl tl-${e.kind}`}>
                                <span className="tl-when">{fmtDate(e.at)}</span>
                                <span className="tl-what">{e.detail}</span>
                              </li>
                            ))}
                            {a.events.length === 0 && <li className="tl"><span className="tl-what hint">Nothing recorded yet.</span></li>}
                          </ol>

                          {a.notes && <p className="app-note">{a.notes}</p>}

                          <form action={addApplicationNote} className="app-note-form">
                            <input type="hidden" name="id" value={a.id} />
                            <input name="detail" className="input" placeholder="Spoke to Ada — take-home due Friday" />
                            <SubmitButton className="btn btn-sm" pendingLabel="Saving…">Add note</SubmitButton>
                          </form>

                          {a.coverText && (
                            <details className="app-cover">
                              <summary>Cover letter sent</summary>
                              <pre>{a.coverText}</pre>
                            </details>
                          )}

                          <div className="app-more-foot">
                            <span className="hint">Found by {a.match.loop.title} · {a.match.source || "unknown source"} · logged {a.method}</span>
                            <form action={deleteApplication}>
                              <input type="hidden" name="id" value={a.id} />
                              <SubmitButton className="btn btn-sm btn-danger" pendingLabel="Removing…">Remove</SubmitButton>
                            </form>
                          </div>
                        </div>
                      </details>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        )}
      </div>
    </>
  );
}
