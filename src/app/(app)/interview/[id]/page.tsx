import { db } from "@/lib/db";
import { answerInterview, deleteInterview } from "@/app/actions";
import { Icon, ScoreRing } from "@/app/_ui";
import { SubmitButton } from "@/app/_submit";
import { Runner } from "../_runner";
import { analyseDelivery, category, fmtSecs, readiness } from "@/lib/interview";
import { notFound } from "next/navigation";

export const dynamic = "force-dynamic";

type QItem = { q: string; category: string; a: string; seconds: number; feedback: string; tip: string; score: number };

// A session, one question at a time.
//
// `?q=` is the question you are on. Everything ahead of it stays hidden —
// reading question six while answering question two is the thing that makes
// practice feel easy and the real interview feel hard.

export default async function InterviewDetail({
  params, searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ q?: string }>;
}) {
  const { id } = await params;
  const sp = await searchParams;
  const iv = await db.interview.findUnique({ where: { id } });
  if (!iv) notFound();

  let questions: QItem[] = [];
  try {
    const raw = JSON.parse(iv.questions) as Partial<QItem>[];
    questions = raw.map((x) => ({
      q: String(x.q ?? ""), category: String(x.category ?? "behavioural"),
      a: String(x.a ?? ""), seconds: Number(x.seconds ?? 0),
      feedback: String(x.feedback ?? ""), tip: String(x.tip ?? ""), score: Number(x.score ?? 0),
    })).filter((x) => x.q);
  } catch { /* a corrupt session renders as empty rather than a crash */ }

  const { answered, total, avg } = readiness(questions);

  // Where to start: the question asked for, else the first unanswered one.
  const asked = Number(sp.q);
  const firstOpen = questions.findIndex((x) => !x.a.trim());
  const index = Number.isFinite(asked) && asked >= 0 && asked < total
    ? asked
    : firstOpen >= 0 ? firstOpen : Math.max(0, total - 1);

  const done = answered === total && total > 0;
  const showingSummary = sp.q === "done" && done;
  const current = questions[index];

  // What to practise next, worst answer first — the point of a summary is to
  // say where to go back to, not to congratulate you.
  const weakest = [...questions]
    .map((x, i) => ({ ...x, i }))
    .filter((x) => x.a.trim())
    .sort((a, b) => a.score - b.score)
    .slice(0, 3);
  const totalSpoken = questions.reduce((n, x) => n + (x.seconds || 0), 0);
  const totalFillers = questions.reduce((n, x) => n + analyseDelivery(x.a, x.seconds, x.category).fillerCount, 0);


  return (
    <>
      <header className="topbar">
        <div>
          <div className="crumb"><a href="/interview">Mock interview</a></div>
          <h1>{iv.role || "Practice session"}</h1>
        </div>
        <div className="topbar-actions">
          <span className="stat-inline"><b>{answered}</b> of {total} answered</span>
          {avg > 0 && <ScoreRing score={avg} size={40} />}
        </div>
      </header>

      <div className="content">
        {total === 0 ? (
          <div className="blank">
            <b>No questions were generated</b>
            <span>The model returned nothing usable. Check your API key and credit, then start a new session.</span>
            <form action={deleteInterview}>
              <input type="hidden" name="id" value={iv.id} />
              <SubmitButton className="btn" pendingLabel="Removing…">Delete this session</SubmitButton>
            </form>
          </div>
        ) : (
          <>
            {/* Progress, one dot per question. Answered ones are navigable;
                unanswered ones ahead are not, by design. */}
            {!showingSummary && <nav className="qnav" aria-label="Questions">
              {questions.map((x, i) => {
                const reachable = Boolean(x.a.trim()) || i === index || i === firstOpen;
                const cls = `qnav-step${i === index ? " on" : ""}${x.a.trim() ? " done" : ""}`;
                return reachable ? (
                  <a key={i} href={`/interview/${iv.id}?q=${i}`} className={cls} title={category(x.category).l}>
                    {x.a.trim() ? <Icon.check size={13} /> : i + 1}
                  </a>
                ) : (
                  <span key={i} className={`${cls} locked`} aria-disabled="true"
                    title="Hidden until you reach it — reading ahead is what makes practice easier than the real thing">
                    <Icon.lock size={12} />
                  </span>
                );
              })}
            </nav>}

            {showingSummary ? (
              <section className="summary">
                <div className="summary-head">
                  <ScoreRing score={avg} size={92} />
                  <div>
                    <h2>{avg >= 75 ? "That would hold up" : avg >= 55 ? "Workable, with gaps" : "Worth another run"}</h2>
                    <p>
                      {total} questions, {fmtSecs(totalSpoken)} of talking, {totalFillers} filler
                      word{totalFillers === 1 ? "" : "s"} across the session.
                    </p>
                  </div>
                </div>

                <h3 className="summary-sub">Go back to these first</h3>
                <ul className="summary-list">
                  {weakest.map((x) => (
                    <li key={x.i}>
                      <a href={`/interview/${iv.id}?q=${x.i}`} className="summary-q">
                        <span className={`pill ${category(x.category).tone}`}>{category(x.category).l}</span>
                        <span className="summary-text">{x.q}</span>
                        <b className={x.score >= 75 ? "good" : x.score >= 55 ? "mid" : "low"}>{x.score}</b>
                      </a>
                    </li>
                  ))}
                </ul>

                <div className="summary-acts">
                  <a href={`/interview/${iv.id}?q=0`} className="btn">Run it again from the top</a>
                  <a href="/interview" className="btn btn-ghost">Back to sessions</a>
                </div>
              </section>
            ) : current && (
              <Runner
                key={`${iv.id}:${index}:${current.a.length}`}
                interviewId={iv.id}
                questions={questions}
                index={index}
                action={answerInterview}
              />
            )}

            {/* Feedback on what was said, once it has been asked for. */}
            {!showingSummary && current?.a && current.feedback && (() => {
              const d = analyseDelivery(current.a, current.seconds, current.category);
              return (
                <section className="verdict">
                  <div className="verdict-score">
                    <ScoreRing score={current.score} size={64} />
                    <span>on substance</span>
                  </div>
                  <div className="verdict-body">
                    <p className="verdict-main">{current.feedback}</p>
                    {current.tip && (
                      <p className="verdict-tip"><b>Instead:</b> {current.tip}</p>
                    )}
                    <div className="verdict-facts">
                      <span><b>{d.words}</b> words</span>
                      {current.seconds > 0 && <span><b>{fmtSecs(current.seconds)}</b></span>}
                      {d.pace > 0 && <span><b>{d.pace}</b> wpm</span>}
                      <span><b>{d.fillerCount}</b> fillers</span>
                    </div>
                  </div>
                </section>
              );
            })()}

            {!showingSummary && <div className="qmove">
              {index > 0 && <a href={`/interview/${iv.id}?q=${index - 1}`} className="btn btn-sm btn-ghost">Previous</a>}
              {index < total - 1 && (
                <a href={`/interview/${iv.id}?q=${index + 1}`} className="btn btn-sm">
                  Next question<Icon.arrow size={15} />
                </a>
              )}
              {done && index === total - 1 && <a href={`/interview/${iv.id}?q=done`} className="btn btn-sm">See how it went<Icon.arrow size={15} /></a>}
            </div>}

            <details className="loop-edit danger qdelete">
              <summary>Delete this session</summary>
              <form action={deleteInterview} className="card card-pad loop-delete">
                <input type="hidden" name="id" value={iv.id} />
                <p>Removes the questions and every answer. Cannot be undone.</p>
                <SubmitButton className="btn btn-sm btn-danger" pendingLabel="Deleting…">Delete permanently</SubmitButton>
              </form>
            </details>
          </>
        )}
      </div>
    </>
  );
}
