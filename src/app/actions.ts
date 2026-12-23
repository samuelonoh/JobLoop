"use server";

import { db, SELF } from "@/lib/db";
import { draftCover, checkCv, answerQuestion, buildCv, draftOutreach, mockInterviewQuestions, critiqueAnswer } from "@/lib/claude";
import { coachReply, tailorCv } from "@/lib/claude";
import { atsReport, atsFeedback, restoreSkills, pruneToolsLine } from "@/lib/ats";
import { extractText, extractContact, extractScreeningAnswers, mergeAnswers, type QA } from "@/lib/parse";

// Upload a résumé file → parsed and stored in your résumé library.
// It is NOT used until you activate it, so nothing is overwritten by surprise.
export async function uploadResume(formData: FormData) {
  const file = formData.get("file") as File | null;
  if (!file || file.size === 0) return;
  const bytes = Buffer.from(await file.arrayBuffer());
  const text = await extractText(file.name, bytes);
  if (!text) throw new Error("Couldn't read any text from that file. Try a PDF, DOCX, or TXT.");
  const label = file.name.replace(/\.[^.]+$/, "").slice(0, 60) || "Résumé";
  const existing = await db.cv.count();
  const cv = await db.cv.create({
    data: { userId: SELF,
      label, text,
      fileName: file.name,
      fileMime: file.type || "application/octet-stream",
      fileData: bytes,
    },
  });
  if (existing === 0) await setActiveCv(cv.id); // first résumé becomes active automatically
  revalidatePath("/profile");
  revalidatePath("/cvs");
}


function readAnswers(raw?: string | null): QA[] {
  try {
    const v = JSON.parse(raw ?? "[]");
    return Array.isArray(v) ? (v as QA[]) : [];
  } catch {
    return [];
  }
}

const isPlaceholder = (v?: string | null) =>
  !v || !v.trim() || v === "Your Name" || v === "you@example.com";

// Make one résumé the active one: it drives matching, tailoring and the ATS check,
// and its contact details fill in any profile fields still left blank.
async function setActiveCv(id: string) {
  const cv = await db.cv.findUnique({ where: { id } });
  if (!cv) return;
  await db.cv.updateMany({ data: { isActive: false } });
  await db.cv.update({ where: { id }, data: { isActive: true } });

  const c = extractContact(cv.text);
  const p = await db.profile.findFirst();
  // Screening answers the résumé can answer outright — fills blanks, keeps your edits.
  const answers = mergeAnswers(readAnswers(p?.answers), extractScreeningAnswers(cv.text));
  await db.profile.upsert({
    where: { userId: SELF },
    update: {
      cvText: cv.text,
      cvReview: "", cvReviewScore: 0, cvReviewedAt: null,
      answers: JSON.stringify(answers),
      ...(isPlaceholder(p?.fullName) && c.name ? { fullName: c.name } : {}),
      ...(isPlaceholder(p?.email) && c.email ? { email: c.email } : {}),
      ...(isPlaceholder(p?.phone) && c.phone ? { phone: c.phone } : {}),
    },
    create: { userId: SELF,
      cvText: cv.text, fullName: c.name, email: c.email, phone: c.phone,
      answers: JSON.stringify(answers),
    },
  });
}

// Remove a résumé from the library. If it was active, the next most recent
// takes over; your profile CV text is left untouched either way.
export async function deleteCvAction(formData: FormData) {
  const id = String(formData.get("id"));
  const cv = await db.cv.findUnique({ where: { id } });
  if (!cv) return;
  await db.cv.delete({ where: { id } });
  if (cv.isActive) {
    const next = await db.cv.findFirst({ orderBy: { createdAt: "desc" } });
    if (next) await setActiveCv(next.id);
  }
  revalidatePath("/profile");
  revalidatePath("/cvs");
  redirect("/profile?saved=removed");
}

export async function activateCv(formData: FormData) {
  await setActiveCv(String(formData.get("id")));
  const from = String(formData.get("from") ?? "/profile");
  revalidatePath("/profile");
  revalidatePath("/cvs");
  redirect(`${from === "/cvs" ? "/cvs" : "/profile"}?saved=default`);
}

// Re-read contact details from the active résumé and overwrite the profile fields.
export async function refillFromCv() {
  const p = await db.profile.findFirst();
  if (!p?.cvText) return;
  const c = extractContact(p.cvText);
  const answers = mergeAnswers(readAnswers(p.answers), extractScreeningAnswers(p.cvText), true);
  await db.profile.update({
    where: { userId: SELF },
    data: {
      answers: JSON.stringify(answers),
      ...(c.name ? { fullName: c.name } : {}),
      ...(c.email ? { email: c.email } : {}),
      ...(c.phone ? { phone: c.phone } : {}),
    },
  });
  revalidatePath("/profile");
  redirect("/profile?saved=refilled");
}

// Upload a résumé TEMPLATE: the layout every tailored résumé is produced in.
// Content always still comes from your résumé — this only sets the arrangement.
export async function uploadTemplate(formData: FormData) {
  const file = formData.get("file") as File | null;
  if (!file || file.size === 0) return;
  const bytes = Buffer.from(await file.arrayBuffer());
  const text = await extractText(file.name, bytes);
  if (!text) throw new Error("Couldn't read any text from that file. Try a PDF, DOCX, or TXT.");
  await db.profile.upsert({
    where: { userId: SELF },
    update: { templateText: text, templateName: file.name, templateMime: file.type || "application/octet-stream", templateData: bytes },
    create: { userId: SELF, templateText: text, templateName: file.name, templateMime: file.type || "application/octet-stream", templateData: bytes },
  });
  revalidatePath("/profile");
  revalidatePath("/tailor");
  redirect("/profile?saved=template");
}

export async function removeTemplate() {
  await db.profile.update({
    where: { userId: SELF },
    data: { templateText: "", templateName: "", templateMime: "", templateData: null },
  });
  revalidatePath("/profile");
  revalidatePath("/tailor");
  redirect("/profile?saved=template-removed");
}

// Upload a cover-letter TEMPLATE: the layout every generated cover letter is
// produced in. As with the résumé template, it supplies arrangement only —
// salutation style, paragraph order, sign-off — never its author's facts.
export async function uploadCoverTemplate(formData: FormData) {
  const file = formData.get("file") as File | null;
  if (!file || file.size === 0) return;
  const bytes = Buffer.from(await file.arrayBuffer());
  const text = await extractText(file.name, bytes);
  if (!text) throw new Error("Couldn't read any text from that file. Try a PDF, DOCX, or TXT.");
  const data = {
    coverTemplateText: text,
    coverTemplateName: file.name,
    coverTemplateMime: file.type || "application/octet-stream",
    coverTemplateData: bytes,
  };
  await db.profile.upsert({ where: { userId: SELF }, update: data, create: { userId: SELF, ...data } });
  revalidatePath("/profile");
  revalidatePath("/tailor");
  redirect("/profile?saved=cover-template");
}

export async function removeCoverTemplate() {
  await db.profile.update({
    where: { userId: SELF },
    data: { coverTemplateText: "", coverTemplateName: "", coverTemplateMime: "", coverTemplateData: null },
  });
  revalidatePath("/profile");
  revalidatePath("/tailor");
  redirect("/profile?saved=cover-template-removed");
}

// Upload a cover-letter sample → stage for review.
export async function uploadCoverSample(formData: FormData) {
  const file = formData.get("file") as File | null;
  if (!file || file.size === 0) return;
  const text = await extractText(file.name, Buffer.from(await file.arrayBuffer()));
  if (!text) throw new Error("Couldn't read any text from that file. Try a PDF, DOCX, or TXT.");
  await db.profile.upsert({ where: { userId: SELF }, update: { coverPending: text }, create: { userId: SELF, coverPending: text } });
  revalidatePath("/profile");
}

export async function confirmCoverSample(formData: FormData) {
  const text = String(formData.get("text") ?? "").trim();
  if (!text) return;
  await db.profile.update({ where: { userId: SELF }, data: { coverSample: text, coverPending: "" } });
  revalidatePath("/profile");
  redirect("/profile?saved=cover");
}

export async function discardCoverSample() {
  await db.profile.update({ where: { userId: SELF }, data: { coverPending: "" } });
  revalidatePath("/profile");
}
import { buildCoachContext } from "@/lib/coach";
import { findCandidates, deriveDomain, cleanDomain, verifyAddress, chooseRecipient } from "@/lib/emailfinder";
import { attachmentOptions, renderAttachment } from "@/lib/attachment";
import { angle as angleOf } from "@/lib/coldmail";
import { planOutreach } from "@/lib/outreach-plan";
import { sendEmail } from "@/lib/mailer";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import type { RawJob } from "@/lib/sources";
import { isOpen, stage } from "@/lib/pipeline";
import { analyseDelivery, fmtSecs } from "@/lib/interview";

/** The loop that holds jobs you applied to outside JobLoop. Fixed id so it
 *  is created once and never duplicated. */
const MANUAL_LOOP_ID = "manual-entries";

// Ask the AI Career Coach a question, grounded in the user's search data.
export async function askCoach(formData: FormData) {
  const question = String(formData.get("question") ?? "").trim();
  if (!question) return;
  const history = await db.coachMessage.findMany({ orderBy: { createdAt: "asc" } });
  await db.coachMessage.create({ data: { userId: SELF, role: "user", content: question } });
  const context = await buildCoachContext();
  const reply = await coachReply(question, context, history.map((m) => ({ role: m.role, content: m.content })));
  await db.coachMessage.create({ data: { userId: SELF, role: "assistant", content: reply } });
  revalidatePath("/coach");
}

export async function clearCoach() {
  await db.coachMessage.deleteMany({});
  revalidatePath("/coach");
}


// Resolve the job (from a match or typed in) and the résumé to work from.
async function resolveTailorInput(formData: FormData) {
  const matchId = String(formData.get("matchId") ?? "") || null;
  let jobTitle = String(formData.get("jobTitle") ?? "").trim();
  let company = String(formData.get("company") ?? "").trim();
  let jd = String(formData.get("jobDescription") ?? "").trim();
  if (matchId) {
    const match = await db.match.findUnique({ where: { id: matchId } });
    if (match) { jobTitle = jobTitle || match.title; company = company || match.company; jd = jd || match.description; }
  }
  const cvId = String(formData.get("cvId") ?? "") || null;
  const sourceCv = cvId
    ? await db.cv.findUnique({ where: { id: cvId } })
    : await db.cv.findFirst({ where: { isActive: true } });
  const profile = await db.profile.findFirst();
  const cvText = sourceCv?.text || profile?.cvText || "";
  return { matchId, jobTitle, company, jd, sourceCv, profile, cvText };
}


// An AI call that fails must say so. A silent return looks identical to
// "nothing happened", which is impossible to debug from the outside.
function aiFailure(e: unknown, backTo = "/tailor"): never {
  const msg = e instanceof Error ? e.message : String(e);
  // A guardrail rejection is a deliberate refusal, not a broken API key, and
  // saying otherwise sends people hunting for the wrong problem.
  const rejected = msg.startsWith("Tailoring rejected");
  console.error(`[jobloop] ${rejected ? "tailoring rejected" : "AI call failed"}:`, msg);
  redirect(`${backTo}?saved=${rejected ? "tailor-rejected" : "ai-failed"}&msg=${encodeURIComponent(msg.slice(0, 240))}`);
}

// Free, no-AI: move capability words out of the skills/tools line and put back
// any skill the writer dropped. Deterministic, so it costs nothing and always
// works — the AI is only needed to WRITE the capability into a bullet.
export async function cleanSkillsList(formData: FormData) {
  const id = String(formData.get("id"));
  const t = await db.tailoring.findUnique({ where: { id } });
  if (!t) return;
  const profile = await db.profile.findFirst();
  const sourceCv = t.cvId ? await db.cv.findUnique({ where: { id: t.cvId } }) : null;
  const cvText = sourceCv?.text || profile?.cvText || "";
  if (!cvText.trim()) return;
  const next = pruneToolsLine(cvText, restoreSkills(cvText, t.resume));
  if (next !== t.resume) await db.tailoring.update({ where: { id }, data: { resume: next } });
  revalidatePath("/tailor");
  redirect(`/tailor?saved=${next !== t.resume ? "skills-cleaned" : "skills-already-clean"}&id=${id}`);
}

// Free, no-AI: score your EXISTING résumé against a job. If it already passes,
// you can apply with the résumé you have and skip generating anything.
export async function checkResumeAgainstJob(formData: FormData) {
  const { matchId, jobTitle, company, jd, sourceCv, cvText } = await resolveTailorInput(formData);
  if (!jd || !cvText.trim()) return;
  // Same rule as tailoring: one card per job. Re-checking refreshes that card.
  const existing = await db.tailoring.findFirst({
    where: matchId ? { matchId } : { matchId: null, jobTitle, company, jobDescription: jd },
    orderBy: { createdAt: "desc" },
  });
  const data = {
    matchId, cvId: sourceCv?.id ?? null, jobTitle, company, jobDescription: jd,
    resume: cvText, cover: "", tailored: false, attempt: 0,
  };
  const row = existing
    ? await db.tailoring.update({ where: { id: existing.id }, data })
    : await db.tailoring.create({ data: { ...data, userId: SELF } });
  revalidatePath("/tailor");
  redirect(`/tailor?saved=checked&id=${row.id}`);
}

// Turn a check-only row into a real tailored résumé + cover.
export async function tailorExisting(formData: FormData) {
  const id = String(formData.get("id"));
  const t = await db.tailoring.findUnique({ where: { id } });
  if (!t || !t.jobDescription.trim()) return;
  const profile = await db.profile.findFirst();
  const sourceCv = t.cvId ? await db.cv.findUnique({ where: { id: t.cvId } }) : null;
  const cvText = sourceCv?.text || profile?.cvText || "";
  if (!cvText.trim()) return;
  const job: RawJob = { jobUrl: "", title: t.jobTitle, company: t.company, location: "", description: t.jobDescription, source: "manual" };
  const [resume, cover] = await Promise.all([
    tailorCv(cvText, t.jobDescription, t.jobTitle, t.company, { template: profile?.templateText }),
    draftCover(cvText, job, profile?.fullName ?? "", profile?.coverSample || undefined, profile?.coverTemplateText || undefined),
  ]).catch(aiFailure);
  await db.tailoring.update({ where: { id }, data: { resume, cover, tailored: true, attempt: 1 } });
  revalidatePath("/tailor");
  redirect(`/tailor?saved=tailored&id=${id}`);
}

// Tailor the resume AND cover letter to one specific job (a match or a pasted JD).
export async function createTailoring(formData: FormData) {
  const matchId = String(formData.get("matchId") ?? "") || null;
  let jobTitle = String(formData.get("jobTitle") ?? "").trim();
  let company = String(formData.get("company") ?? "").trim();
  let jd = String(formData.get("jobDescription") ?? "").trim();

  if (matchId) {
    const match = await db.match.findUnique({ where: { id: matchId } });
    if (match) { jobTitle = jobTitle || match.title; company = company || match.company; jd = jd || match.description; }
  }
  if (!jd) return;

  const profile = await db.profile.findFirst();
  // Which résumé to tailor: the one picked for THIS job, else the default.
  const cvId = String(formData.get("cvId") ?? "") || null;
  const sourceCv = cvId
    ? await db.cv.findUnique({ where: { id: cvId } })
    : await db.cv.findFirst({ where: { isActive: true } });
  const cvText = sourceCv?.text || profile?.cvText || "";
  if (!cvText.trim()) return;
  const job: RawJob = { jobUrl: "", title: jobTitle, company, location: "", description: jd, source: "manual" };

  const [resume, cover] = await Promise.all([
    tailorCv(cvText, jd, jobTitle, company, { template: profile?.templateText }),
    draftCover(cvText, job, profile?.fullName ?? "", profile?.coverSample || undefined, profile?.coverTemplateText || undefined),
  ]).catch(aiFailure);

  // One card per job. Tailoring the same job again replaces what is there
  // rather than stacking another card; re-running is an attempt, not a new
  // document. "Save as variant" is how you keep a copy before replacing it.
  const existing = await db.tailoring.findFirst({
    where: matchId
      ? { matchId }
      : { matchId: null, jobTitle, company, jobDescription: jd },
    orderBy: { createdAt: "desc" },
  });
  const data = { matchId, cvId: sourceCv?.id ?? null, jobTitle, company, jobDescription: jd, resume, cover, tailored: true };
  // Updating an existing row leaves its createdAt untouched, so the page is
  // sent to this row by id rather than relying on "most recent".
  const row = existing
    ? await db.tailoring.update({ where: { id: existing.id }, data: { ...data, attempt: existing.attempt + 1 } })
    : await db.tailoring.create({ data: { ...data, userId: SELF } });
  revalidatePath("/tailor");
  redirect(`/tailor?saved=tailored&id=${row.id}`);
}

// Re-tailor using the ATS report as feedback, so the new attempt closes the
// gaps that made the last one score badly. Keeps the same job + structure.
export async function regenerateTailoring(formData: FormData) {
  const id = String(formData.get("id"));
  const t = await db.tailoring.findUnique({ where: { id } });
  if (!t) return;
  const profile = await db.profile.findFirst();
  const sourceCv = t.cvId ? await db.cv.findUnique({ where: { id: t.cvId } }) : null;
  const cvText = sourceCv?.text || profile?.cvText || "";
  if (!cvText.trim() || !t.jobDescription.trim()) return;

  // Dropped skills are put back mechanically, so the model is never asked to
  // fix something that is already fixed.
  const current = restoreSkills(cvText, t.resume);
  const feedback = atsFeedback(atsReport(current, t.jobDescription, cvText, t.company, profile?.templateText || cvText, t.jobTitle));
  const resume = await tailorCv(cvText, t.jobDescription, t.jobTitle, t.company, { feedback, template: profile?.templateText })
    .catch(aiFailure);
  await db.tailoring.update({ where: { id }, data: { resume, attempt: t.attempt + 1 } });
  revalidatePath("/tailor");
  redirect(`/tailor?saved=regenerated&id=${id}`);
}

// Redraft just the cover letter for this job. Separate from the résumé pass so
// a new cover template, or a letter you simply did not like, can be re-run
// without touching a résumé that already scores well.
export async function regenerateCover(formData: FormData) {
  const id = String(formData.get("id"));
  const t = await db.tailoring.findUnique({ where: { id } });
  if (!t || !t.jobDescription.trim()) return;
  const profile = await db.profile.findFirst();
  const sourceCv = t.cvId ? await db.cv.findUnique({ where: { id: t.cvId } }) : null;
  const cvText = sourceCv?.text || profile?.cvText || "";
  if (!cvText.trim()) return;

  const job: RawJob = {
    jobUrl: "", title: t.jobTitle, company: t.company, location: "",
    description: t.jobDescription, source: "manual",
  };
  const cover = await draftCover(
    cvText, job, profile?.fullName ?? "",
    profile?.coverSample || undefined,
    profile?.coverTemplateText || undefined,
  ).catch(aiFailure);

  await db.tailoring.update({ where: { id }, data: { cover } });
  revalidatePath("/tailor");
  redirect(`/tailor?saved=cover-drafted&id=${id}`);
}

// Save a tailored resume as a reusable CV variant.
export async function saveTailoredCv(formData: FormData) {
  const t = await db.tailoring.findUnique({ where: { id: String(formData.get("id")) } });
  if (!t || !t.resume) return;
  await db.cv.create({ data: { userId: SELF, label: `Tailored — ${t.jobTitle || t.company || "job"}`.slice(0, 60), text: t.resume } });
  revalidatePath("/cvs");
  revalidatePath("/tailor");
  redirect("/tailor?saved=tailor-saved");
}

export async function deleteTailoring(formData: FormData) {
  await db.tailoring.delete({ where: { id: String(formData.get("id")) } });
  revalidatePath("/tailor");
  redirect("/tailor?saved=tailor-deleted");
}

// One question in a session. `category` decides how the answer is judged,
// `seconds` comes from the recorder's clock — without it, pace cannot be
// measured and is left out rather than guessed.
type QItem = {
  q: string;
  category: string;
  a: string;
  seconds: number;
  feedback: string;
  tip: string;
  score: number;
};

// Start a mock interview: AI generates questions from the role/JD + CV.
export async function createInterview(formData: FormData) {
  const matchId = String(formData.get("matchId") ?? "") || null;
  let role = String(formData.get("role") ?? "").trim();
  let company = String(formData.get("company") ?? "").trim();
  let jd = "";
  if (matchId) {
    const match = await db.match.findUnique({ where: { id: matchId } });
    if (match) { role = role || match.title; company = company || match.company; jd = match.description; }
  }
  const profile = await db.profile.findFirst();
  const qs = await mockInterviewQuestions(role, company, jd, profile?.cvText ?? "");
  const questions: QItem[] = qs.map((x) => ({
    q: x.q, category: x.category, a: "", seconds: 0, feedback: "", tip: "", score: 0,
  }));

  const created = await db.interview.create({
    data: { userId: SELF, matchId, role, company, jobDescription: jd, questions: JSON.stringify(questions) },
  });
  redirect(`/interview/${created.id}`);
}

// Answer one question and get AI feedback.
export async function answerInterview(formData: FormData) {
  const id = String(formData.get("id"));
  const index = Number(formData.get("index"));
  const answer = String(formData.get("answer") ?? "").trim();
  // How long it actually took to say, from the recorder. Zero for a typed
  // answer, which is honest: there is no pace to report.
  const seconds = Math.max(0, Math.round(Number(formData.get("seconds") ?? 0) || 0));
  const iv = await db.interview.findUnique({ where: { id } });
  if (!iv || !answer) return;
  const questions: QItem[] = (() => { try { return JSON.parse(iv.questions); } catch { return []; } })();
  if (!questions[index]) return;

  const profile = await db.profile.findFirst();
  // Delivery is measured here, free and instantly, and handed to the model so
  // its feedback is about the substance rather than counting "um" again.
  const d = analyseDelivery(answer, seconds, questions[index].category);
  const measured = [
    `${d.words} words`,
    seconds ? `${fmtSecs(seconds)}` : "",
    d.pace ? `${d.pace} wpm` : "",
    d.fillerCount ? `${d.fillerCount} filler words` : "no filler words",
    d.hasResult ? "states a concrete result" : "states no concrete result",
  ].filter(Boolean).join(", ");

  const c = await critiqueAnswer(questions[index].q, answer, iv.role, profile?.cvText ?? "", measured);
  questions[index] = { ...questions[index], a: answer, seconds, feedback: c.feedback, tip: c.tip, score: c.score };
  await db.interview.update({ where: { id }, data: { questions: JSON.stringify(questions) } });
  revalidatePath(`/interview/${id}`);
}

export async function deleteInterview(formData: FormData) {
  await db.interview.delete({ where: { id: String(formData.get("id")) } });
  redirect("/interview");
}

// Start an outreach: work out where to send it, who to, and what to say.
//
// A name is optional. The old version required one, which made the feature
// unusable — you do not know the recruiter's name, finding them is the job.
export async function createOutreach(formData: FormData) {
  const recipientName = String(formData.get("recipientName") ?? "").trim();
  const angle = String(formData.get("angle") ?? "recruiter");

  // Everything decided before the AI is called lives in planOutreach, so it
  // can be tested without spending a token — which is exactly how the
  // company-only path shipped broken.
  const plan = await planOutreach({
    matchId: String(formData.get("matchId") ?? ""),
    company: String(formData.get("company") ?? ""),
    domain: String(formData.get("domain") ?? ""),
  });
  if (plan.fault) {
    redirect(`/outreach?error=${encodeURIComponent(plan.fault)}`);
  }

  const profile = await db.profile.findFirst();
  const candidates = await findCandidates(plan.domain, recipientName || undefined);
  // Whoever we settled on shapes the note — writing to a Head of Talent is
  // not the same job as writing to a founder.
  //
  // And when the winner is an address JobLoop built rather than a person
  // Hunter found, prove the mailbox exists before the draft commits to it. A
  // bounce costs sender reputation, which costs every later send.
  const picked = await chooseRecipient(candidates);

  // Decide the attachment first: the closing line has to match what is
  // actually being sent, so the drafter is told before it writes.
  const options = angleOf(angle).attach
    ? await attachmentOptions(plan.matchId, profile?.fullName ?? "")
    : [];
  const chosen = options[0];

  const draft = await draftOutreach({
    cvText: profile?.cvText ?? "",
    jobTitle: plan.jobTitle,
    company: plan.company,
    fullName: profile?.fullName ?? "",
    email: profile?.email ?? "",
    phone: profile?.phone ?? "",
    jobDescription: plan.jobDescription,
    recipientName: recipientName || picked.candidate?.name,
    recipientRole: picked.candidate?.position,
    angle,
    attaching: Boolean(chosen),
  });

  const o = await db.outreach.create({
    data: { userId: SELF,
      matchId: plan.matchId,
      company: plan.company,
      jobTitle: plan.jobTitle,
      domain: plan.domain,
      recipientName, angle,
      attachSrc: chosen?.src ?? "", attachId: chosen?.id ?? "",
      // Best first, so the obvious choice is already made — and already
      // checked, when it was a guess rather than a found person.
      recipient: picked.email,
      verifyStatus: picked.verdict?.status ?? "",
      verifyScore: picked.verdict?.score ?? 0,
      verifiedAt: picked.verdict ? new Date() : null,
      verifiedEmail: picked.verdict ? picked.email : "",
      candidates: JSON.stringify(candidates),
      subject: draft.subject, body: draft.body, status: "draft",
      followUpSubject: draft.followUpSubject, followUpBody: draft.followUpBody,
    },
  });
  revalidatePath("/outreach");
  // A domain that Apollo says belongs to somebody else is the one failure the
  // person cannot see for themselves — the draft looks finished and the
  // address looks plausible. Say whose it is, by name, before they send.
  const warn = plan.domainBelongsTo
    ? `${plan.domain} belongs to ${plan.domainBelongsTo}, not ${plan.company}. Correct the domain below and look again before sending.`
    : picked.allBad
      ? `No working address found at ${plan.domain} — ${picked.email} ${picked.verdict?.note?.toLowerCase() ?? "could not be confirmed"}. Find a real contact before sending.`
      : "";
  const flag = `&domain=${plan.domainCertain ? "sure" : "guess"}`;
  redirect(
    `/outreach?saved=outreach-created${flag}${warn ? `&warn=${encodeURIComponent(warn)}` : ""}#out-${o.id}`,
  );
}

/** Look again — after correcting the domain, or adding a name. */
export async function refindOutreach(formData: FormData) {
  const id = String(formData.get("id"));
  const domain = cleanDomain(String(formData.get("domain") ?? ""));
  const recipientName = String(formData.get("recipientName") ?? "").trim();
  if (!domain) return;

  const candidates = await findCandidates(domain, recipientName || undefined);
  await db.outreach.update({
    where: { id },
    data: {
      domain, recipientName,
      candidates: JSON.stringify(candidates),
      // Keep a choice already made; only fill an empty one.
      ...(candidates[0] ? { recipient: candidates[0].email } : {}),
    },
  });
  revalidatePath("/outreach");
  redirect(`/outreach?saved=outreach-refound#out-${id}`);
}

/** Choose which CV goes with the email, or none at all. */
export async function setOutreachAttachment(formData: FormData) {
  const id = String(formData.get("id"));
  const pick = String(formData.get("attach") ?? "");   // "" = send nothing
  const [src = "", attachId = ""] = pick.split(":");
  await db.outreach.update({ where: { id }, data: { attachSrc: src, attachId } });
  revalidatePath("/outreach");
  redirect(`/outreach?saved=outreach-attachment#out-${id}`);
}

/** Check the chosen address actually exists, before spending a send on it. */
export async function verifyOutreachAddress(formData: FormData) {
  const id = String(formData.get("id"));
  const o = await db.outreach.findUnique({ where: { id }, select: { recipient: true } });
  if (!o?.recipient) return;
  const v = await verifyAddress(o.recipient);
  await db.outreach.update({
    where: { id },
    data: {
      verifyStatus: v?.status ?? "unavailable",
      verifyScore: v?.score ?? 0,
      verifiedAt: new Date(),
      verifiedEmail: o.recipient,
    },
  });
  revalidatePath("/outreach");
  redirect(`/outreach?saved=outreach-verified#out-${id}`);
}

/** Record that the follow-up went out — the second touch, not a new email. */
export async function markFollowUpSent(formData: FormData) {
  const id = String(formData.get("id"));
  const o = await db.outreach.update({
    where: { id },
    data: { sendCount: { increment: 1 }, nextActionAt: null, nextAction: "" },
  });
  await noteOnApplication(o.matchId, `Followed up with ${o.recipient || "the company"}`);
  revalidatePath("/outreach");
  revalidatePath("/applications");
  redirect(`/outreach?saved=outreach-followed#out-${id}`);
}

/** Set or clear the reminder to send a second note. */
export async function setOutreachFollowUp(formData: FormData) {
  const id = String(formData.get("id"));
  const when = String(formData.get("nextActionAt") ?? "").trim();
  const what = String(formData.get("nextAction") ?? "").trim();
  await db.outreach.update({
    where: { id },
    data: { nextActionAt: when ? new Date(`${when}T09:00:00`) : null, nextAction: when ? what : "" },
  });
  revalidatePath("/outreach");
  redirect(`/outreach?saved=outreach-followup#out-${id}`);
}

export async function setOutreachRecipient(formData: FormData) {
  const id = String(formData.get("id"));
  await db.outreach.update({ where: { id }, data: { recipient: String(formData.get("recipient") ?? "").trim() } });
  revalidatePath("/outreach");
  redirect(`/outreach?saved=outreach-recipient#out-${id}`);
}

export async function updateOutreach(formData: FormData) {
  const id = String(formData.get("id"));
  await db.outreach.update({
    where: { id },
    data: { subject: String(formData.get("subject") ?? ""), body: String(formData.get("body") ?? "") },
  });
  revalidatePath("/outreach");
  redirect(`/outreach?saved=outreach-saved#out-${id}`);
}

export async function setOutreachStatus(formData: FormData) {
  const id = String(formData.get("id"));
  const status = String(formData.get("status") ?? "draft");
  const o = await db.outreach.update({
    where: { id },
    // Once it is answered or bounced there is nothing left to chase.
    data: { status, ...(status === "replied" || status === "bounced" ? { nextActionAt: null, nextAction: "" } : {}) },
  });
  if (status === "replied") await noteOnApplication(o.matchId, "Recruiter replied to the outreach email");
  if (status === "bounced") await noteOnApplication(o.matchId, `Outreach to ${o.recipient} bounced`);
  revalidatePath("/outreach");
  revalidatePath("/applications");
  redirect(`/outreach?saved=outreach-status#out-${id}`);
}

// Send via SMTP (only on click). Falls back to an error the page surfaces.
export async function sendOutreach(formData: FormData) {
  const id = String(formData.get("id"));
  const o = await db.outreach.findUnique({ where: { id } });
  if (!o || !o.recipient) return;
  // Only the SMTP path can attach anything; a browser compose window cannot.
  const file = o.attachSrc ? await renderAttachment(o.attachSrc, o.attachId) : null;
  await sendEmail(o.recipient, o.subject, o.body, file ? [file] : []);
  await db.outreach.update({
    where: { id },
    data: {
      status: "sent", sentAt: new Date(),
      ...(o.nextActionAt ? {} : { nextActionAt: new Date(Date.now() + 7 * 86_400_000), nextAction: "Follow up — no reply yet" }),
    },
  });
  await noteOnApplication(o.matchId, `Emailed ${o.recipient} about this role`);
  revalidatePath("/outreach");
  revalidatePath("/applications");
  redirect("/outreach?saved=outreach-sent");
}

// Record a send done in your own mail client.
export async function markOutreachSent(formData: FormData) {
  const id = String(formData.get("id"));
  const before = await db.outreach.findUnique({ where: { id }, select: { nextActionAt: true } });
  // Chase once, about a week out, unless you already said when.
  const chase = before?.nextActionAt
    ? {}
    : { nextActionAt: new Date(Date.now() + 7 * 86_400_000), nextAction: "Follow up — no reply yet" };
  const o = await db.outreach.update({
    where: { id },
    data: { status: "sent", sentAt: new Date(), ...chase },
  });
  await noteOnApplication(o.matchId, `Emailed ${o.recipient || "the company"} about this role`);
  revalidatePath("/outreach");
  revalidatePath("/applications");
  redirect("/outreach?saved=outreach-marked");
}

/** Put an outreach on the application's timeline, when the job has one.
 *
 *  Emailing a recruiter about a job you applied to is part of that
 *  application's story; keeping the two in separate tables that never speak
 *  means the history on the Applications page is incomplete. */
async function noteOnApplication(matchId: string | null, detail: string) {
  if (!matchId) return;
  const app = await db.application.findUnique({ where: { matchId }, select: { id: true } });
  if (!app) return;
  await db.$transaction([
    db.applicationEvent.create({ data: { userId: SELF, applicationId: app.id, kind: "note", detail } }),
    db.application.update({ where: { id: app.id }, data: { lastActivityAt: new Date() } }),
  ]);
}

export async function deleteOutreach(formData: FormData) {
  await db.outreach.delete({ where: { id: String(formData.get("id")) } });
  revalidatePath("/outreach");
  redirect("/outreach?saved=outreach-deleted");
}

// AI-build a new CV variant from a source CV (Primary or a variant), optional focus.
export async function buildCvAction(formData: FormData) {
  const sourceId = String(formData.get("sourceId") ?? "") || null;
  const focus = String(formData.get("focus") ?? "").trim();
  const label = String(formData.get("label") ?? "").trim() || "AI-built CV";

  let sourceText = "";
  if (sourceId) {
    const cv = await db.cv.findUnique({ where: { id: sourceId } });
    sourceText = cv?.text ?? "";
  } else {
    sourceText = (await db.profile.findFirst())?.cvText ?? "";
  }
  if (!sourceText.trim()) return;

  const profile = await db.profile.findFirst();
  const built = await buildCv(sourceText, focus || undefined, profile?.templateText || undefined)
    .catch((e) => aiFailure(e, "/cvs"));
  await db.cv.create({ data: { userId: SELF, label, text: built } });
  revalidatePath("/cvs");
  redirect("/cvs?saved=cv-built");
}

// AI-answer a screening question from the CV + saved answers, then store it
// in the saved answers (which power the assisted-apply copy panel).
export async function answerScreeningQuestion(formData: FormData) {
  const question = String(formData.get("question") ?? "").trim();
  if (!question) return;
  const profile = await db.profile.findFirst();
  const saved: { q: string; a: string }[] = (() => {
    try { const v = JSON.parse(profile?.answers ?? "[]"); return Array.isArray(v) ? v : []; } catch { return []; }
  })();

  const answer = await answerQuestion(question, profile?.cvText ?? "", profile?.fullName ?? "", saved);

  // Replace an existing answer to the same question, else append.
  const idx = saved.findIndex((x) => x.q.trim().toLowerCase() === question.toLowerCase());
  if (idx >= 0) saved[idx] = { q: question, a: answer };
  else saved.push({ q: question, a: answer });

  await db.profile.upsert({
    where: { userId: SELF },
    update: { answers: JSON.stringify(saved) },
    create: { userId: SELF, answers: JSON.stringify(saved) },
  });
  revalidatePath("/profile");
  redirect("/profile?saved=answer");
}

// Run an AI review of a CV (Primary from Profile, or a variant by cvId).
export async function checkCvAction(formData: FormData) {
  const cvId = String(formData.get("cvId") ?? "") || null;
  let text = "";
  if (cvId) {
    const cv = await db.cv.findUnique({ where: { id: cvId } });
    text = cv?.text ?? "";
  } else {
    const profile = await db.profile.findFirst();
    text = profile?.cvText ?? "";
  }
  if (!text.trim()) return;

  const review = await checkCv(text);
  const json = JSON.stringify(review);
  if (cvId) {
    await db.cv.update({ where: { id: cvId }, data: { review: json, reviewScore: review.score, reviewedAt: new Date() } });
  } else {
    await db.profile.upsert({
      where: { userId: SELF },
      update: { cvReview: json, cvReviewScore: review.score, cvReviewedAt: new Date() },
      create: { userId: SELF, cvReview: json, cvReviewScore: review.score, cvReviewedAt: new Date() },
    });
  }
  revalidatePath("/cvs");
  redirect("/cvs?saved=cv-checked");
}

// Set a match's pipeline status.
export async function setMatchStatus(formData: FormData) {
  const id = String(formData.get("id"));
  const status = String(formData.get("status"));
  await db.match.update({ where: { id }, data: { status } });
  revalidatePath("/matches");
}

// Generate a tailored cover letter for a match, store it on its Application.
// Uses the selected CV variant (cvId) or the Primary CV from Profile.
export async function generateCover(formData: FormData) {
  const matchId = String(formData.get("id"));
  const cvId = String(formData.get("cvId") ?? "") || null;
  const match = await db.match.findUnique({ where: { id: matchId } });
  if (!match) return;
  const profile = await db.profile.findFirst();

  const cv = cvId ? await db.cv.findUnique({ where: { id: cvId } }) : null;
  const cvText = cv?.text ?? profile?.cvText ?? "";

  const job: RawJob = {
    jobUrl: match.jobUrl,
    title: match.title,
    company: match.company,
    location: match.location,
    description: match.description,
    source: match.source,
  };
  const cover = await draftCover(cvText, job, profile?.fullName ?? "", profile?.coverSample || undefined, profile?.coverTemplateText || undefined);

  await db.application.upsert({
    where: { matchId },
    update: { coverText: cover, cvId },
    create: { userId: SELF, matchId, coverText: cover, cvId, method: "assisted", result: "pending" },
  });
  if (match.status === "new") {
    await db.match.update({ where: { id: matchId }, data: { status: "shortlisted" } });
  }
  revalidatePath("/matches");
  revalidatePath("/applications");
}

// Save the single Profile row (CV + screening answers).
// Answers come in as one "question :: answer" per line; stored as JSON [{q,a}].
export async function saveProfile(formData: FormData) {
  const fullName = String(formData.get("fullName") ?? "").trim();
  const email = String(formData.get("email") ?? "").trim();
  const cvText = String(formData.get("cvText") ?? "");
  const answers = String(formData.get("answers") ?? "")
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      const i = line.indexOf("::");
      if (i === -1) return { q: line, a: "" };
      return { q: line.slice(0, i).trim(), a: line.slice(i + 2).trim() };
    });

  const excludeCompanies = String(formData.get("excludeCompanies") ?? "");
  const phone = String(formData.get("phone") ?? "").trim();

  await db.profile.upsert({
    where: { userId: SELF },
    update: { fullName, email, phone, cvText, answers: JSON.stringify(answers), excludeCompanies },
    create: { userId: SELF, fullName, email, phone, cvText, answers: JSON.stringify(answers), excludeCompanies },
  });
  // Keep the active résumé record in step with edits made here.
  const active = await db.cv.findFirst({ where: { isActive: true } });
  if (active && cvText.trim() && cvText !== active.text) {
    await db.cv.update({ where: { id: active.id }, data: { text: cvText } });
  }
  revalidatePath("/profile");
  revalidatePath("/cvs");
  redirect("/profile?saved=profile");
}

// Update an application's outcome.
/** Move an application to a new stage, and remember that it moved.
 *
 *  The stage alone loses the story — "rejected" tells you nothing about the
 *  two interviews before it — so every change writes a line of history. */
export async function setResult(formData: FormData) {
  const id = String(formData.get("id"));
  const result = String(formData.get("result"));
  const current = await db.application.findUnique({ where: { id }, select: { result: true } });
  if (!current || current.result === result) return;

  await db.$transaction([
    db.application.update({
      where: { id },
      data: {
        result,
        lastActivityAt: new Date(),
        // A closed application has nothing left to chase.
        ...(isOpen(result) ? {} : { nextActionAt: null, nextAction: "" }),
      },
    }),
    db.applicationEvent.create({
      data: { userId: SELF, applicationId: id, kind: "stage", detail: `${stage(current.result).l} → ${stage(result).l}` },
    }),
  ]);
  revalidatePath("/applications");
  revalidatePath("/insights");
  revalidatePath("/");
}

/** Record that you applied to a job JobLoop already found.
 *
 *  Until now an Application only existed as a side effect of generating a
 *  cover letter, so applying anywhere else left no trace and the tracker
 *  stayed empty. */
export async function logApplication(formData: FormData) {
  const matchId = String(formData.get("matchId"));
  if (!matchId) return;
  const cvId = String(formData.get("cvId") ?? "") || null;
  const notes = String(formData.get("notes") ?? "").trim();
  const when = String(formData.get("appliedAt") ?? "").trim();
  // A date typed as YYYY-MM-DD is midnight UTC; keep the time of day when
  // today is meant, so "applied 10 minutes ago" does not read as yesterday.
  const appliedAt = when ? new Date(`${when}T12:00:00`) : new Date();

  const app = await db.application.upsert({
    where: { matchId },
    update: { cvId, appliedAt, lastActivityAt: new Date(), ...(notes ? { notes } : {}) },
    create: { userId: SELF, matchId, cvId, appliedAt, notes, method: "manual", result: "applied", lastActivityAt: new Date() },
  });
  await db.applicationEvent.create({
    data: { userId: SELF, applicationId: app.id, kind: "applied", detail: "Application sent", at: appliedAt },
  });
  await db.match.update({ where: { id: matchId }, data: { status: "applied" } });
  revalidatePath("/applications");
  revalidatePath("/matches");
  revalidatePath("/");
  redirect("/applications?saved=logged");
}

/** Record a job you applied to somewhere else entirely.
 *
 *  Half of anyone's applications come from places a loop never searched. If
 *  those cannot be tracked here, the numbers on this page are a fiction, so
 *  the job is stored under a loop kept for exactly this. */
export async function logExternalApplication(formData: FormData) {
  const title = String(formData.get("title") ?? "").trim();
  if (!title) return;
  const company = String(formData.get("company") ?? "").trim();
  const jobUrl = String(formData.get("jobUrl") ?? "").trim();
  const location = String(formData.get("location") ?? "").trim();
  const notes = String(formData.get("notes") ?? "").trim();
  const cvId = String(formData.get("cvId") ?? "") || null;
  const when = String(formData.get("appliedAt") ?? "").trim();
  const appliedAt = when ? new Date(`${when}T12:00:00`) : new Date();

  const loop = await db.loop.upsert({
    where: { id: MANUAL_LOOP_ID },
    update: {},
    create: { userId: SELF,
      id: MANUAL_LOOP_ID,
      title: "Added by hand",
      keywords: "",
      active: false,       // never searches; it only holds these rows
      schedule: "manual",
    },
  });

  const match = await db.match.create({
    data: { userId: SELF,
      loopId: loop.id,
      // Match is unique on (loopId, jobUrl); a job with no link still needs one.
      jobUrl: jobUrl || `manual:${Date.now()}`,
      title, company, location,
      source: "added by hand",
      status: "applied",
      score: 0,
    },
  });

  const app = await db.application.create({
    data: { userId: SELF, matchId: match.id, cvId, appliedAt, notes, method: "manual", result: "applied", lastActivityAt: new Date() },
  });
  await db.applicationEvent.create({
    data: { userId: SELF, applicationId: app.id, kind: "applied", detail: "Application sent", at: appliedAt },
  });
  revalidatePath("/applications");
  revalidatePath("/");
  redirect("/applications?saved=logged");
}

/** Add a dated note — a recruiter's name, what was asked, what was promised. */
export async function addApplicationNote(formData: FormData) {
  const id = String(formData.get("id"));
  const detail = String(formData.get("detail") ?? "").trim();
  if (!detail) return;
  await db.$transaction([
    db.applicationEvent.create({ data: { userId: SELF, applicationId: id, kind: "note", detail } }),
    db.application.update({ where: { id }, data: { lastActivityAt: new Date() } }),
  ]);
  revalidatePath("/applications");
}

/** Set, move or clear the reminder to chase this one. */
export async function setFollowUp(formData: FormData) {
  const id = String(formData.get("id"));
  const when = String(formData.get("nextActionAt") ?? "").trim();
  const what = String(formData.get("nextAction") ?? "").trim();
  await db.application.update({
    where: { id },
    data: { nextActionAt: when ? new Date(`${when}T09:00:00`) : null, nextAction: when ? what : "" },
  });
  if (when) {
    await db.applicationEvent.create({
      data: { userId: SELF, applicationId: id, kind: "followup", detail: what ? `Follow up: ${what}` : "Follow-up set" },
    });
  }
  revalidatePath("/applications");
}

/** Mark a follow-up done without changing the stage — you chased, no answer yet. */
export async function clearFollowUp(formData: FormData) {
  const id = String(formData.get("id"));
  await db.$transaction([
    db.application.update({ where: { id }, data: { nextActionAt: null, nextAction: "", lastActivityAt: new Date() } }),
    db.applicationEvent.create({ data: { userId: SELF, applicationId: id, kind: "followup", detail: "Followed up" } }),
  ]);
  revalidatePath("/applications");
}

export async function deleteApplication(formData: FormData) {
  const id = String(formData.get("id"));
  const app = await db.application.findUnique({ where: { id }, select: { matchId: true } });
  await db.application.delete({ where: { id } });
  // The job itself stays on Matches, back where it was before you applied.
  if (app) await db.match.update({ where: { id: app.matchId }, data: { status: "shortlisted" } });
  revalidatePath("/applications");
  revalidatePath("/matches");
  redirect("/applications?saved=deleted");
}
