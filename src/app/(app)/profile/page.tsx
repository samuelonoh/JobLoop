import { db } from "@/lib/db";
import {
  saveProfile, answerScreeningQuestion,
  uploadResume, activateCv, refillFromCv, deleteCvAction,
  uploadTemplate, removeTemplate,
  uploadCoverTemplate, removeCoverTemplate,
  uploadCoverSample, confirmCoverSample, discardCoverSample,
} from "@/app/actions";
import { Icon } from "@/app/_ui";
import { SubmitButton } from "@/app/_submit";
import { Flash } from "@/app/_toast";

export const dynamic = "force-dynamic";

type Answer = { q: string; a: string };

function parseAnswers(s: string): Answer[] {
  try {
    const v = JSON.parse(s);
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
}

export default async function ProfilePage({ searchParams }: { searchParams: Promise<{ saved?: string }> }) {
  const saved = (await searchParams).saved;
  const [profile, cvs] = await Promise.all([
    db.profile.findFirst(),
    db.cv.findMany({ orderBy: [{ isActive: "desc" }, { createdAt: "desc" }] }),
  ]);
  const answers = parseAnswers(profile?.answers ?? "[]");
  const answersText = answers.map((a) => `${a.q} :: ${a.a}`).join("\n");

  return (
    <>
      <header className="topbar">
        <div>
          <div className="crumb">Setup</div>
          <h1>Profile &amp; CV</h1>
        </div>
        {cvs.length > 0 && <span className="pill pill-source">{cvs.length} résumé{cvs.length === 1 ? "" : "s"}</span>}
      </header>

      <div className="content" style={{ maxWidth: 820 }}>
        <Flash code={saved} />

        <p className="page-sub">
          Upload your résumé and JobLoop reads your details from it. Keep as many as you like — your <b>default</b> is
          pre-selected when you tailor for a job, and you can pick a different one per job on the Tailor page.
        </p>

        {/* Upload */}
        <div className="card card-pad" style={{ display: "flex", flexDirection: "column", gap: 14 }}>
          <div>
            <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
              <Icon.doc size={16} />
              <span className="loop-title" style={{ fontSize: 15 }}>Import your documents</span>
            </div>
            <div className="hint" style={{ marginTop: 4 }}>
              Résumé (PDF, DOCX or TXT) — the file is kept so you can view it, and the text drives matching + tailoring.
              A cover-letter sample teaches generated covers your tone and structure.
            </div>
          </div>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 14 }}>
            <form action={uploadResume} className="field">
              <label>Résumé file</label>
              <input type="file" name="file" accept=".pdf,.docx,.txt,.md" className="input" required />
              <div style={{ marginTop: 8 }}>
                <SubmitButton className="btn btn-sm" pendingLabel="Reading…"><Icon.doc size={13} />Upload résumé</SubmitButton>
              </div>
            </form>
            <form action={uploadCoverSample} className="field">
              <label>Cover-letter sample {profile?.coverSample?.trim()
                ? <span className="pill pill-applied" style={{ marginLeft: 6 }}>set</span>
                : <span className="pill pill-pending" style={{ marginLeft: 6 }}>none</span>}</label>
              <input type="file" name="file" accept=".pdf,.docx,.txt,.md" className="input" required />
              <div style={{ marginTop: 8 }}>
                <SubmitButton className="btn btn-sm btn-ghost" pendingLabel="Reading…"><Icon.pen size={13} />Upload cover sample</SubmitButton>
              </div>
            </form>
          </div>
        </div>

        {/* Résumé library */}
        {(
          <div className="card" style={{ marginTop: 16, padding: "18px 20px" }}>
            <div className="row-between" style={{ marginBottom: 4 }}>
              <span className="loop-title" style={{ fontSize: 15 }}>Your résumés</span>
              <a href="/cvs" className="pill pill-source" style={{ textDecoration: "none" }}>Edit &amp; A/B test →</a>
            </div>
            <div className="hint" style={{ marginBottom: 14 }}>The default is pre-selected on the Tailor page — choose any résumé per job there.</div>

            {cvs.length === 0 && (
              <div className="empty" style={{ padding: "22px 16px" }}>
                <b>No résumés saved</b>
                {profile?.cvText?.trim()
                  ? "Upload one above to keep the original file and switch between versions. Until then, the CV text below is what gets used."
                  : "Upload one above to get started."}
              </div>
            )}

            <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
              {cvs.map((cv) => (
                <div key={cv.id} className="card card-pad row-between" style={{
                  gap: 12, flexWrap: "wrap",
                  background: cv.isActive ? "var(--brand-wash)" : "var(--surface-2)",
                  border: cv.isActive ? "1px solid var(--brand)" : "1px solid var(--border)",
                }}>
                  <div style={{ minWidth: 0 }}>
                    <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                      <span style={{ fontWeight: 650, fontSize: 14.5 }}>{cv.label}</span>
                      {cv.isActive && <span className="pill pill-applied"><span className="dot" />default</span>}
                    </div>
                    <div className="hint" style={{ marginTop: 3 }}>
                      {cv.fileName ? `${cv.fileName} · ` : ""}{cv.text.length.toLocaleString()} chars · added {cv.createdAt.toLocaleDateString()}
                    </div>
                  </div>
                  <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
                    {cv.fileName && (
                      <a href={`/api/cv/${cv.id}/file`} target="_blank" rel="noreferrer" className="btn btn-sm btn-ghost">
                        <Icon.doc size={13} />View file
                      </a>
                    )}
                    {!cv.isActive && (
                      <form action={activateCv}>
                        <input type="hidden" name="id" value={cv.id} />
                        <SubmitButton className="btn btn-sm" pendingLabel="Switching…"><Icon.check size={13} />Make default</SubmitButton>
                      </form>
                    )}
                    <details className="cover" style={{ marginTop: 0 }}>
                      <summary style={{ color: "var(--rose)" }}>Remove</summary>
                      <form action={deleteCvAction} className="card card-pad" style={{ marginTop: 10, background: "var(--rose-wash)", border: "1px solid #f3c6c6" }}>
                        <input type="hidden" name="id" value={cv.id} />
                        <div style={{ fontSize: 13, color: "var(--ink-2)", marginBottom: 10 }}>
                          Remove <b>{cv.label}</b>{cv.fileName ? " and its uploaded file" : ""}. Applications that used it stay, and revert to Primary.
                          {cv.isActive ? " Another résumé becomes the default automatically." : ""} Cannot be undone.
                        </div>
                        <SubmitButton className="btn btn-sm btn-danger" pendingLabel="Removing…">Remove permanently</SubmitButton>
                      </form>
                    </details>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Résumé template */}
        <div className="card card-pad" style={{ marginTop: 16, display: "flex", flexDirection: "column", gap: 12 }}>
          <div className="row-between" style={{ gap: 12, flexWrap: "wrap" }}>
            <div>
              <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                <Icon.wand size={16} />
                <span className="loop-title" style={{ fontSize: 15 }}>Résumé template</span>
                {profile?.templateName
                  ? <span className="pill pill-applied"><span className="dot" />in use</span>
                  : <span className="pill pill-source">optional</span>}
              </div>
              <div className="hint" style={{ marginTop: 4, maxWidth: "64ch" }}>
                The layout every tailored résumé comes out in. Your facts always come from your résumé;
                this only sets the arrangement.{" "}
                <b>Upload a .docx for exact formatting</b> — your fonts, sizes, spacing, bullets and tab
                stops are reused literally, and tailored résumés download as .docx in your own template.
                A PDF or TXT template only guides the section layout.
                {profile?.templateName ? "" : " Without one, your own résumé's layout is kept."}
              </div>
            </div>
            {profile?.templateName && (
              <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
                <a href="/api/template/file" target="_blank" rel="noreferrer" className="btn btn-sm btn-ghost">
                  <Icon.doc size={13} />View
                </a>
                <form action={removeTemplate}>
                  <SubmitButton className="btn btn-sm btn-ghost" pendingLabel="Removing…">Remove</SubmitButton>
                </form>
              </div>
            )}
          </div>

          {profile?.templateName && (
            <div className="hint">
              Current: <b>{profile.templateName}</b>{" "}
              {/\.docx$/i.test(profile.templateName)
                ? <span className="pill pill-applied" style={{ marginLeft: 6 }}>exact formatting</span>
                : <span className="pill pill-pending" style={{ marginLeft: 6 }}>layout only — upload .docx for exact</span>}
            </div>
          )}

          <form action={uploadTemplate} style={{ display: "flex", gap: 10, alignItems: "flex-end", flexWrap: "wrap" }}>
            <div className="field" style={{ flex: 1, minWidth: 240 }}>
              <label>{profile?.templateName ? "Replace template" : "Template file"} <span className="hint">PDF, DOCX or TXT</span></label>
              <input type="file" name="file" accept=".pdf,.docx,.txt,.md" className="input" required />
            </div>
            <SubmitButton className="btn btn-sm" pendingLabel="Reading…"><Icon.wand size={13} />Use as my template</SubmitButton>
          </form>
        </div>

        {/* Cover letter template */}
        <div className="card card-pad" style={{ marginTop: 16, display: "flex", flexDirection: "column", gap: 12 }}>
          <div className="row-between" style={{ gap: 12, flexWrap: "wrap" }}>
            <div>
              <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                <Icon.pen size={16} />
                <span className="loop-title" style={{ fontSize: 15 }}>Cover letter template</span>
                {profile?.coverTemplateName
                  ? <span className="pill pill-applied"><span className="dot" />in use</span>
                  : <span className="pill pill-source">optional</span>}
              </div>
              <div className="hint" style={{ marginTop: 4, maxWidth: "64ch" }}>
                The shape every generated cover letter follows: your header block, how you greet, how many
                paragraphs and in what order, how you sign off. Its words and its author&apos;s achievements are
                never copied — the content always comes from your résumé and the job.
                {profile?.coverTemplateName ? "" : " Without one, a standard four-paragraph letter is used."}
              </div>
            </div>
            {profile?.coverTemplateName && (
              <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
                <a href="/api/template/file?kind=cover" target="_blank" rel="noreferrer" className="btn btn-sm btn-ghost">
                  <Icon.doc size={13} />View
                </a>
                <form action={removeCoverTemplate}>
                  <SubmitButton className="btn btn-sm btn-ghost" pendingLabel="Removing…">Remove</SubmitButton>
                </form>
              </div>
            )}
          </div>

          {profile?.coverTemplateName && (
            <div className="hint">Current: <b>{profile.coverTemplateName}</b></div>
          )}

          <form action={uploadCoverTemplate} style={{ display: "flex", gap: 10, alignItems: "flex-end", flexWrap: "wrap" }}>
            <div className="field" style={{ flex: 1, minWidth: 240 }}>
              <label>{profile?.coverTemplateName ? "Replace template" : "Template file"} <span className="hint">PDF, DOCX or TXT</span></label>
              <input type="file" name="file" accept=".pdf,.docx,.txt,.md" className="input" required />
            </div>
            <SubmitButton className="btn btn-sm" pendingLabel="Reading…"><Icon.pen size={13} />Use as my cover template</SubmitButton>
          </form>
        </div>

        {/* Cover sample awaiting review */}
        {profile?.coverPending?.trim() && (
          <div className="card card-pad" style={{ marginTop: 16, border: "1px solid var(--brand)", display: "flex", flexDirection: "column", gap: 10 }}>
            <div>
              <span className="loop-title" style={{ fontSize: 15 }}>Review cover-letter sample</span>
              <div className="hint" style={{ marginTop: 4 }}>Generated covers will mirror this style. Edit if needed, then confirm.</div>
            </div>
            <form action={confirmCoverSample} style={{ display: "flex", flexDirection: "column", gap: 10 }}>
              <textarea name="text" defaultValue={profile.coverPending} rows={8} className="textarea mono" />
              <div><SubmitButton className="btn" pendingLabel="Saving…"><Icon.check size={15} />Use as my cover style</SubmitButton></div>
            </form>
            <form action={discardCoverSample}>
              <button type="submit" className="btn btn-sm btn-ghost" style={{ color: "var(--rose)", alignSelf: "flex-start" }}>Discard upload</button>
            </form>
          </div>
        )}

        {/* Details */}
        <form
          key={profile?.updatedAt?.toISOString() ?? "new"}
          action={saveProfile}
          className="card card-pad"
          style={{ display: "flex", flexDirection: "column", gap: 18, marginTop: 16 }}
        >
          <div className="row-between">
            <span className="loop-title" style={{ fontSize: 15 }}>Your details</span>
            {profile?.cvText?.trim() && (
              <span className="hint">Read from your résumé — edit anything that&apos;s off.</span>
            )}
          </div>

          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 14 }}>
            <div className="field">
              <label>Full name</label>
              <input name="fullName" defaultValue={profile?.fullName ?? ""} className="input" placeholder="Ada Lovelace" />
            </div>
            <div className="field">
              <label>Email</label>
              <input name="email" type="email" defaultValue={profile?.email ?? ""} className="input" placeholder="you@example.com" />
            </div>
            <div className="field">
              <label>Phone</label>
              <input name="phone" defaultValue={profile?.phone ?? ""} className="input" placeholder="+234 ..." />
            </div>
          </div>

          <div className="field">
            <label>Active résumé text <span className="hint">what the matcher and tailoring actually read — edits save here too</span></label>
            <textarea name="cvText" defaultValue={profile?.cvText ?? ""} rows={14} className="textarea mono" placeholder="Upload a résumé above, or paste it here…" />
          </div>

          <div className="field">
            <label>Screening answers <span className="hint">read from your résumé · one per line · <code>question :: answer</code></span></label>
            <textarea name="answers" defaultValue={answersText} rows={6} className="textarea mono"
              placeholder={"Years of experience? :: 5\nWork authorization? :: Citizen"} />
          </div>

          <div className="field">
            <label>Exclude companies <span className="hint">one per line · case-insensitive · skipped before scoring</span></label>
            <textarea name="excludeCompanies" defaultValue={profile?.excludeCompanies ?? ""} rows={4} className="textarea mono"
              placeholder={"Acme Corp\nRecruiter Agency Ltd"} />
          </div>

          <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
            <SubmitButton className="btn" pendingLabel="Saving…"><Icon.check size={16} />Save profile</SubmitButton>
          </div>
        </form>

        {profile?.cvText?.trim() && (
          <form action={refillFromCv} style={{ marginTop: 10 }}>
            <SubmitButton className="btn btn-sm btn-ghost" pendingLabel="Re-reading…">
              <Icon.wand size={13} />Re-read my details &amp; screening answers from the active résumé
            </SubmitButton>
          </form>
        )}

        {/* AI screening Q&A */}
        <form action={answerScreeningQuestion} className="card card-pad" style={{ marginTop: 16, display: "flex", flexDirection: "column", gap: 12 }}>
          <div>
            <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
              <Icon.star size={16} />
              <span className="loop-title" style={{ fontSize: 15 }}>AI screening answers</span>
            </div>
            <div className="hint" style={{ marginTop: 4 }}>
              Paste a question an application asks. AI drafts an answer from your CV and adds it above — ready to copy during assisted apply.
            </div>
          </div>
          <div style={{ display: "flex", gap: 10, alignItems: "flex-end" }}>
            <div className="field" style={{ flex: 1 }}>
              <label>Question</label>
              <input name="question" required className="input" placeholder="Why do you want to work here? · Expected salary? · Notice period?" />
            </div>
            <SubmitButton className="btn" pendingLabel="Drafting…"><Icon.bolt size={16} />AI draft &amp; save</SubmitButton>
          </div>
        </form>
      </div>
    </>
  );
}
