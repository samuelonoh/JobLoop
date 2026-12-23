import { db } from "@/lib/db";
import { createTailoring, saveTailoredCv, deleteTailoring, regenerateTailoring, checkResumeAgainstJob, tailorExisting, cleanSkillsList, regenerateCover } from "@/app/actions";
import { Icon, Empty, ScoreRing } from "@/app/_ui";
import { Flash } from "@/app/_toast";
import { SubmitButton } from "@/app/_submit";
import { PdfLink } from "@/app/_pdf";
import { atsReport, addedSkills, type AtsStatus } from "@/lib/ats";
import { inlineRuns } from "@/lib/resume-struct";

const STATUS_STYLE: Record<AtsStatus, { icon: string; color: string }> = {
  pass: { icon: "✓", color: "var(--green)" },
  warn: { icon: "!", color: "var(--amber)" },
  fail: { icon: "✕", color: "var(--rose)" },
  skip: { icon: "–", color: "var(--faint)" },
};

// The résumé stores keywords as **marked** text; show it as bold, not asterisks.
function Marked({ text }: { text: string }) {
  return (
    <>
      {text.split("\n").map((line, i) => (
        <span key={i}>
          {inlineRuns(line).map((r, j) => (r.bold ? <b key={j}>{r.text}</b> : <span key={j}>{r.text}</span>))}
          {"\n"}
        </span>
      ))}
    </>
  );
}

// Where the match rate came from — the same weights the scorer used.
function Breakdown({ parts }: { parts: { label: string; weight: number; got: number }[] }) {
  if (!parts.length) return null;
  const total = parts.reduce((t, p) => t + p.weight, 0) || 1;
  return (
    <div className="ats-bars">
      {parts.map((p) => (
        <div key={p.label} className="ats-bar">
          <span className="ats-bar-label">{p.label}</span>
          <span className="ats-bar-track">
            <span className="ats-bar-fill" style={{ width: `${Math.round(p.got * 100)}%` }} />
          </span>
          <span className="ats-bar-num">{Math.round(p.got * 100)}%</span>
          <span className="ats-bar-w">{Math.round((p.weight / total) * 100)}% of score</span>
        </div>
      ))}
    </div>
  );
}

// The skills table a recruiter actually reads: term, how often the posting
// says it, and whether your résumé has it.
function SkillTable({ rows }: { rows: { term: string; jd: number; resume: number }[] }) {
  if (!rows.length) return null;
  return (
    <table className="ats-table">
      <thead>
        <tr><th>Skill</th><th>Job description</th><th>Your résumé</th></tr>
      </thead>
      <tbody>
        {rows.map((r) => (
          <tr key={r.term} className={r.resume ? "" : "miss"}>
            <td>{r.term}</td>
            <td>{r.jd}</td>
            <td>{r.resume ? "\u2713" : "\u2715"}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export const dynamic = "force-dynamic";

export default async function TailorPage(
  { searchParams }: { searchParams: Promise<{ saved?: string; id?: string; all?: string; msg?: string }> },
) {
  const sp = await searchParams;
  const saved = sp.saved;
  const rejected = sp.saved === "tailor-rejected";
  const errorMsg = rejected || sp.saved === "ai-failed" ? sp.msg : undefined;
  const showAll = sp.all === "1";
  const [all, matches, profile, cvs] = await Promise.all([
    db.tailoring.findMany({ orderBy: { createdAt: "desc" } }),
    db.match.findMany({ orderBy: [{ score: "desc" }], take: 50, select: { id: true, title: true, company: true } }),
    db.profile.findFirst(),
    db.cv.findMany({ orderBy: [{ isActive: "desc" }, { createdAt: "desc" }], select: { id: true, label: true, isActive: true, text: true } }),
  ]);
  // This page is about the job you are working on right now: show that one
  // tailoring, not a running history of every job you have ever tailored.
  const selected = sp.id ? all.find((t) => t.id === sp.id) : all[0];
  const rows = showAll ? all : selected ? [selected] : [];
  const older = all.length - rows.length;

  const hasCv = cvs.length > 0 || Boolean(profile?.cvText?.trim());
  const docxTemplate = /\.docx$/i.test(profile?.templateName ?? "");
  const cvLabel = (id: string | null) => cvs.find((c) => c.id === id)?.label ?? "default résumé";

  return (
    <>
      <header className="topbar">
        <div><div className="crumb">Workspace</div><h1>Tailor</h1></div>
        <span className={`pill ${hasCv ? "pill-applied" : "pill-pending"}`}><span className="dot" />{hasCv ? "CV set" : "no CV yet"}</span>
      </header>

      <div className="content">
        <Flash code={saved} />
        {errorMsg && (
          <div className="card card-pad" style={{ borderColor: rejected ? "var(--amber)" : "var(--rose)", marginBottom: 14 }}>
            <div style={{ fontWeight: 700, color: rejected ? "var(--amber)" : "var(--rose)", fontSize: 13 }}>
              {rejected ? "Rewrite refused — your résumé was protected" : "The AI call failed"}
            </div>
            <code style={{ display: "block", marginTop: 6, fontSize: 12, color: "var(--ink-2)", whiteSpace: "pre-wrap" }}>{errorMsg}</code>
            <div className="hint" style={{ marginTop: 6 }}>
              {rejected
                ? "Your stored résumé was not overwritten. Press Regenerate to try again — the model is told exactly what it got wrong."
                : "Nothing was changed. Usually an API key or quota problem."}
            </div>
          </div>
        )}
        <p className="page-sub">
          Get a résumé <b>and</b> cover letter tailored to one specific job — pick a match, or paste any job
          description. The résumé you pick is the template for this job: <b>same sections, same order, same formatting</b> —
          only the emphasis and wording change, and nothing you don&apos;t actually have is added. Every result is
          scored against a real ATS check, with reasons and a one-click regenerate.
          {hasCv ? "" : " Set your CV on Profile & CV first."}
        </p>

        {/* Create */}
        <form action={createTailoring} className="card card-pad" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1.3fr 1fr 1fr", gap: 12 }}>
            <div className="field"><label>Résumé to tailor</label>
              <select name="cvId" className="select" defaultValue={cvs.find((c) => c.isActive)?.id ?? ""}>
                {cvs.length === 0 && <option value="">My CV (from Profile)</option>}
                {cvs.map((c) => <option key={c.id} value={c.id}>{c.label}{c.isActive ? " (default)" : ""}</option>)}
              </select>
            </div>
            <div className="field"><label>From a match <span className="hint">optional — prefills its JD</span></label>
              <select name="matchId" className="select" defaultValue="">
                <option value="">— or paste a JD below —</option>
                {matches.map((m) => <option key={m.id} value={m.id}>{m.title} @ {m.company}</option>)}
              </select>
            </div>
            <div className="field"><label>Job title</label><input name="jobTitle" className="input" placeholder="Backend Engineer" /></div>
            <div className="field"><label>Company</label><input name="company" className="input" placeholder="Optional" /></div>
          </div>
          <div className="field"><label>Job description <span className="hint">paste it (ignored if a match is selected and this is empty)</span></label>
            <textarea name="jobDescription" rows={7} className="textarea" placeholder="Paste the full job description here…" />
          </div>
          <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
            <SubmitButton className="btn btn-ghost" pendingLabel="Checking…" formAction={checkResumeAgainstJob}>
              <Icon.matches size={15} />Check my résumé first — free
            </SubmitButton>
            <SubmitButton className="btn" pendingLabel="Tailoring…"><Icon.wand size={16} />Tailor résumé &amp; cover</SubmitButton>
            <span className="hint">
              Check costs nothing. Tailoring uses AI — only needed if the check falls short.
              {profile?.templateName ? <> Output follows your template <b>{profile.templateName}</b>.</> : null}
            </span>
          </div>
        </form>

        {/* Results — the job you are working on now */}
        {showAll && all.length > 0 && (
          <div className="hint" style={{ marginTop: 18 }}>
            Showing all {all.length} tailorings. <a href="/tailor" style={{ color: "var(--brand-ink)", fontWeight: 600 }}>Back to the current job</a>
          </div>
        )}
        <div style={{ display: "flex", flexDirection: "column", gap: 14, marginTop: 20 }}>
          {rows.map((t) => {
            // Facts and skills come from the résumé that was tailored; only the
            // arrangement comes from an uploaded template.
            const factsText = cvs.find((c) => c.id === t.cvId)?.text || profile?.cvText || "";
            const layoutText = profile?.templateText?.trim() || factsText;
            const ats = atsReport(t.resume, t.jobDescription, factsText, t.company, layoutText, t.jobTitle);
            const added = t.tailored ? addedSkills(factsText, t.resume) : [];
            const atsColor = ats.passes ? "var(--green)" : ats.score >= 60 ? "var(--amber)" : "var(--rose)";
            return (
            <div key={t.id} className="card card-pad hoverable">
              <div className="row-between" style={{ flexWrap: "wrap", gap: 10 }}>
                <div>
                  <div className="loop-title" style={{ fontSize: 15 }}>{t.jobTitle || "Tailored application"}{t.company ? ` · ${t.company}` : ""}</div>
                  <div className="hint" style={{ marginTop: 3 }}>
                    {t.createdAt.toLocaleString()} · {t.tailored ? <>tailored from <b>{cvLabel(t.cvId)}</b></> : <>your <b>{cvLabel(t.cvId)}</b>, unchanged</>}
                  </div>
                </div>
                <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                  <PdfLink href={`/api/pdf?src=tailoring&id=${t.id}&doc=resume`} label="Résumé PDF" />
                  {docxTemplate ? <PdfLink href={`/api/docx?src=tailoring&id=${t.id}`} label="Résumé DOCX (your template)" /> : null}
                  {t.cover ? <PdfLink href={`/api/pdf?src=tailoring&id=${t.id}&doc=cover`} label="Cover PDF" /> : null}
                  <form action={saveTailoredCv}><input type="hidden" name="id" value={t.id} />
                    <SubmitButton className="btn btn-sm btn-ghost" pendingLabel="Saving…"><Icon.doc size={13} />Save as variant</SubmitButton>
                  </form>
                  <form action={deleteTailoring}><input type="hidden" name="id" value={t.id} />
                    <button type="submit" className="btn btn-sm btn-ghost" style={{ color: "var(--rose)" }}>Delete</button>
                  </form>
                </div>
              </div>

              {/* ATS report */}
              {t.jobDescription && (
                <div className="card card-pad" style={{ marginTop: 12, background: "var(--surface-2)" }}>
                  <div style={{ display: "flex", gap: 16, alignItems: "flex-start", flexWrap: "wrap" }}>
                    <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 3 }}>
                      <div className="ring" style={{ ["--p" as string]: ats.score, ["--c" as string]: atsColor, ["--sz" as string]: "56px" }}><b>{ats.score}</b></div>
                      <div className="kl" style={{ fontSize: 10 }}>ATS score</div>
                    </div>
                    <div style={{ flex: 1, minWidth: 260 }}>
                      <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                        <span className={`pill ${ats.passes ? "pill-applied" : ats.score >= 60 ? "pill-pending" : "pill-rejected"}`}>
                          <span className="dot" />{ats.passes ? "Passes ATS" : "Needs work"}
                        </span>
                        {!t.tailored && <span className="pill pill-source">original — not tailored</span>}
                        {t.tailored && t.attempt > 1 && <span className="pill pill-source">attempt {t.attempt}</span>}
                      </div>
                      <div style={{ fontSize: 13.5, fontWeight: 600, color: "var(--ink-2)", marginTop: 8 }}>{ats.verdict}</div>

                      <Breakdown parts={ats.breakdown} />

                      <div style={{ display: "flex", flexDirection: "column", gap: 16, marginTop: 14 }}>
                        {ats.sections.map((sec) => (
                          <div key={sec.id}>
                            <div className="ats-sec">
                              <span>{sec.label}</span>
                              <span className="ats-sec-blurb">{sec.blurb}</span>
                              <span className="ats-sec-rule" />
                              <span className="ats-sec-score">
                                {sec.score.totalCount - sec.score.issueCount}/{sec.score.totalCount} · {Math.round(sec.score.score)}%
                              </span>
                            </div>
                            <div style={{ display: "flex", flexDirection: "column", gap: 7 }}>
                              {sec.checks.map((c) => (
                                <div key={c.id} style={{ display: "flex", gap: 9, alignItems: "flex-start", fontSize: 13 }}>
                                  <span style={{ color: STATUS_STYLE[c.status].color, fontWeight: 800, width: 12, flex: "0 0 12px", lineHeight: "1.5" }}>{STATUS_STYLE[c.status].icon}</span>
                                  <span style={{ color: "var(--ink-2)" }}><b style={{ color: "var(--ink)" }}>{c.label}:</b> {c.detail}</span>
                                </div>
                              ))}
                            </div>
                            {sec.id === "hardSkills" && <SkillTable rows={ats.skills.filter((r) => r.kind === "hard")} />}
                            {sec.id === "softSkills" && <SkillTable rows={ats.skills.filter((r) => r.kind !== "hard")} />}
                          </div>
                        ))}
                      </div>

                      <div style={{ marginTop: 14, display: "flex", gap: 8, flexWrap: "wrap" }}>
                        {t.tailored ? (
                          <>
                            <form action={regenerateTailoring}>
                              <input type="hidden" name="id" value={t.id} />
                              <SubmitButton className={ats.passes ? "btn btn-sm btn-ghost" : "btn btn-sm"} pendingLabel="Regenerating…">
                                <Icon.wand size={14} />Regenerate to fix these
                              </SubmitButton>
                            </form>
                            <form action={cleanSkillsList}>
                              <input type="hidden" name="id" value={t.id} />
                              <SubmitButton className="btn btn-sm btn-ghost" pendingLabel="Cleaning…">
                                Fix skills list — free
                              </SubmitButton>
                            </form>
                          </>
                        ) : ats.passes ? (
                          <span className="hint">Your résumé already clears this job — apply with it as-is, no AI needed.</span>
                        ) : (
                          <form action={tailorExisting}>
                            <input type="hidden" name="id" value={t.id} />
                            <SubmitButton className="btn btn-sm" pendingLabel="Tailoring…">
                              <Icon.wand size={14} />Tailor it to fix these
                            </SubmitButton>
                          </form>
                        )}
                        <form action={regenerateCover}>
                          <input type="hidden" name="id" value={t.id} />
                          <SubmitButton className="btn btn-sm btn-ghost" pendingLabel="Writing…">
                            <Icon.pen size={14} />{t.cover ? "Redraft cover letter" : "Write cover letter"}
                          </SubmitButton>
                        </form>
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {added.length > 0 && (
                <div style={{ marginTop: 12, display: "flex", gap: 8, alignItems: "baseline", flexWrap: "wrap" }}>
                  <span className="hint">Skills added for this role:</span>
                  {added.map((k) => <span key={k} className="pill pill-interview">{k}</span>)}
                </div>
              )}

              <div className="grid-2" style={{ marginTop: 12 }}>
                <details className="cover" open style={{ marginTop: 0 }}>
                  <summary><Icon.doc size={13} />{t.tailored ? "Tailored résumé" : "Your résumé (unchanged)"}</summary>
                  <pre><Marked text={t.resume || "—"} /></pre>
                </details>
                {t.cover ? (
                  <details className="cover" open style={{ marginTop: 0 }}>
                    <summary><Icon.pen size={13} />Cover letter</summary>
                    <pre>{t.cover}</pre>
                  </details>
                ) : null}
              </div>
            </div>
            );
          })}
        </div>

        {!showAll && older > 0 && (
          <div className="hint" style={{ marginTop: 14 }}>
            {older} earlier tailoring{older === 1 ? "" : "s"} for other jobs are kept but hidden here.{" "}
            <a href="/tailor?all=1" style={{ color: "var(--brand-ink)", fontWeight: 600 }}>Show them</a>
          </div>
        )}

        {rows.length === 0 && (
          <div style={{ marginTop: 20 }}><Empty title="Nothing tailored yet">Pick a match or paste a job description above to generate a tailored résumé + cover letter.</Empty></div>
        )}
      </div>
    </>
  );
}
