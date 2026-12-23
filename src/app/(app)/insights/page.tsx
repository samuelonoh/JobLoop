import { db } from "@/lib/db";
import { Icon } from "@/app/_ui";
import { TrendBars } from "@/app/_charts";
import { isResponse, stage } from "@/lib/pipeline";
import { compare, leaks, rankByReplies, weekly, MIN_SAMPLE } from "@/lib/insights";

export const dynamic = "force-dynamic";

// Insights answers one question the rest of the app cannot: is it going
// better than it was?
//
// The page used to be six charts and four counter tiles. The coach now says
// what is wrong and what to do, and the overview says where things stand
// today — so a chart that leaves you to infer a conclusion is the worst of
// the three. What survives is change over time, and comparisons that refuse
// to rank on a sample too small to mean anything.

const arrow = (n: number) => (n > 0 ? "↑" : n < 0 ? "↓" : "→");
const dir = (n: number, goodIsUp = true) =>
  n === 0 ? "flat" : (n > 0) === goodIsUp ? "up" : "down";

export default async function InsightsPage() {
  const [matches, apps] = await Promise.all([
    db.match.findMany({
      select: { score: true, status: true, source: true, createdAt: true, loopId: true,
                loop: { select: { title: true } }, application: { select: { result: true } } },
    }),
    db.application.findMany({ select: { result: true, appliedAt: true, cvId: true, matchId: true, cv: { select: { label: true } } } }),
  ]);

  const total = matches.length;
  const applied = apps.length;
  const replies = apps.filter((a) => isResponse(a.result)).length;

  const cmp = compare(apps, matches, 30);
  const trend = weekly(matches, apps, 8);

  // The funnel, as stages actually reached.
  const reachedShortlist = matches.filter(
    (m) => m.status === "shortlisted" || m.status === "applied" || m.application,
  ).length;
  const interviews = apps.filter((a) => ["screening", "interview", "offer"].includes(a.result)).length;
  const offers = apps.filter((a) => a.result === "offer").length;
  const funnel = leaks([
    { label: "Found", value: total },
    { label: "Shortlisted", value: reachedShortlist },
    { label: "Applied", value: applied },
    { label: "Interviewing", value: interviews },
    { label: "Offers", value: offers },
  ]);

  // Which CV gets replies.
  const byCv = new Map<string, { label: string; applied: number; replies: number }>();
  for (const a of apps) {
    const key = a.cvId ?? "primary";
    const e = byCv.get(key) ?? { label: a.cv?.label ?? "Primary CV", applied: 0, replies: 0 };
    e.applied++;
    if (isResponse(a.result)) e.replies++;
    byCv.set(key, e);
  }
  const cvRank = rankByReplies([...byCv.values()]);

  // Which loop produces work that converts.
  const byLoop = new Map<string, { label: string; applied: number; replies: number; found: number; fit: number }>();
  for (const m of matches) {
    const e = byLoop.get(m.loopId) ?? { label: m.loop.title, applied: 0, replies: 0, found: 0, fit: 0 };
    e.found++; e.fit += m.score;
    if (m.application) { e.applied++; if (isResponse(m.application.result)) e.replies++; }
    byLoop.set(m.loopId, e);
  }
  const loopRows = [...byLoop.values()];
  const loopRank = rankByReplies(loopRows);

  // Where jobs come from, and whether those jobs are any good.
  const bySource = new Map<string, { n: number; fit: number }>();
  for (const m of matches) {
    const k = m.source || "unknown";
    const e = bySource.get(k) ?? { n: 0, fit: 0 };
    e.n++; e.fit += m.score;
    bySource.set(k, e);
  }
  const sources = [...bySource.entries()]
    .map(([label, e]) => ({ label, n: e.n, fit: Math.round(e.fit / e.n) }))
    .sort((a, b) => b.n - a.n);
  const maxSource = Math.max(1, ...sources.map((s) => s.n));

  return (
    <>
      <header className="topbar">
        <div><div className="crumb">Workspace</div><h1>Insights</h1></div>
        <span className="stat-inline">Last 30 days vs the 30 before</span>
      </header>

      <div className="content">
        {total === 0 ? (
          <section className="next">
            <div className="next-text">
              <div className="next-eyebrow">Nothing measured yet</div>
              <h2>This page answers one question</h2>
              <p>
                Is your search going better than it was? That needs two months to compare, so it
                fills in as you use JobLoop. Where things stand <em>today</em> is on the Overview,
                and what to fix is on the Career coach.
              </p>
            </div>
            <a href="/loops" className="btn btn-lg next-cta">Run a loop<Icon.arrow size={18} /></a>
          </section>
        ) : (
          <>
            {/* The verdict, in a sentence, before any chart. */}
            <section className="next">
              <div className="next-text">
                <div className="next-eyebrow">Last 30 days</div>
                <h2>{cmp.verdict}</h2>
              </div>
            </section>

            <div className="deltas">
              {[
                { l: "Jobs found", now: cmp.current.found, was: cmp.previous.found, suffix: "", good: true },
                { l: "Applications sent", now: cmp.current.applied, was: cmp.previous.applied, suffix: "", good: true },
                { l: "Replies", now: cmp.current.replies, was: cmp.previous.replies, suffix: "", good: true },
                { l: "Reply rate", now: cmp.current.rate, was: cmp.previous.rate, suffix: "%", good: true },
              ].map((d) => {
                const delta = d.now - d.was;
                return (
                  <div key={d.l} className="delta">
                    <span className="delta-l">{d.l}</span>
                    <span className="delta-v">{d.now}{d.suffix}</span>
                    <span className={`delta-d is-${dir(delta, d.good)}`}>
                      {arrow(delta)} {delta === 0 ? "no change" : `${Math.abs(delta)}${d.suffix} from ${d.was}${d.suffix}`}
                    </span>
                  </div>
                );
              })}
            </div>

            {/* What happened, week by week. */}
            <section className="sect">
              <div className="sect-head">
                <h2>Eight weeks</h2>
                <span className="hint">The gap between found and applied is your backlog</span>
              </div>
              <div className="card card-pad">
                <TrendBars weeks={trend} />
              </div>
            </section>

            {/* Where the funnel leaks, said out loud. */}
            <section className="sect">
              <div className="sect-head">
                <h2>Where people drop out</h2>
              </div>
              <div className="card card-pad">
                <div className="funnel-rows">
                  {funnel.stages.map((s, i) => {
                    const prev = i > 0 ? funnel.stages[i - 1].value : s.value;
                    const kept = prev ? Math.round((s.value / prev) * 100) : 0;
                    // A zero must draw nothing. A minimum bar width makes
                    // "none" look like "a few", which is the one thing a
                    // funnel must never do.
                    const width = s.value > 0 && total ? Math.max(2, Math.round((s.value / total) * 100)) : 0;
                    const worst = funnel.worst?.to === s.label;
                    return (
                      <div key={s.label} className={`funnel-row${worst ? " is-worst" : ""}`}>
                        <span className="funnel-label">{s.label}</span>
                        <span className="funnel-track">
                          {s.value > 0 && <span className="funnel-fill" style={{ width: `${width}%` }} />}
                        </span>
                        <span className="funnel-n">{s.value}</span>
                        <span className="funnel-kept">{i > 0 ? `${kept}% of ${funnel.stages[i - 1].label.toLowerCase()}` : ""}</span>
                      </div>
                    );
                  })}
                </div>
                <p className="conclusion">
                  {funnel.worst
                    ? <><b>Biggest drop:</b> {funnel.worst.note}</>
                    : "Nothing is being lost between stages yet."}
                </p>
              </div>
            </section>

            {/* Comparisons, which refuse to lie on small numbers. */}
            <div className="grid-2">
              <section className="sect">
                <div className="sect-head"><h2>Which CV works</h2></div>
                <div className="card card-pad">
                  <RateTable rank={cvRank} />
                  <p className="conclusion">
                    {cvRank.blocked ?? (
                      <>
                        <b>{cvRank.spread!.best.label}</b> replies at {cvRank.spread!.best.rate}% against{" "}
                        {cvRank.spread!.worst.rate}% for {cvRank.spread!.worst.label} — {cvRank.spread!.gap} points apart.
                      </>
                    )}
                  </p>
                </div>
              </section>

              <section className="sect">
                <div className="sect-head"><h2>Which loop works</h2></div>
                <div className="card card-pad">
                  <RateTable rank={loopRank} />
                  <p className="conclusion">
                    {loopRank.blocked ?? (
                      <>
                        <b>{loopRank.spread!.best.label}</b> converts best at {loopRank.spread!.best.rate}%.
                        {loopRank.spread!.gap >= 20 && ` ${loopRank.spread!.worst.label} is ${loopRank.spread!.gap} points behind — worth retuning.`}
                      </>
                    )}
                  </p>
                </div>
              </section>
            </div>

            {/* Where the jobs came from at all. */}
            <section className="sect">
              <div className="sect-head">
                <h2>Where jobs come from</h2>
                <span className="hint">Volume is cheap; average fit is what matters</span>
              </div>
              <div className="card card-pad">
                <div className="srcs">
                  {sources.map((s) => (
                    <div key={s.label} className="src-row">
                      <span className="src-name">{s.label}</span>
                      <span className="src-track">
                        {s.n > 0 && <span className="src-fill" style={{ width: `${(s.n / maxSource) * 100}%` }} />}
                      </span>
                      <span className="src-n">{s.n}</span>
                      <span className={`src-fit${s.fit >= 75 ? " good" : s.fit < 55 ? " poor" : ""}`}>fit {s.fit}</span>
                    </div>
                  ))}
                </div>
                <p className="conclusion">
                  {(() => {
                    const best = [...sources].filter((s) => s.n >= 3).sort((a, b) => b.fit - a.fit)[0];
                    const worst = [...sources].filter((s) => s.n >= 3).sort((a, b) => a.fit - b.fit)[0];
                    if (!best || best === worst) return "Not enough from any one source yet to tell them apart.";
                    return <><b>{best.label}</b> sends the best-matched jobs (fit {best.fit}); <b>{worst.label}</b> the weakest (fit {worst.fit}).</>;
                  })()}
                </p>
              </div>
            </section>

            <p className="caught-up">
              Totals so far: {total} jobs found, {applied} applications, {replies} replies.{" "}
              <a href="/coach">What to do about it</a>.
            </p>
          </>
        )}
      </div>
    </>
  );
}

/** Rows with a reply rate, where anything under-sampled says so instead of
 *  showing a number nobody should act on. */
function RateTable({
  rank,
}: {
  rank: { rows: { label: string; applied: number; replies: number; rate: number; enough: boolean }[] };
}) {
  if (rank.rows.length === 0) return <p className="hint">Nothing sent yet.</p>;
  return (
    <div className="rates">
      {rank.rows.map((r) => (
        <div key={r.label} className={`rate-row${r.enough ? "" : " thin"}`}>
          <span className="rate-name">{r.label}</span>
          <span className="rate-sent">{r.applied} sent</span>
          {r.enough ? (
            <span className="rate-pct">{r.rate}%</span>
          ) : (
            <span className="rate-thin">{MIN_SAMPLE - r.applied} more needed</span>
          )}
        </div>
      ))}
    </div>
  );
}
