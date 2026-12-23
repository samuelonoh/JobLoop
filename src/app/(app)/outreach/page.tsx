import { db } from "@/lib/db";
import { mailerConfigured } from "@/lib/mailer";
import { candidateNote, hunterConfigured, type Candidate } from "@/lib/emailfinder";
import { ANGLES, angle as angleFor } from "@/lib/coldmail";
import { attachmentOptions } from "@/lib/attachment";
import {
  createOutreach, refindOutreach, setOutreachRecipient, updateOutreach,
  setOutreachStatus, sendOutreach, markOutreachSent, setOutreachFollowUp,
  verifyOutreachAddress, markFollowUpSent, setOutreachAttachment, deleteOutreach,
} from "@/app/actions";
import { Icon } from "@/app/_ui";
import { Flash } from "@/app/_toast";
import { SubmitButton } from "@/app/_submit";
import { CopyButton, SendRow } from "./_copy";

export const dynamic = "force-dynamic";

// Outreach — emailing a human about a job you found.
//
// Applying through a portal puts your CV in a queue. A short note to someone
// at the company about that specific role is a different channel, and it is
// the one thing that moves the response rate on the Applications page.
//
// The feature only works if it answers "who do I email?", which is the
// question you actually have. Everything here is arranged around that: a
// company goes in, addresses come out ranked by how likely they are to reach
// a person, and the note is drafted against the job and your CV.

const STATUSES = [
  { v: "draft", l: "Draft", tone: "stage-applied" },
  { v: "sent", l: "Sent", tone: "stage-screening" },
  { v: "replied", l: "Replied", tone: "stage-offer" },
  { v: "bounced", l: "Bounced", tone: "stage-rejected" },
];
const statusOf = (v: string) => STATUSES.find((s) => s.v === v) ?? STATUSES[0];

function parseCandidates(s: string): Candidate[] {
  try {
    const v = JSON.parse(s);
    if (!Array.isArray(v)) return [];
    // Rows written before candidates carried their provenance were bare
    // strings, from when JobLoop built addresses itself. Render them rather
    // than dropping them, but never as if Hunter had found them.
    //
    // The cast is needed because JSON.parse yields `any`, which would
    // otherwise swallow the source check entirely — it did, until `pattern`
    // survived here as a source that no longer exists.
    return v.map((c: unknown): Candidate =>
      typeof c === "string" ? { email: c, source: "legacy" } : (c as Candidate));
  } catch {
    return [];
  }
}

/** The verification note, but only while it is about the current address. */
function verdictFor(o: { verifyStatus: string; verifiedEmail: string; recipient: string }): string | null {
  if (!o.verifyStatus || o.verifiedEmail !== o.recipient) return null;
  return VERDICT_NOTE[o.verifyStatus] ?? "Checked";
}
const VERDICT_NOTE: Record<string, string> = {
  valid: "Confirmed — this mailbox exists",
  invalid: "Does not exist. Sending here will bounce",
  accept_all: "The server accepts anything, so this cannot be confirmed either way",
  webmail: "A personal mailbox, not a company one",
  disposable: "A throwaway address",
  unknown: "Hunter could not decide",
  unavailable: "The check could not run",
};

function fmtDay(d: Date): string { return d.toISOString().slice(0, 10); }
function fmtDate(d: Date): string {
  return d.toLocaleDateString(undefined, { day: "numeric", month: "short" });
}
function sinceLabel(d: Date): string {
  const n = Math.floor((Date.now() - d.getTime()) / 86_400_000);
  return n === 0 ? "today" : n === 1 ? "yesterday" : `${n} days ago`;
}

export default async function OutreachPage({ searchParams }: { searchParams: Promise<{ saved?: string; error?: string; domain?: string; warn?: string }> }) {
  const sp = await searchParams;
  const saved = sp.saved;
  const [rows, matches] = await Promise.all([
    db.outreach.findMany({ orderBy: { createdAt: "desc" } }),
    db.match.findMany({
      orderBy: [{ score: "desc" }],
      take: 60,
      select: { id: true, title: true, company: true, status: true },
    }),
  ]);

  const smtp = mailerConfigured();
  const hunter = hunterConfigured();

  // What each outreach could send. Tailored CVs belong to one job, so this is
  // worked out per row rather than once for the page.
  const profile = await db.profile.findFirst({ select: { fullName: true } });
  const attachBy = new Map(
    await Promise.all(
      rows.map(async (r) => [r.id, await attachmentOptions(r.matchId, profile?.fullName ?? "")] as const),
    ),
  );

  const sent = rows.filter((r) => r.status !== "draft").length;
  const replied = rows.filter((r) => r.status === "replied").length;
  const drafts = rows.filter((r) => r.status === "draft").length;
  const rate = sent ? Math.round((replied / sent) * 100) : 0;

  // What is asking for something today: a follow-up whose date has come.
  const due = rows.filter((r) => r.status === "sent" && r.nextActionAt && r.nextActionAt.getTime() <= Date.now());

  const today = fmtDay(new Date());

  return (
    <>
      <header className="topbar">
        <div><div className="crumb">Workspace</div><h1>Outreach</h1></div>
        <div className="topbar-actions">
          {sent > 0 && <span className="stat-inline"><b>{replied}</b> of {sent} replied</span>}
          <a href="#new" className="btn"><Icon.mail size={16} />New email</a>
        </div>
      </header>

      <div className="content">
        <Flash code={saved} error={sp.error} warn={sp.warn} />

        {rows.length === 0 ? (
          <section className="next">
            <div className="next-text">
              <div className="next-eyebrow">What this is for</div>
              <h2>Email a person, not a portal</h2>
              <p>
                An application through a job portal joins a queue. A short note to someone at the
                company about that exact role is a different channel entirely — and it is the one
                thing that moves your reply rate. Give JobLoop a company and it works out who to
                write to, then drafts the note against the job and your CV.
              </p>
            </div>
            <a href="#new" className="btn btn-lg next-cta">Write the first one<Icon.arrow size={18} /></a>
          </section>
        ) : (
          <nav className="journey" aria-label="Outreach results">
            <span className="journey-step">
              <span className="journey-v">{drafts}</span><span className="journey-l">Drafts</span>
              <span className="journey-arrow" aria-hidden>→</span>
            </span>
            <span className="journey-step">
              <span className="journey-v">{sent}</span><span className="journey-l">Sent</span>
              <span className="journey-arrow" aria-hidden>→</span>
            </span>
            <span className="journey-step">
              <span className="journey-v">{replied}</span>
              <span className="journey-l">Replied{sent ? ` · ${rate}%` : ""}</span>
            </span>
          </nav>
        )}

        {/* Follow-ups that have come due. */}
        {due.length > 0 && (
          <section className="sect">
            <div className="sect-head">
              <h2>Worth a nudge</h2>
              <span className="hint">One polite follow-up is where most replies come from</span>
            </div>
            <ul className="chase">
              {due.map((o) => (
                <li key={o.id} className="chase-row">
                  <span className="chase-why">Follow-up due</span>
                  <div className="chase-main">
                    <a href={`#out-${o.id}`} className="chase-title">{o.jobTitle || "Outreach"}{o.company ? ` · ${o.company}` : ""}</a>
                    <div className="chase-meta">
                      {o.recipient || "no address"} · sent {o.sentAt ? sinceLabel(o.sentAt) : "—"}
                      {o.nextAction && <> · {o.nextAction}</>}
                    </div>
                  </div>
                  <form action={setOutreachFollowUp} className="inline-form">
                    <input type="hidden" name="id" value={o.id} />
                    <input type="hidden" name="nextActionAt" value="" />
                    <SubmitButton className="btn btn-sm btn-ghost" pendingLabel="Saving…">Done chasing</SubmitButton>
                  </form>
                </li>
              ))}
            </ul>
          </section>
        )}

        {/* Start one. */}
        <section className="sect" id="new">
          <details className="logger" open={rows.length === 0}>
            <summary><Icon.mail size={15} />Write a new email</summary>
            <div className="logger-body logger-single">
              <div className="logger-col">
                <p className="hint hint-lead">
                  Pick the job and JobLoop reads the company&rsquo;s domain off the posting, finds
                  addresses that reach a person, and drafts the note against that ad.
                  {" "}With no job picked it writes on spec instead — say what you do and what you
                  are after — and then the company is the one thing it needs.
                  {" "}A name is optional: without one JobLoop looks for whoever Hunter has
                  published at that company, and with one it asks Hunter for that person.
                </p>
                <form action={createOutreach} className="logger-form">
                  <label className="fld">
                    <span>About which job</span>
                    <select name="matchId" className="select" defaultValue="">
                      <option value="">No specific job — writing on spec</option>
                      {matches.map((m) => (
                        <option key={m.id} value={m.id}>{m.title}{m.company ? ` — ${m.company}` : ""}</option>
                      ))}
                    </select>
                  </label>
                  <label className="fld">
                    <span>Who are you writing to</span>
                    <select name="angle" className="select" defaultValue="recruiter">
                      {ANGLES.map((a) => <option key={a.v} value={a.v}>{a.l} — {a.hint}</option>)}
                    </select>
                  </label>
                  <div className="logger-row logger-row-3">
                    <label className="fld">
                      <span>Company <i>needed when no job is picked</i></span>
                      <input name="company" placeholder="Stripe" className="input" />
                    </label>
                    <label className="fld">
                      <span>Domain <i>left blank, we work it out</i></span>
                      <input name="domain" placeholder="stripe.com" className="input" />
                    </label>
                    <label className="fld">
                      <span>Their name <i>optional</i></span>
                      <input name="recipientName" placeholder="Jane Doe" className="input" />
                    </label>
                  </div>
                  <SubmitButton className="btn" pendingLabel="Finding and drafting…">
                    <Icon.wand size={15} />Find addresses &amp; draft
                  </SubmitButton>
                </form>
              </div>
            </div>
          </details>
        </section>

        {/* The emails themselves. */}
        {rows.length > 0 && (
          <section className="sect">
            <div className="sect-head">
              <h2>Your emails</h2>
              <span className="hint">{rows.length} total</span>
            </div>

            <ul className="apps">
              {rows.map((o) => {
                const cands = parseCandidates(o.candidates);
                const st = statusOf(o.status);
                const isDue = o.status === "sent" && o.nextActionAt && o.nextActionAt.getTime() <= Date.now();
                const reachable = cands.filter((c) => c.mx !== false).length;
                return (
                  <li key={o.id} id={`out-${o.id}`} className={`app${o.status === "bounced" ? " closed" : ""}`}>
                    <div className="app-head">
                      <div className="app-main">
                        <span className="app-title">{o.jobTitle || "General enquiry"}</span>
                        <div className="app-meta">
                          <span className="app-co">{o.company || "No company"}</span>
                          {o.domain && <> · {o.domain}</>}
                          {o.recipient ? <> · to {o.recipient}</> : <> · no address chosen</>}
                          {o.sentAt && <> · sent {fmtDate(o.sentAt)}</>}
                          {" · "}{angleFor(o.angle).l.toLowerCase()}
                          {o.sendCount > 1 && <> · {o.sendCount} messages</>}
                        </div>
                      </div>
                      <div className="app-state">
                        {isDue && <span className="app-flag">Follow-up due</span>}
                        <span className={`pill ${st.tone}`}><span className="dot" />{st.l}</span>
                      </div>
                    </div>

                    {/* Who to send it to. */}
                    <details className="app-more" open={o.status === "draft" && !o.recipient}>
                      <summary>
                        Who to send it to{cands.length ? ` — ${reachable} address${reachable === 1 ? "" : "es"} worth trying` : " — none found yet"}
                      </summary>
                      <div className="app-more-body">
                        {cands.length === 0 ? (
                          <p className="hint">
                            {hunter
                              ? "Hunter has nobody published at this company. JobLoop will not invent an address to fill the gap — careers@ and first.last@ are guesses that bounce as often as they land. Check the domain below, or find a name on their site or LinkedIn and search for that."
                              : "Finding a contact needs a Hunter key — without one there is nothing to look in. Add HUNTER_API_KEY to .env, or type an address you already know."}
                          </p>
                        ) : (
                          <ul className="cands">
                            {cands.map((c) => (
                              <li key={c.email} className={`cand${c.mx === false || c.disposable ? " cand-out" : ""}`}>
                                <form action={setOutreachRecipient} className="cand-pick">
                                  <input type="hidden" name="id" value={o.id} />
                                  <input type="hidden" name="recipient" value={c.email} />
                                  <SubmitButton
                                    className={`cand-btn${o.recipient === c.email ? " on" : ""}`}
                                    pendingLabel="…"
                                  >
                                    {o.recipient === c.email ? <Icon.check size={13} /> : <span className="cand-dot" aria-hidden />}
                                    {c.email}
                                  </SubmitButton>
                                </form>
                                <span className="cand-note">
                                  {c.name ? <b>{c.name}</b> : null} {candidateNote(c)}
                                </span>
                              </li>
                            ))}
                          </ul>
                        )}

                        {/* Verifying costs a credit, so it is offered only on
                            the one address you settled on, never on all of them. */}
                        {hunter && o.recipient && (
                          <div className="verify">
                            {verdictFor(o) ? (
                              <>
                                <span className={`verify-badge verify-${o.verifyStatus}`}>{o.verifyStatus.replace("_", " ")}</span>
                                <span className="verify-note">{verdictFor(o)}</span>
                              </>
                            ) : (
                              <span className="verify-note">
                                {o.verifiedEmail && o.verifiedEmail !== o.recipient
                                  ? "You changed the address — check this one before sending."
                                  : "Confirm this mailbox exists before spending a send on it."}
                              </span>
                            )}
                            <form action={verifyOutreachAddress} className="inline-form">
                              <input type="hidden" name="id" value={o.id} />
                              <SubmitButton className="btn btn-sm btn-ghost" pendingLabel="Checking…">
                                {verdictFor(o) ? "Check again" : "Check this address"}
                              </SubmitButton>
                            </form>
                          </div>
                        )}

                        <p className="cand-caveat">
                          {hunter
                            ? "Every address here came from Hunter — none were built by JobLoop. Ranked by whose job it is to read about candidates, not by how confident Hunter is that the address is right: a Head of Talent outranks a co-founder for a job enquiry."
                            : "Nothing can be looked up without a Hunter key. JobLoop used to guess addresses from the domain instead; it no longer does, because careers@stripe.com verifies as invalid and a guess shown beside a real contact reads as if it were one."}
                        </p>

                        <form action={refindOutreach} className="cand-refind">
                          <input type="hidden" name="id" value={o.id} />
                          <label className="fld">
                            <span>Company domain</span>
                            <input name="domain" defaultValue={o.domain} placeholder="stripe.com" className="input" />
                          </label>
                          <label className="fld">
                            <span>Their name <i>optional</i></span>
                            <input name="recipientName" defaultValue={o.recipientName} placeholder="Jane Doe" className="input" />
                          </label>
                          <SubmitButton className="btn btn-sm btn-ghost" pendingLabel="Looking…">Look again</SubmitButton>
                        </form>

                        <form action={setOutreachRecipient} className="cand-manual">
                          <input type="hidden" name="id" value={o.id} />
                          <input name="recipient" defaultValue={o.recipient} className="input"
                            placeholder="Or type the address yourself" aria-label="Address" />
                          <SubmitButton className="btn btn-sm btn-ghost" pendingLabel="Saving…">Use this</SubmitButton>
                        </form>
                      </div>
                    </details>

                    {/* The note. */}
                    <details className="app-more" open={o.status === "draft" && Boolean(o.recipient)}>
                      <summary>The email</summary>
                      <div className="app-more-body">
                        <form key={`${o.id}:${o.subject.length}:${o.body.length}`} action={updateOutreach} className="mail-edit">
                          <input type="hidden" name="id" value={o.id} />
                          <label className="fld">
                            <span>Subject</span>
                            <input name="subject" defaultValue={o.subject} className="input" />
                          </label>
                          <label className="fld">
                            <span>Body</span>
                            <textarea name="body" defaultValue={o.body} rows={10} className="textarea" />
                          </label>
                          <div className="mail-acts">
                            <SubmitButton className="btn btn-sm btn-ghost" pendingLabel="Saving…">Save changes</SubmitButton>
                            <span className="hint">Read it before you send. It is written from your CV, not from a template.</span>
                          </div>
                        </form>

                        {/* The CV. A browser compose window cannot carry a
                            file, so on that path the job is to hand you the
                            right one and say plainly that you must attach it. */}
                        {(() => {
                          const opts = attachBy.get(o.id) ?? [];
                          const picked = opts.find((x) => x.src === o.attachSrc && x.id === o.attachId);
                          const a = angleFor(o.angle);
                          return (
                            <div className="attach">
                              <div className="attach-head">
                                <span className="attach-label">CV to send</span>
                                <span className="hint">{a.attachWhy}</span>
                              </div>
                              <form action={setOutreachAttachment} className="attach-pick">
                                <input type="hidden" name="id" value={o.id} />
                                <select name="attach" className="select select-sm"
                                  defaultValue={o.attachSrc ? `${o.attachSrc}:${o.attachId}` : ""}>
                                  <option value="">Don&rsquo;t send a CV</option>
                                  {opts.map((x) => (
                                    <option key={`${x.src}:${x.id}`} value={`${x.src}:${x.id}`}>{x.label} — {x.why}</option>
                                  ))}
                                </select>
                                <SubmitButton className="btn btn-sm btn-ghost" pendingLabel="Saving…">Set</SubmitButton>
                              </form>
                              {picked && (
                                <div className="attach-file">
                                  <a className="btn btn-sm btn-ghost"
                                    href={`/api/pdf?src=${picked.src}&id=${encodeURIComponent(picked.id)}`}
                                    target="_blank" rel="noreferrer">
                                    <Icon.doc size={14} />Download {picked.filename}
                                  </a>
                                  <span className="attach-warn">
                                    {smtp
                                      ? "Sending by SMTP attaches it for you. On the Gmail or Outlook route you must attach it yourself."
                                      : "Attach this file yourself — a browser compose window cannot carry one. The email already says it is attached."}
                                  </span>
                                </div>
                              )}
                              {!picked && opts.length > 0 && (
                                <span className="attach-warn">
                                  Nothing attached, so the email offers to send your CV instead of claiming it is enclosed.
                                </span>
                              )}
                            </div>
                          );
                        })()}

                        {/* Sending sits with the text, not three sections further
                            down — that is where you are when you finish reading it. */}
                        <SendRow to={o.recipient} subject={o.subject} body={o.body}
                          note="Opens a compose window with everything filled in. Save your edits first." />
                        {o.status === "draft" && o.recipient && (
                          <form action={markOutreachSent} className="send-confirm">
                            <input type="hidden" name="id" value={o.id} />
                            <SubmitButton className="btn btn-sm" pendingLabel="Saving…">
                              <Icon.check size={14} />I sent it
                            </SubmitButton>
                            <span className="hint">Marks it sent and sets a follow-up reminder a week out.</span>
                          </form>
                        )}
                      </div>
                    </details>

                    {/* The follow-up, written at the same time as the first note. */}
                    {o.followUpBody && (
                      <details className="app-more" open={isDue === true}>
                        <summary>Follow-up{o.sendCount > 1 ? " — sent" : o.status === "sent" ? " — ready" : ""}</summary>
                        <div className="app-more-body">
                          <p className="hint hint-lead">
                            Written with the first note, while the job was in front of it. Send it about
                            a week after the original, as a reply on the same thread.
                          </p>
                          {o.followUpSubject && (
                            <div className="followup-subject"><b>Subject</b> {o.followUpSubject}</div>
                          )}
                          <pre className="followup-body">{o.followUpBody}</pre>
                          <div className="app-bar app-bar-quiet">
                            {o.recipient && o.status === "sent"
                              ? <SendRow to={o.recipient} subject={o.followUpSubject || `Re: ${o.subject}`} body={o.followUpBody} />
                              : <CopyButton text={o.followUpBody} label="Copy follow-up" done="Follow-up copied" />}
                            {o.status === "sent" && o.sendCount < 2 && (
                              <form action={markFollowUpSent} className="inline-form">
                                <input type="hidden" name="id" value={o.id} />
                                <SubmitButton className="btn btn-sm btn-ghost" pendingLabel="Saving…">I sent the follow-up</SubmitButton>
                              </form>
                            )}
                            {o.sendCount > 1 && <span className="hint">Two messages sent. That is enough — a third is pestering.</span>}
                          </div>
                        </div>
                      </details>
                    )}

                    {/* Sending happens in your own mail client. */}
                    <div className="app-bar">
                      {smtp && o.status === "draft" && (
                        <form action={sendOutreach} className="inline-form">
                          <input type="hidden" name="id" value={o.id} />
                          <SubmitButton className="btn btn-sm btn-ghost" pendingLabel="Sending…" disabled={!o.recipient}>
                            Send via SMTP
                          </SubmitButton>
                        </form>
                      )}
                      {o.status === "draft" && (
                        <form action={markOutreachSent} className="inline-form">
                          <input type="hidden" name="id" value={o.id} />
                          <SubmitButton className="btn btn-sm btn-ghost" pendingLabel="Saving…" disabled={!o.recipient}>
                            I sent it
                          </SubmitButton>
                        </form>
                      )}

                      <form action={setOutreachStatus} className="inline-form">
                        <input type="hidden" name="id" value={o.id} />
                        <select name="status" defaultValue={o.status} className="select select-sm" aria-label="Status">
                          {STATUSES.map((s) => <option key={s.v} value={s.v}>{s.l}</option>)}
                        </select>
                        <SubmitButton className="btn btn-sm btn-ghost" pendingLabel="Saving…">Set</SubmitButton>
                      </form>
                    </div>

                    {o.status === "sent" && (
                      <div className="app-bar app-bar-quiet">
                        <form action={setOutreachFollowUp} className="inline-form">
                          <input type="hidden" name="id" value={o.id} />
                          <span className="hint">Chase on</span>
                          <input type="date" name="nextActionAt" className="input select-sm" min={today}
                            defaultValue={o.nextActionAt ? fmtDay(o.nextActionAt) : ""} aria-label="Follow up on" />
                          <input name="nextAction" className="input select-sm" placeholder="Follow up"
                            defaultValue={o.nextAction} aria-label="Follow-up note" />
                          <SubmitButton className="btn btn-sm btn-ghost" pendingLabel="Saving…">Remind me</SubmitButton>
                        </form>
                        <span className="app-quiet">Sent {o.sentAt ? sinceLabel(o.sentAt) : "—"}</span>
                      </div>
                    )}

                    <details className="app-more">
                      <summary>Remove</summary>
                      <div className="app-more-body">
                        <div className="app-more-foot">
                          <span className="hint">Deletes this draft and its history. The job itself is untouched.</span>
                          <form action={deleteOutreach}>
                            <input type="hidden" name="id" value={o.id} />
                            <SubmitButton className="btn btn-sm btn-danger" pendingLabel="Removing…">Remove</SubmitButton>
                          </form>
                        </div>
                      </div>
                    </details>
                  </li>
                );
              })}
            </ul>
          </section>
        )}
      </div>
    </>
  );
}
