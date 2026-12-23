import { db } from "@/lib/db";
import { setMatchStatus, generateCover, createTailoring } from "@/app/actions";
import { Icon, Empty, ScoreRing, StatusPill } from "@/app/_ui";
import { SubmitButton } from "@/app/_submit";
import { PdfLink } from "@/app/_pdf";
import type { Prisma } from "@prisma/client";

export const dynamic = "force-dynamic";

const STATUSES = [
  { v: "new", l: "New" },
  { v: "shortlisted", l: "Shortlisted" },
  { v: "applied", l: "Applied" },
  { v: "rejected", l: "Not for me" },
];
const FITS = [
  { v: 90, l: "Excellent fit", hint: "90+" },
  { v: 80, l: "Strong fit", hint: "80+" },
  { v: 70, l: "Decent fit", hint: "70+" },
];

type Search = { status?: string; loop?: string; source?: string; score?: string };

export default async function MatchesPage({ searchParams }: { searchParams: Promise<Search> }) {
  const sp = await searchParams;
  const statusF = sp.status && STATUSES.some((s) => s.v === sp.status) ? sp.status : "";
  const loopF = sp.loop ?? "";
  const sourceF = sp.source ?? "";
  const scoreF = sp.score && FITS.some((f) => f.v === Number(sp.score)) ? Number(sp.score) : 0;

  const where: Prisma.MatchWhereInput = {};
  if (statusF) where.status = statusF;
  if (loopF) where.loopId = loopF;
  if (sourceF) where.source = sourceF;
  if (scoreF) where.score = { gte: scoreF };

  const [matches, cvs, loops, sourceGroups, statusGroups, total] = await Promise.all([
    db.match.findMany({
      where,
      orderBy: [{ score: "desc" }, { createdAt: "desc" }],
      take: 100,
      include: { loop: { select: { title: true } }, application: { include: { cv: { select: { label: true } } } } },
    }),
    db.cv.findMany({ orderBy: { createdAt: "asc" }, select: { id: true, label: true } }),
    db.loop.findMany({ orderBy: { createdAt: "desc" }, select: { id: true, title: true } }),
    db.match.groupBy({ by: ["source"], _count: true }),
    db.match.groupBy({ by: ["status"], _count: true }),
    db.match.count(),
  ]);
  const sources = sourceGroups.filter((g) => g.source).sort((a, b) => b._count - a._count);
  const statusCount = Object.fromEntries(statusGroups.map((g) => [g.status, g._count]));

  const href = (next: Partial<Search>) => {
    const q = new URLSearchParams();
    const s = { status: statusF, loop: loopF, source: sourceF, score: scoreF ? String(scoreF) : "", ...next };
    for (const [k, v] of Object.entries(s)) if (v) q.set(k, String(v));
    const str = q.toString();
    return str ? `/matches?${str}` : "/matches";
  };
  const activeFilters = [statusF, loopF, sourceF, scoreF ? String(scoreF) : ""].filter(Boolean).length;
  const loopName = (id: string) => loops.find((l) => l.id === id)?.title ?? id;

  /** One row of the filter bar: a label and a set of mutually exclusive options. */
  const Row = ({ label, children }: { label: string; children: React.ReactNode }) => (
    <div className="filter-row">
      <span className="filter-label">{label}</span>
      <div className="filter-opts">{children}</div>
    </div>
  );
  const Opt = ({ to, on, children, count }: { to: string; on: boolean; children: React.ReactNode; count?: number }) => (
    <a href={to} className={`filter-opt${on ? " on" : ""}`}>
      {children}
      {count !== undefined && <span className="filter-count">{count}</span>}
    </a>
  );

  return (
    <>
      <header className="topbar">
        <div>
          <div className="crumb">Workspace</div>
          <h1>Matches</h1>
        </div>
        <span className="pill pill-source">
          {activeFilters ? `${matches.length} of ${total}` : `${total} jobs`}
        </span>
      </header>

      <div className="content">
        <p className="page-sub">
          Every job your loops found, best fit first. The score is how well it matches the CV you have on
          file — it orders the list, it never hides anything. Shortlist what looks good, then tailor a résumé
          for it.
        </p>

        <div className="filter-bar">
          <Row label="Show">
            <Opt to={href({ status: "" })} on={!statusF} count={total}>All</Opt>
            {STATUSES.map((s) => (
              <Opt key={s.v} to={href({ status: s.v })} on={statusF === s.v} count={statusCount[s.v] ?? 0}>{s.l}</Opt>
            ))}
          </Row>

          <Row label="Fit">
            <Opt to={href({ score: "" })} on={!scoreF}>Any</Opt>
            {FITS.map((f) => (
              <Opt key={f.v} to={href({ score: String(f.v) })} on={scoreF === f.v}>
                {f.l} <span className="filter-sub">{f.hint}</span>
              </Opt>
            ))}
          </Row>

          {sources.length > 1 && (
            <Row label="Found on">
              <Opt to={href({ source: "" })} on={!sourceF}>Anywhere</Opt>
              {sources.map((s) => (
                <Opt key={s.source} to={href({ source: s.source })} on={sourceF === s.source} count={s._count}>{s.source}</Opt>
              ))}
            </Row>
          )}

          {loops.length > 1 && (
            <Row label="From loop">
              <Opt to={href({ loop: "" })} on={!loopF}>All</Opt>
              {loops.map((l) => (
                <Opt key={l.id} to={href({ loop: l.id })} on={loopF === l.id}>{l.title}</Opt>
              ))}
            </Row>
          )}

          {activeFilters > 0 && (
            <div className="filter-active">
              <span className="hint">
                Showing <b>{matches.length}</b> of {total}
                {statusF && <> · {STATUSES.find((s) => s.v === statusF)?.l}</>}
                {scoreF > 0 && <> · {FITS.find((f) => f.v === scoreF)?.l}</>}
                {sourceF && <> · from {sourceF}</>}
                {loopF && <> · {loopName(loopF)}</>}
              </span>
              <a href="/matches" className="filter-clear">Clear filters</a>
            </div>
          )}
        </div>

        <div className="match-list">
          {matches.map((m) => (
            <article key={m.id} className="card card-pad hoverable match-card">
              <div className="match-head">
                <ScoreRing score={m.score} />
                <div className="match-id">
                  <a href={m.jobUrl} target="_blank" rel="noreferrer" className="match-title">{m.title}</a>
                  <div className="match-meta">
                    <b>{m.company || "Company not stated"}</b>
                    <span>{m.location || "Remote"}</span>
                    <span className="match-src">{m.source}</span>
                    <span className="match-src">{m.loop.title}</span>
                  </div>
                </div>
                <form action={setMatchStatus} className="match-status">
                  <input type="hidden" name="id" value={m.id} />
                  <StatusPill value={m.status} />
                  <select name="status" defaultValue={m.status} className="select select-sm" aria-label="Change status">
                    {STATUSES.map((o) => <option key={o.v} value={o.v}>{o.l}</option>)}
                  </select>
                  <SubmitButton className="btn btn-sm btn-ghost" pendingLabel="…">Update</SubmitButton>
                </form>
              </div>

              {m.reason && <p className="match-reason">{m.reason}</p>}

              {m.application?.coverText && (
                <details className="cover">
                  <summary><Icon.doc size={14} />Cover letter ready</summary>
                  <pre>{m.application.coverText}</pre>
                  <div style={{ marginTop: 8 }}>
                    <PdfLink href={`/api/pdf?src=application&id=${m.application.id}`} label="Download cover PDF" />
                  </div>
                </details>
              )}

              <div className="match-actions">
                <form action={createTailoring} className="inline-form">
                  <input type="hidden" name="matchId" value={m.id} />
                  <SubmitButton className="btn btn-sm" pendingLabel="Tailoring…">
                    <Icon.wand size={14} />Tailor résumé &amp; cover
                  </SubmitButton>
                </form>

                <form action={generateCover} className="inline-form">
                  <input type="hidden" name="id" value={m.id} />
                  {cvs.length > 0 && (
                    <select name="cvId" defaultValue={m.application?.cvId ?? ""} className="select select-sm" title="Which résumé to write from">
                      <option value="">Default résumé</option>
                      {cvs.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
                    </select>
                  )}
                  <SubmitButton className="btn btn-sm btn-ghost" pendingLabel="Writing…">
                    <Icon.pen size={14} />{m.application?.coverText ? "Rewrite cover" : "Cover letter only"}
                  </SubmitButton>
                </form>

              </div>
            </article>
          ))}
        </div>

        {matches.length === 0 && (
          activeFilters
            ? <Empty title="Nothing matches these filters">
                <a href="/matches" style={{ color: "var(--brand-ink)", fontWeight: 600 }}>Clear them</a> to see all {total} jobs.
              </Empty>
            : <Empty title="No jobs yet">
                Create a loop on <a href="/loops" style={{ color: "var(--brand-ink)", fontWeight: 600 }}>Loops</a> and run it — the jobs it finds land here.
              </Empty>
        )}
      </div>
    </>
  );
}
