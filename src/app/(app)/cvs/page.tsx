import { db, SELF } from "@/lib/db";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { checkCvAction, buildCvAction, activateCv } from "@/app/actions";
import { Icon, Empty, ScoreRing } from "@/app/_ui";
import { Flash } from "@/app/_toast";
import { SubmitButton } from "@/app/_submit";
import { PdfLink } from "@/app/_pdf";
import type { CvReview } from "@/lib/claude";
import { organisations } from "@/lib/ats";
import { isResponse } from "@/lib/pipeline";

// Cheap structural facts, so a variant card says something about the document
// rather than just how many characters it holds.
const orgCount = (text: string) => organisations(text, "experience").length;
const bulletCount = (text: string) =>
  text.split("\n").filter((l) => /^\s*[-\u2022*\u25aa\u25cf\u25cb\u2023\u00b7]\s*\S/.test(l)).length;

const pdfName = (label: string) => `cv-${label.toLowerCase().replace(/[^a-z0-9]+/g, "-") || "resume"}.pdf`;

export const dynamic = "force-dynamic";

async function createCv(formData: FormData) {
  "use server";
  await db.cv.create({ data: { userId: SELF, label: String(formData.get("label") ?? "Untitled"), text: String(formData.get("text") ?? "") } });
  revalidatePath("/cvs");
  redirect("/cvs?saved=cv-added");
}
async function updateCv(formData: FormData) {
  "use server";
  const id = String(formData.get("id"));
  const text = String(formData.get("text") ?? "");
  const cv = await db.cv.update({
    where: { id },
    data: { label: String(formData.get("label") ?? "Untitled"), text },
  });
  // If this is the active résumé, the profile copy must follow.
  if (cv.isActive) await db.profile.update({ where: { userId: SELF }, data: { cvText: text } });
  revalidatePath("/cvs");
  revalidatePath("/profile");
  redirect("/cvs?saved=cv-updated");
}
async function deleteCv(formData: FormData) {
  "use server";
  await db.cv.delete({ where: { id: String(formData.get("id")) } });
  revalidatePath("/cvs");
  revalidatePath("/insights");
  redirect("/cvs?saved=cv-deleted");
}

function parseReview(json: string): CvReview | null {
  if (!json) return null;
  try { return JSON.parse(json) as CvReview; } catch { return null; }
}

function ReviewBlock({ review, at }: { review: CvReview; at: Date | null }) {
  const List = ({ title, items, icon, color }: { title: string; items: string[]; icon: string; color: string }) =>
    items.length ? (
      <div style={{ flex: 1, minWidth: 200 }}>
        <div style={{ fontSize: 12, fontWeight: 700, textTransform: "uppercase", letterSpacing: ".05em", color: "var(--muted)", marginBottom: 6 }}>{title}</div>
        <ul style={{ margin: 0, paddingLeft: 0, listStyle: "none", display: "flex", flexDirection: "column", gap: 5 }}>
          {items.map((t, i) => <li key={i} style={{ fontSize: 13, color: "var(--ink-2)", display: "flex", gap: 7 }}><span style={{ color, flex: "0 0 auto" }}>{icon}</span><span>{t}</span></li>)}
        </ul>
      </div>
    ) : null;

  return (
    <div className="card card-pad" style={{ marginTop: 12, background: "var(--surface-2)", display: "flex", gap: 18, alignItems: "flex-start", flexWrap: "wrap" }}>
      <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 6 }}>
        <ScoreRing score={review.score} />
        <div className="kl" style={{ fontSize: 11 }}>CV score</div>
      </div>
      <div style={{ flex: 1, minWidth: 240 }}>
        <div style={{ fontSize: 14, color: "var(--ink)", fontWeight: 600, marginBottom: 12 }}>{review.summary}</div>
        <div style={{ display: "flex", gap: 24, flexWrap: "wrap" }}>
          <List title="Strengths" items={review.strengths} icon="✓" color="var(--green)" />
          <List title="Improve" items={review.improvements} icon="→" color="var(--amber)" />
        </div>
        {review.missingKeywords.length > 0 && (
          <div style={{ marginTop: 14 }}>
            <div style={{ fontSize: 12, fontWeight: 700, textTransform: "uppercase", letterSpacing: ".05em", color: "var(--muted)", marginBottom: 6 }}>Missing keywords</div>
            <div className="chips" style={{ margin: 0 }}>{review.missingKeywords.map((k, i) => <span key={i} className="pill pill-pending">{k}</span>)}</div>
          </div>
        )}
        {at && <div className="hint" style={{ marginTop: 12 }}>Reviewed {at.toLocaleString()}</div>}
      </div>
    </div>
  );
}

export default async function CvsPage(
  { searchParams }: { searchParams: Promise<{ saved?: string; msg?: string }> },
) {
  const sp = await searchParams;
  const saved = sp.saved;
  const rejected = saved === "tailor-rejected";
  const errorMsg = rejected || saved === "ai-failed" ? sp.msg : undefined;
  const [profile, cvs] = await Promise.all([
    db.profile.findFirst(),
    db.cv.findMany({ orderBy: { createdAt: "asc" }, include: { applications: { select: { result: true } } } }),
  ]);
  const primaryReview = parseReview(profile?.cvReview ?? "");
  const docxTemplate = /\.docx$/i.test(profile?.templateName ?? "");
  // Once a variant is marked default, the list already shows it. The standalone
  // card is only needed before any variant exists.
  const defaultIsInList = cvs.some((c) => c.isActive);

  const stat = (apps: { result: string }[]) => {
    const applied = apps.length;
    const resp = apps.filter((a) => isResponse(a.result)).length;
    return { applied, resp, rate: applied ? Math.round((resp / applied) * 100) : 0 };
  };

  return (
    <>
      <header className="topbar">
        <div><div className="crumb">Setup</div><h1>CV variants</h1></div>
        <span className="pill pill-source">{defaultIsInList ? cvs.length : cvs.length + 1} in rotation</span>
      </header>

      <div className="content">
        <Flash code={saved} />
        {errorMsg && (
          <div className="card card-pad" style={{ borderColor: rejected ? "var(--amber)" : "var(--rose)", marginBottom: 14 }}>
            <div style={{ fontWeight: 700, color: rejected ? "var(--amber)" : "var(--rose)", fontSize: 13 }}>
              {rejected ? "Build refused — your CV was protected" : "The AI call failed"}
            </div>
            <code style={{ display: "block", marginTop: 6, fontSize: 12, color: "var(--ink-2)", whiteSpace: "pre-wrap" }}>{errorMsg}</code>
            <div className="hint" style={{ marginTop: 6 }}>
              {rejected ? "Nothing was saved. Try Build again." : "Nothing was changed. Usually an API key or quota problem."}
            </div>
          </div>
        )}
        <p className="page-sub">
          Your library of résumés. One is the <b>default</b> — that is the one tailoring rewrites for each job,
          so it should be your fullest and most accurate. The others are alternatives you can switch to for a
          different kind of role. Anything built here follows your template and passes the same checks as a
          tailored résumé, and{" "}
          <a href="/insights" style={{ color: "var(--brand-ink)", fontWeight: 600 }}>Insights</a> shows which one
          actually gets replies.
        </p>

        {/* The default résumé, only when no variant carries that badge yet. */}
        {!defaultIsInList && (
        <div className="card card-pad">
          <div className="row-between">
            <div>
              <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <span className="loop-title" style={{ fontSize: 15 }}>Default résumé</span>
                <span className="pill pill-applied"><span className="dot" />default</span>
                {profile?.cvReviewScore ? <span className="pill pill-source">CV score {profile.cvReviewScore}</span> : null}
              </div>
              <div className="hint" style={{ marginTop: 4, maxWidth: "70ch" }}>
                {profile?.cvText
                  ? <>The résumé every tailoring starts from. {profile.cvText.length.toLocaleString()} characters · edit it on Profile &amp; CV, or make a different variant below the default.</>
                  : "Empty — set it on Profile & CV before tailoring anything."}
              </div>
            </div>
            <div style={{ display: "flex", gap: 8 }}>
              {profile?.cvText ? (
                <form action={checkCvAction}><SubmitButton className="btn btn-sm btn-ghost" pendingLabel="Checking…"><Icon.star size={13} />{primaryReview ? "Re-check" : "Check with AI"}</SubmitButton></form>
              ) : null}
              {profile?.cvText ? <PdfLink href="/api/pdf?src=profile" label="PDF" /> : null}
              <a href="/profile" className="btn btn-sm btn-ghost"><Icon.pen size={13} />Edit</a>
            </div>
          </div>
          {primaryReview && <ReviewBlock review={primaryReview} at={profile?.cvReviewedAt ?? null} />}
        </div>
        )}

        {/* Build with AI */}
        <form action={buildCvAction} className="card card-pad" style={{ marginTop: 16, display: "flex", flexDirection: "column", gap: 12 }}>
          <div>
            <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
              <Icon.star size={16} />
              <span className="loop-title" style={{ fontSize: 15 }}>Build a variant with AI</span>
            </div>
            <div className="hint" style={{ marginTop: 4, maxWidth: "70ch" }}>
              Rewrites one of your résumés into a stronger version and saves it as a new variant — the original
              is never touched. It keeps every role and every skill you have, follows your uploaded template,
              and is refused outright if it would drop an employer or gut the document. No job description is
              involved, so this is general polish; use <b>Tailor</b> when you are aiming at a specific posting.
            </div>
          </div>
          <div style={{ display: "grid", gridTemplateColumns: "minmax(170px,1fr) minmax(240px,1.6fr) minmax(170px,1fr) auto", gap: 12, alignItems: "end" }}>
            <div className="field"><label>Source</label>
              <select name="sourceId" defaultValue="" className="select">
                <option value="">Primary</option>
                {cvs.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
              </select>
            </div>
            <div className="field"><label>Focus <span className="hint">optional</span></label><input name="focus" className="input" placeholder="e.g. lean into backend work, emphasise leadership" /></div>
            <div className="field"><label>New label</label><input name="label" className="input" placeholder="AI-built CV" /></div>
            <div><SubmitButton className="btn" pendingLabel="Building…"><Icon.bolt size={16} />Build</SubmitButton></div>
          </div>
        </form>

        {/* Add variant manually */}
        <form action={createCv} className="card card-pad" style={{ marginTop: 16, display: "flex", flexDirection: "column", gap: 12 }}>
          <div className="field"><label>Add a variant manually</label><input name="label" placeholder="Label — e.g. Impact-focused, Short, Leadership" required className="input" /></div>
          <div className="field"><textarea name="text" rows={6} className="textarea mono" placeholder="Paste this variant of your CV…" /></div>
          <div><button type="submit" className="btn btn-ghost"><Icon.bolt size={16} />Add variant</button></div>
        </form>

        {/* Variants */}
        <div style={{ display: "flex", flexDirection: "column", gap: 14, marginTop: 20 }}>
          {cvs.map((cv) => {
            const s = stat(cv.applications);
            const review = parseReview(cv.review);
            return (
              <div key={cv.id} className="card card-pad hoverable">
                <div className="row-between">
                  <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                    <div className="loop-title" style={{ fontSize: 15 }}>{cv.label}</div>
                    {cv.isActive
                      ? <span className="pill pill-applied"><span className="dot" />default</span>
                      : (
                        <form action={activateCv} className="inline-form">
                          <input type="hidden" name="id" value={cv.id} />
                          <input type="hidden" name="from" value="/cvs" />
                          <SubmitButton className="btn btn-sm btn-ghost" pendingLabel="Switching…"><Icon.check size={13} />Make default</SubmitButton>
                        </form>
                      )}
                    {cv.reviewScore ? <span className="pill pill-source">CV score {cv.reviewScore}</span> : null}
                  </div>
                  {s.applied > 0 ? (
                    <div style={{ display: "flex", gap: 18, alignItems: "center" }}>
                      <div style={{ textAlign: "right" }}><div className="ks" style={{ fontSize: 18, fontWeight: 800 }}>{s.applied}</div><div className="kl">Applied</div></div>
                      <div style={{ textAlign: "right" }}><div className="ks" style={{ fontSize: 18, fontWeight: 800 }}>{s.resp}</div><div className="kl">Replies</div></div>
                      <div style={{ textAlign: "right" }}><div className="ks" style={{ fontSize: 18, fontWeight: 800, color: s.rate >= 1 ? "var(--green)" : "var(--ink)" }}>{s.rate}%</div><div className="kl">Rate</div></div>
                    </div>
                  ) : (
                    <span className="hint">Not used in an application yet</span>
                  )}
                </div>
                <div className="hint" style={{ marginTop: 8, display: "flex", gap: 10, flexWrap: "wrap" }}>
                  {cv.text ? (
                    <>
                      <span>{cv.text.length.toLocaleString()} characters</span>
                      <span>·</span>
                      <span>{orgCount(cv.text)} employer{orgCount(cv.text) === 1 ? "" : "s"}</span>
                      <span>·</span>
                      <span>{bulletCount(cv.text)} bullets</span>
                      {cv.isActive && <><span>·</span><span>tailoring starts from this one</span></>}
                    </>
                  ) : "empty — add some text before this can be used"}
                </div>

                <div style={{ display: "flex", gap: 8, marginTop: 12, alignItems: "center" }}>
                  {cv.text ? (
                    <form action={checkCvAction} className="inline-form">
                      <input type="hidden" name="cvId" value={cv.id} />
                      <SubmitButton className="btn btn-sm btn-ghost" pendingLabel="Checking…"><Icon.star size={13} />{review ? "Re-check" : "Check with AI"}</SubmitButton>
                    </form>
                  ) : null}
                  {cv.text ? <PdfLink href={`/api/pdf?src=cv&id=${cv.id}`} label="PDF" /> : null}
                  {cv.text && docxTemplate ? <PdfLink href={`/api/docx?src=cv&id=${cv.id}`} label="DOCX" /> : null}
                  {cv.text ? (
                    <a href="/tailor" className="btn btn-sm btn-ghost"><Icon.wand size={13} />Tailor to a job</a>
                  ) : null}
                  <details className="cover" style={{ marginTop: 0 }}>
                    <summary><Icon.pen size={13} />Edit</summary>
                    <form key={`${cv.id}:${cv.text.length}`} action={updateCv} className="card card-pad" style={{ marginTop: 10, display: "flex", flexDirection: "column", gap: 10, background: "var(--surface-2)" }}>
                      <input type="hidden" name="id" value={cv.id} />
                      <div className="field"><label>Label</label><input name="label" defaultValue={cv.label} className="input" /></div>
                      <div className="field"><label>CV text</label><textarea name="text" defaultValue={cv.text} rows={10} className="textarea mono" /></div>
                      <div><button type="submit" className="btn btn-sm"><Icon.check size={14} />Save changes</button></div>
                    </form>
                  </details>
                  <details className="cover" style={{ marginTop: 0, marginLeft: "auto" }}>
                    <summary style={{ color: "var(--rose)" }}>Delete</summary>
                    <form action={deleteCv} className="card card-pad" style={{ marginTop: 10, background: "var(--rose-wash)", border: "1px solid #f3c6c6" }}>
                      <input type="hidden" name="id" value={cv.id} />
                      <div style={{ fontSize: 13, color: "var(--ink-2)", marginBottom: 10 }}>Removes this variant. Its {s.applied} application{s.applied === 1 ? "" : "s"} stay but revert to Primary. Cannot be undone.</div>
                      <button type="submit" className="btn btn-sm" style={{ background: "var(--rose)" }}>Delete permanently</button>
                    </form>
                  </details>
                </div>

                {review && <ReviewBlock review={review} at={cv.reviewedAt} />}
              </div>
            );
          })}
        </div>

        {cvs.length === 0 && <div style={{ marginTop: 20 }}><Empty title="No variants yet">Add a second version of your CV above to start A/B testing.</Empty></div>}
      </div>
    </>
  );
}
