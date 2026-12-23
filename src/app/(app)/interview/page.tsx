import { db } from "@/lib/db";
import { createInterview } from "@/app/actions";
import { Icon, ScoreRing } from "@/app/_ui";
import { SubmitButton } from "@/app/_submit";
import { CATEGORIES, readiness } from "@/lib/interview";
import { stage } from "@/lib/pipeline";

export const dynamic = "force-dynamic";

type QItem = { q: string; category: string; a: string; score: number };

function parse(json: string): QItem[] {
  try {
    const v = JSON.parse(json) as Partial<QItem>[];
    return Array.isArray(v) ? v.map((x) => ({
      q: String(x.q ?? ""), category: String(x.category ?? "behavioural"),
      a: String(x.a ?? ""), score: Number(x.score ?? 0),
    })).filter((x) => x.q) : [];
  } catch {
    return [];
  }
}

export default async function InterviewPage() {
  const [sessions, matches, interviewing] = await Promise.all([
    db.interview.findMany({ orderBy: { createdAt: "desc" } }),
    db.match.findMany({ orderBy: [{ score: "desc" }], take: 60, select: { id: true, title: true, company: true } }),
    // Jobs you have an interview for. Those are not practice — they have a
    // date attached, and they are why this page exists.
    db.application.findMany({
      where: { result: { in: ["screening", "interview"] } },
      include: { match: { select: { id: true, title: true, company: true } } },
      orderBy: { lastActivityAt: "desc" },
    }),
  ]);

  const practisedFor = new Set(sessions.map((s) => s.matchId).filter(Boolean));
  const waiting = interviewing.filter((a) => !practisedFor.has(a.matchId));

  return (
    <>
      <header className="topbar">
        <div><div className="crumb">Workspace</div><h1>Mock interview</h1></div>
        <div className="topbar-actions">
          {sessions.length > 0 && <span className="stat-inline"><b>{sessions.length}</b> sessions</span>}
          <a href="#start" className="btn"><Icon.chat size={16} />New session</a>
        </div>
      </header>

      <div className="content">
        {/* The real reason to be here: a job that has reached an interview. */}
        {waiting.length > 0 && (
          <section className="next">
            <div className="next-text">
              <div className="next-eyebrow">You have an interview</div>
              <h2>{waiting[0].match.title}{waiting[0].match.company ? ` at ${waiting[0].match.company}` : ""}</h2>
              <p>
                This one is at {stage(waiting[0].result).l.toLowerCase()} stage and you have not practised for it.
                Seven questions written from that job ad and your CV — asked one at a time, out loud, against a clock.
              </p>
            </div>
            <form action={createInterview} className="next-cta">
              <input type="hidden" name="matchId" value={waiting[0].match.id} />
              <SubmitButton className="btn btn-lg" pendingLabel="Writing questions…">
                Practise for it<Icon.arrow size={18} />
              </SubmitButton>
            </form>
          </section>
        )}

        {sessions.length === 0 && waiting.length === 0 && (
          <section className="next">
            <div className="next-text">
              <div className="next-eyebrow">What this is for</div>
              <h2>Practise the way it actually happens</h2>
              <p>
                One question at a time, which you have not seen. Answer out loud — your browser
                transcribes it, nothing is uploaded — against a clock. JobLoop measures how you
                delivered it (length, pace, filler words, whether you gave a result) for free and
                instantly, then grades what you actually said.
              </p>
            </div>
            <a href="#start" className="btn btn-lg next-cta">Start a session<Icon.arrow size={18} /></a>
          </section>
        )}

        {/* Sessions */}
        {sessions.length > 0 && (
          <section className="sect">
            <div className="sect-head">
              <h2>Your sessions</h2>
              <span className="hint">{sessions.length} total</span>
            </div>
            <ul className="jobs">
              {sessions.map((s) => {
                const qs = parse(s.questions);
                const { answered, total, avg } = readiness(qs);
                const next = qs.findIndex((x) => !x.a.trim());
                return (
                  <li key={s.id} className="job">
                    {avg > 0 ? <ScoreRing score={avg} size={46} /> : <span className="job-blank">{answered}/{total}</span>}
                    <div className="job-main">
                      <a href={`/interview/${s.id}${next >= 0 ? `?q=${next}` : ""}`} className="job-title">
                        {s.role || "Practice session"}
                      </a>
                      <div className="job-meta">
                        <span className="job-co">{s.company || "No company"}</span>
                        {` · ${answered} of ${total} answered`}
                        {` · ${s.createdAt.toLocaleDateString()}`}
                      </div>
                    </div>
                    <div className="job-side">
                      <a href={`/interview/${s.id}${next >= 0 ? `?q=${next}` : ""}`} className="btn btn-sm btn-ghost">
                        {answered === 0 ? "Start" : next >= 0 ? "Continue" : "Review"}
                      </a>
                    </div>
                  </li>
                );
              })}
            </ul>
          </section>
        )}

        {/* Start one */}
        <section className="sect" id="start">
          <details className="logger" open={sessions.length === 0}>
            <summary><Icon.chat size={15} />Start a session</summary>
            <div className="logger-body logger-single">
              <div className="logger-col">
                <p className="hint hint-lead">
                  Pick a job and the questions come from its ad and your CV, including one that
                  presses on the weakest point of your CV for that role. Seven questions, in a mix:
                  {" "}{CATEGORIES.map((c) => c.l.toLowerCase()).join(", ")}.
                </p>
                <form action={createInterview} className="logger-form">
                  <label className="fld">
                    <span>Which job</span>
                    <select name="matchId" className="select" defaultValue="">
                      <option value="">Not a specific job — type the role below</option>
                      {matches.map((m) => (
                        <option key={m.id} value={m.id}>{m.title}{m.company ? ` — ${m.company}` : ""}</option>
                      ))}
                    </select>
                  </label>
                  <div className="logger-row">
                    <label className="fld">
                      <span>Role <i>if not from a job</i></span>
                      <input name="role" className="input" placeholder="Backend Engineer" />
                    </label>
                    <label className="fld">
                      <span>Company <i>optional</i></span>
                      <input name="company" className="input" placeholder="Stripe" />
                    </label>
                  </div>
                  <SubmitButton className="btn" pendingLabel="Writing questions…">
                    <Icon.wand size={15} />Write my questions
                  </SubmitButton>
                </form>
              </div>
            </div>
          </details>
        </section>
      </div>
    </>
  );
}
