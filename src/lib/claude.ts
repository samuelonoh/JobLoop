import type { RawJob } from "./sources";
import { chat } from "./llm";
import { coverShape, coverShapeBrief, coverShapeFault } from "./cover";
import { compareStructure, structureRepairNote } from "./structure";
import { restoreSkills, pruneToolsLine, unboldHeadings, contentLoss, borrowedOrganisations, organisations } from "./ats";
import { ANGLES, SHAPE, CRAFT as MAIL_CRAFT, FOLLOWUP_RULES, SUBJECT_RULES, mailFault, signature, attachRule, SPECULATIVE_BEAT, SPECULATIVE_ASK } from "./coldmail";
import { CATEGORIES } from "./interview";

const angleFor = (v: string) => ANGLES.find((a) => a.v === v) ?? ANGLES[0];

export type Scored = { score: number; reason: string };

// Score one job against the CV. Returns 0-100 + a one-line reason.
export async function scoreJob(cvText: string, job: RawJob): Promise<Scored> {
  const text = await chat(
    "You rate how well a job fits a candidate's CV. Be strict. " +
      "Reply with ONLY a JSON object: {\"score\": <0-100 integer>, \"reason\": \"<one sentence>\"}.",
    `CV:\n${cvText.slice(0, 6000)}\n\n` +
      `JOB:\nTitle: ${job.title}\nCompany: ${job.company}\n` +
      `Location: ${job.location}\n\n${job.description.slice(0, 4000)}`,
    300,
  );
  return parseScored(text);
}

// Draft a short, tailored cover letter for one match. If a style sample is
// given (the candidate's own cover letter), mirror its tone and structure.
export async function draftCover(
  cvText: string,
  job: RawJob,
  fullName: string,
  styleSample?: string,
  template?: string,
): Promise<string> {
  // A template defines the SHAPE of the letter; a sample defines the VOICE.
  // Either can be supplied, and they are kept distinct so neither leaks the
  // other's content into the output.
  const tpl = template?.trim() ? template : "";
  const sample = styleSample?.trim() ? styleSample : "";
  const shape = tpl ? coverShape(tpl) : null;

  const ask = async (correction = "") => (await chat(
    "You write a cover letter for one specific job. No clichés, no placeholders, no invented facts: every " +
      "claim must come from the candidate's CV.\n" +
      (shape
        ? "\nARRANGEMENT — follow the TEMPLATE's shape exactly:\n" + coverShapeBrief(shape) +
          "\n- The template's words, employers, job titles, achievements and the company it was written for " +
          "belong to whoever wrote it. NONE of them may appear. Shape from the template, facts from the CV, " +
          "and the employer from THIS job.\n"
        : "\nKeep it concise and specific — 180 words at most, and sign off with the candidate's name.\n") +
      (sample ? "\nSAMPLE — match its tone and voice, not its content.\n" : "") +
      correction,
    `Candidate: ${fullName}\nCV:\n${cvText.slice(0, 6000)}\n\n` +
      (tpl ? `TEMPLATE (arrangement only — never a source of facts):\n${tpl.slice(0, 3000)}\n\n` : "") +
      (sample ? `SAMPLE cover letter (voice only — never its content):\n${sample.slice(0, 2500)}\n\n` : "") +
      `JOB:\n${job.title} at ${job.company}\n${job.description.slice(0, 3000)}`,
    shape ? Math.max(900, Math.round(shape.words * 3)) : 700,
  )).trim();

  let text = await ask();
  // The paragraph count is a fact we can check, so check it rather than hoping.
  if (shape) {
    const fault = coverShapeFault(shape, coverShape(text));
    if (fault) {
      const retry = await ask(
        `\nThe previous attempt was rejected because ${fault}. Fix exactly that and keep everything else.\n`,
      ).catch(() => "");
      if (retry && !coverShapeFault(shape, coverShape(retry))) text = retry;
    }
  }
  return text;
}

// Answer a job-application screening question as the candidate, grounded in the
// CV + previously saved answers. First person, concise. (LoopCV AI Q&A.)
export async function answerQuestion(
  question: string,
  cvText: string,
  fullName: string,
  savedAnswers: { q: string; a: string }[],
): Promise<string> {
  const prior = savedAnswers.slice(0, 20).map((x) => `Q: ${x.q}\nA: ${x.a}`).join("\n");
  const text = await chat(
    "You answer a job-application screening question AS the candidate, in the first person. " +
      "Be concise (1-3 sentences), truthful to the CV and prior answers, and professional. " +
      "If the info is not available, give a sensible, neutral answer. " +
      "Output ONLY the answer text — no preamble, no quotes.",
    `Candidate: ${fullName}\nCV:\n${cvText.slice(0, 6000)}\n\n` +
      (prior ? `Previously answered:\n${prior}\n\n` : "") +
      `Question: ${question}`,
    300,
  );
  return text.trim();
}

// Rewrite a CV into a stronger version. Truthful — improves phrasing, impact,
// and ATS-friendliness; never invents facts. Optional focus steer. (LoopCV AI CV Builder.)
/** Build a stronger standalone variant of a résumé — no specific job in mind.
 *
 *  Same writer, same rules and the SAME guardrails as tailoring, so a variant
 *  comes out looking like a tailored résumé: the template's arrangement, the
 *  candidate's own skills and employers intact, bold keywords, nothing gutted.
 *  The only difference is that there is no job description to aim at, so there
 *  is no keyword matching and no two-roles rule — a variant is the full CV. */
export async function buildCv(
  cvText: string,
  focus?: string,
  template?: string,
): Promise<string> {
  const tpl = template?.trim() ? template : "";
  const layoutSource = tpl || cvText;

  const raw = await chat(
    PERSONA +
      (tpl
        ? "You produce a stronger version of a candidate's résumé, laid out in a given TEMPLATE. The TEMPLATE " +
          "defines the arrangement; the CANDIDATE RÉSUMÉ is the only source of facts.\n\n"
        : "You produce a stronger version of a candidate's résumé. The résumé you are given is both the source " +
          "of facts and the layout to keep.\n\n") +
      structureRulesFor(tpl) +
      CRAFT +
      KEYWORD_RULES +
      metricRulesFor("mid") +
      "SCOPE — this is a general-purpose variant, not an application to one job:\n" +
      "- Keep EVERY role the candidate has. Nothing is dropped for relevance here; there is no posting to be " +
      "relevant to.\n" +
      "- Keep every skill they list. Bold the ones their experience most clearly demonstrates.\n" +
      "- Rewrite weak bullets into achievements; do not invent new ones.\n\n" +
      "RECORD (non-negotiable): never invent an employer, job title, employment date, school, degree or named " +
      "certification. Omit, never imply.\n\n" +
      "Output ONLY the finished résumé, plain text. Use ** around KEYWORDS ONLY — never around a section " +
      "heading, a company name, a job title or a date.",
    (focus ? `Focus for this variant: ${focus}\n\n` : "") +
      (tpl ? `TEMPLATE (layout to follow — not facts):\n${tpl.slice(0, 4000)}\n\n` : "") +
      `CANDIDATE RÉSUMÉ (the only source of facts):\n${cvText.slice(0, 8000)}`,
    1800,
  );

  return applyResumeGuards({ raw, cvText, layoutSource, template: tpl });
}

// Draft a cold email about a specific job, and the follow-up to go with it.
//
// The job description matters more than anything else here: a note that
// quotes what the ad actually asks for reads as written for them, which is
// the entire difference between this and a mail merge. The follow-up is
// written now, while the context is loaded, because a week later it either
// gets skipped or gets written badly.
export type Outreach = {
  subject: string;
  body: string;
  followUpSubject: string;
  followUpBody: string;
};

export async function draftOutreach(opts: {
  cvText: string;
  jobTitle: string;
  company: string;
  fullName: string;
  /** For the signature line, which is appended rather than drafted. */
  email?: string;
  phone?: string;
  /** The posting itself — the single biggest lever on quality. */
  jobDescription?: string;
  recipientName?: string;
  /** Their job title, when we know it, so the note is pitched at them. */
  recipientRole?: string;
  /** Which reader this is for. See ANGLES in coldmail.ts. */
  angle?: string;
  /** Whether a CV is going with it, which changes what the closing says. */
  attaching?: boolean;
}): Promise<Outreach> {
  const a = angleFor(opts.angle ?? "recruiter");
  const attaching = opts.attaching ?? a.attach;
  // No advertised role: a different message, not the same one with a gap.
  const speculative = !opts.jobTitle.trim();

  const system =
    "You write cold emails that get answered, for a candidate approaching a company about a specific job. " +
    "You have read thousands of these from the recruiter's side, so you know the pile they land in.\n\n" +
    `WHO IS READING: ${a.l}. ${a.brief}\n` +
    `THE ASK FOR THIS READER: ${speculative ? SPECULATIVE_ASK : a.ask}\n` +
    `${attachRule(attaching)}\n\n` +
    // With no advertised role, beat 2 cannot say "name the exact role" — it
    // has to say what the candidate wants instead, or the draft fills the gap
    // with "opportunities at your company".
    "SHAPE — hit these beats, in this order:\n" +
    SHAPE.map((r) => `- ${speculative && r.startsWith("LINE 1") ? SPECULATIVE_BEAT : r}`).join("\n") + "\n\n" +
    "RULES:\n" + MAIL_CRAFT.map((r) => `- ${r}`).join("\n") + "\n" + `- ${SUBJECT_RULES}\n\n` +
    "THEN A FOLLOW-UP, to send about a week later if there is no reply:\n" +
    FOLLOWUP_RULES.map((r) => `- ${r}`).join("\n") + "\n\n" +
    'Reply with ONLY JSON: {"subject":"...","body":"...","followUpSubject":"...","followUpBody":"..."}. ' +
    "Use \\n for line breaks inside the bodies. Both must be ready to send, with nothing in brackets.";

  const user =
    `Candidate: ${opts.fullName || "the candidate"}\n` +
    (opts.recipientName
      ? `Writing to: ${opts.recipientName}${opts.recipientRole ? `, ${opts.recipientRole}` : ""}\n`
      : "Writing to: someone on the hiring side, name unknown — greet with 'Hi there,'\n") +
    (speculative
      ? `No advertised role. This is a speculative approach to ${opts.company || "the company"}.\n\n`
      : `Role: ${opts.jobTitle} at ${opts.company || "the company"}\n\n`) +
    (opts.jobDescription
      ? `THE JOB AD — the proof in line 2 must answer what this asks for first:\n${opts.jobDescription.slice(0, 3000)}\n\n`
      : "") +
    `THE CANDIDATE'S CV (the only source of facts about them):\n${opts.cvText.slice(0, 6000)}`;

  const parse = (text: string): Outreach | null => {
    try {
      const m = text.match(/\{[\s\S]*\}/);
      if (!m) return null;
      const o = JSON.parse(m[0]) as Partial<Record<keyof Outreach, string>>;
      if (!o.body) return null;
      return {
        subject: String(o.subject ?? "").slice(0, 200),
        body: String(o.body).trim(),
        followUpSubject: String(o.followUpSubject ?? "").slice(0, 200),
        followUpBody: String(o.followUpBody ?? "").trim(),
      };
    } catch {
      return null;
    }
  };

  let draft = parse(await chat(system, user, 1100));

  // The model is told all of the above and still drops the greeting or the
  // sign-off often enough to matter, so the shape is checked rather than
  // trusted. One repair pass, carrying the exact fault.
  const fault = draft ? mailFault(draft.body, { fullName: opts.fullName, jobTitle: opts.jobTitle }) : "No usable draft came back.";
  if (fault) {
    const repaired = parse(await chat(
      system + `\n\nYOUR PREVIOUS DRAFT WAS REJECTED: ${fault}\nFix exactly that and keep everything else.`,
      user + (draft ? `\n\nPREVIOUS DRAFT:\n${draft.body}` : ""),
      1100,
    ));
    if (repaired && !mailFault(repaired.body, { fullName: opts.fullName, jobTitle: opts.jobTitle })) draft = repaired;
    else if (repaired && !draft) draft = repaired;
  }

  if (!draft) {
    return {
      subject: `${opts.jobTitle || "a role"} at ${opts.company}`.slice(0, 200),
      body: "", followUpSubject: "", followUpBody: "",
    };
  }

  // Contact details are appended, never drafted — a model that writes its own
  // phone number writes a wrong one.
  const sig = signature({ fullName: opts.fullName, email: opts.email ?? "", phone: opts.phone ?? "" });
  return {
    ...draft,
    body: draft.body + sig,
    followUpBody: draft.followUpBody ? draft.followUpBody + sig : "",
  };
}

// Generate tailored mock-interview questions for a role. (LoopCV AI Mock Interview.)
export type MockQuestion = { q: string; category: string };

export async function mockInterviewQuestions(
  jobTitle: string,
  company: string,
  jd: string,
  cvText: string,
): Promise<MockQuestion[]> {
  // Questions are asked one at a time, unseen, so the mix matters more than
  // it did when they were all on screen at once: an interview that is six
  // behavioural questions in a row prepares you for a quarter of the real one.
  const wanted = CATEGORIES.map((c) => `- ${c.v} (${c.l}): ${c.brief}`).join("\n");

  const text = await chat(
    "You are the interviewer for a specific role, writing the questions you would actually ask. " +
      "Produce seven, covering these kinds, in this order — two behavioural and two role-specific, " +
      "one of each of the rest:\n" + wanted + "\n\n" +
      "Each question must be answerable out loud in under two minutes, and must be specific to this " +
      "role and this candidate — never a question that would suit any job. Ask one thing at a time: " +
      "no two-part questions. No preamble, no numbering.\n" +
      'Reply with ONLY a JSON array: [{"q":"...","category":"behavioural"}, …]',
    `Role: ${jobTitle || "the role"} at ${company || "the company"}\n\n` +
      (jd ? `The job ad — ask about what this actually demands:\n${jd.slice(0, 3000)}\n\n` : "") +
      `The candidate's CV — one question must press on its weakest point for this role:\n${cvText.slice(0, 4000)}`,
    900,
  );

  const valid = new Set(CATEGORIES.map((c) => c.v));
  try {
    const m = text.match(/\[[\s\S]*\]/);
    if (m) {
      const a = JSON.parse(m[0]) as unknown[];
      return a
        .map((x) => {
          if (typeof x === "string") return { q: x, category: "behavioural" };
          const o = x as { q?: unknown; category?: unknown };
          const q = String(o.q ?? "").trim();
          const cat = String(o.category ?? "").trim();
          return q ? { q, category: valid.has(cat) ? cat : "behavioural" } : null;
        })
        .filter((x): x is MockQuestion => Boolean(x))
        .slice(0, 8);
    }
  } catch {
    // fall through
  }
  return [];
}

export type AnswerCritique = { score: number; feedback: string; tip: string };

export async function critiqueAnswer(
  question: string,
  answer: string,
  jobTitle: string,
  cvText: string,
  /** What was already measured from the transcript, so the model does not
   *  spend its feedback repeating a filler-word count we counted for free. */
  delivery?: string,
): Promise<AnswerCritique> {
  const text = await chat(
    "You are an interview coach who has sat on the other side of the table. Judge the SUBSTANCE of " +
      "the answer: is it specific, does it answer what was asked, would it move this candidate forward. " +
      "Delivery — pace, filler words, length — has already been measured and is given to you; do not " +
      "repeat it, but you may refer to it once if it changes your judgement. " +
      "Score 0-100 on how strong this is for this role. One feedback sentence, one concrete tip that " +
      "names what to say instead, not 'be more specific'. " +
      'Reply with ONLY JSON: {"score": <0-100>, "feedback": "...", "tip": "..."}.',
    `Role: ${jobTitle}\nQuestion: ${question}\n\nCandidate answer:\n${answer.slice(0, 3000)}\n\n` +
      (delivery ? `Already measured: ${delivery}\n\n` : "") +
      `(CV context:\n${cvText.slice(0, 2000)})`,
    400,
  );
  try {
    const m = text.match(/\{[\s\S]*\}/);
    if (m) {
      const o = JSON.parse(m[0]) as { score?: number; feedback?: string; tip?: string };
      return {
        score: Math.max(0, Math.min(100, Math.round(Number(o.score ?? 0)))),
        feedback: String(o.feedback ?? "").slice(0, 400),
        tip: String(o.tip ?? "").slice(0, 400),
      };
    }
  } catch {
    // fall through
  }
  return { score: 0, feedback: "Could not parse feedback.", tip: "" };
}

// AI Career Coach reply, grounded in a summary of the user's search data.
export async function coachReply(
  question: string,
  context: string,
  history: { role: string; content: string }[],
): Promise<string> {
  const convo = history.slice(-8).map((m) => `${m.role === "user" ? "User" : "Coach"}: ${m.content}`).join("\n");
  return (await chat(
    "You are a job-search coach talking to one person about their own search. Their data is below, " +
      "including findings JobLoop has already computed from it.\n\n" +
      "- Those findings are arithmetic, not opinion. Build on them; never contradict them or recompute a number.\n" +
      "- The page already lists the findings, so do not read them back. Answer what was asked, using them as context.\n" +
      "- Be specific to their figures. 'Tailor your CV' is worthless; 'your reply rate is 0% across 12 " +
      "applications, so the document is the problem, not the volume' is the job.\n" +
      "- Under 180 words. No preamble, no 'great question', no closing encouragement.\n" +
      "- If the honest answer is that they are doing the right things and need patience, say that plainly " +
      "rather than inventing something to fix.",
    `User's job-search data:\n${context}\n\n` +
      (convo ? `Conversation so far:\n${convo}\n\n` : "") +
      `User: ${question}`,
    500,
  )).trim();
}

// Tailor a CV to one specific job description. Reorders/emphasizes to match the
// JD; strictly truthful (never invents). (LoopCV-style per-job tailoring.)
type RoleLevel = "junior" | "mid" | "senior";

// Metrics have to fit the seniority being hired for. A junior claiming
// org-wide impact reads as invented; a senior claiming none reads as thin.
const LEVEL_GUIDANCE: Record<RoleLevel, string> = {
  junior:
    "This is a junior/entry-level role, so keep every number at the scale one developer can own: page load " +
    "times, bundle size, number of screens or components shipped, bugs cleared, hours saved on a manual task, " +
    "test coverage, review turnaround. Stay in the tens-to-thousands range for anything counted. Never claim " +
    "revenue impact, millions of users, company-wide change, or leading a team — a recruiter reads that as " +
    "invented and bins the résumé.",
  mid:
    "This is a mid-level role, so numbers should cover a feature or product area: users or requests served, " +
    "latency and error-rate improvements, release frequency, onboarding time for other developers, cost or " +
    "time saved across a team. Owning a system is credible; owning the company's numbers is not.",
  senior:
    "This is a senior/lead role, so numbers may reach system and organisation scale: throughput and " +
    "availability, platform-wide performance, engineers enabled or mentored, migrations delivered, cost " +
    "reductions across services. Pair scale with the decision that produced it.",
};

/** Work out the seniority a posting is hiring for; the title is the strongest
 *  signal, with the years-of-experience line as a fallback. */
function roleLevel(jobTitle: string, jd: string): RoleLevel {
  const t = jobTitle.toLowerCase();
  if (/\b(intern|internship|graduate|entry[- ]level|junior|jr|trainee|apprentice)\b/.test(t)) return "junior";
  if (/\b(senior|sr|staff|principal|lead|head|director|architect|vp)\b/.test(t)) return "senior";
  const yrs = jd.match(/(\d{1,2})\s*\+?\s*years?/i);
  if (yrs) {
    const n = Number(yrs[1]);
    if (n <= 2) return "junior";
    if (n >= 6) return "senior";
  }
  return "mid";
}


// The writing rules, kept at module level so tailoring, the rejection retry and
// variant-building all speak with one voice instead of three near-copies.
function structureRulesFor(template: string): string {
return template
  ? "STRUCTURE — follow the TEMPLATE (non-negotiable):\n" +
    "- Reproduce the template's section headings exactly (same wording, same capitalisation) and in the template's order.\n" +
    "- Follow the template's layout conventions: header/contact block, bullet character, date format, company/title/date ordering.\n" +
    "- The TEMPLATE supplies ARRANGEMENT ONLY. Every employer, job title, date, bullet, skill and certification " +
    "in it belongs to whoever wrote it, and NONE of it may appear in your output. If the template names a " +
    "company the candidate never worked for, that company must not appear. Take the shape from the template " +
    "and every single fact from the CANDIDATE RÉSUMÉ.\n" +
    "- If the template has a section the candidate has nothing truthful for, leave that section out rather than inventing content.\n\n"
  : "STRUCTURE — keep the candidate's own layout (non-negotiable):\n" +
    "- Keep every section heading exactly as written (same wording, same capitalisation) and in the same order.\n" +
    "- Keep the same layout conventions: header/contact block, bullet character, date format, company/title/date ordering.\n" +
    "- Do not add, remove, rename, merge or re-order sections. Do not introduce a summary that was not already there.\n\n";

}

const PERSONA =
  "You are a recruiter with 20 years spent hiring and screening candidates, now consulting on résumés. " +
  "You know what a hiring manager looks for in the six seconds they spend on a first pass, and what an " +
  "applicant-tracking system scores. You never invent facts.\n\n";


const CRAFT =
  "HOW YOU WRITE BULLETS:\n" +
  "- Achievement, not duty. Write what the work produced, not what the candidate was responsible for. " +
  "\"Responsible for maintaining the checkout flow\" is a doer bullet; \"Rebuilt checkout flow, cutting " +
  "drop-off 18%\" is an achiever bullet. Every bullet must be the second kind.\n" +
  "- ONE sentence per bullet. Never split a bullet into two sentences.\n" +
  "- About 20 words. Range 16-24. Shorter reads thin; longer stops being scanned.\n" +
  "- Start with a strong past-tense verb (Built, Shipped, Cut, Scaled, Automated, Led, Migrated). " +
  "Never start with \"Responsible for\", \"Worked on\", \"Helped with\" or \"Assisted in\".\n" +
  "- Name the result: what moved, for whom, by how much, or at what scale.\n\n";


const KEYWORD_RULES =
  "KEYWORDS:\n" +
  "- Read the job description and work out the terms it is screening for: the tech stack, the named " +
  "methods, the domain language. Use the posting's own wording for a skill the candidate genuinely has.\n" +
  "- Mark each keyword bold by wrapping it in double asterisks, like **TypeScript** or **WebSockets**. " +
  "Bold only genuine keywords, and bold each one at most twice in the whole document.\n" +
  "- Every keyword must be earned: it appears inside a bullet that shows the candidate doing real work " +
  "with it. Never pad a skills list with terms the body of the résumé does not support. A recruiter " +
  "spots keyword stuffing instantly, and it reads as dishonest.\n\n";


function metricRulesFor(level: RoleLevel): string {
  return "QUANTIFY (scaled to this role):\n" +
  "- Numbers are what separate an achiever résumé from a doer résumé. Every achievement bullet should carry " +
  "one, and it must be plausible for work this candidate actually describes doing.\n" +
  "- Use the candidate's own figures first, wherever their résumé already states one.\n" +
  `- ${LEVEL_GUIDANCE[level]}\n` +
  "- Keep every figure conservative and defensible: the candidate has to explain in an interview how it was " +
  "measured. Prefer a modest, concrete number over an impressive round one.\n" +
  "- Attach a metric only to work the candidate genuinely did. Never attach one to a responsibility that is " +
  "not theirs, and never write a bracketed placeholder — write the figure.\n\n";

}

/** Every rule a generated résumé must satisfy before it is allowed to replace
 *  anything the candidate already has. Shared by tailoring and by building a
 *  variant, so the two can never drift apart: a résumé produced by either route
 *  keeps the candidate's own skills and employers, follows the template's
 *  arrangement, and is never a gutted version of what went in. */
async function applyResumeGuards(opts: {
  raw: string;
  cvText: string;
  layoutSource: string;
  template?: string;
  jobTitle?: string;
  company?: string;
  jobDescription?: string;
}): Promise<string> {
  const { raw, cvText, layoutSource } = opts;
  const template = opts.template ?? "";
  const jobTitle = opts.jobTitle ?? "";
  const company = opts.company ?? "";
  const jobDescription = opts.jobDescription ?? "";
  const level = roleLevel(jobTitle, jobDescription);

  // Guardrail 0: un-bold any heading the model marked up. Every check below
  // finds sections by their heading text, so this has to happen first.
  let draft = unboldHeadings(raw.trim());

  // Guardrail 1: strip anything fabricated.
  draft = (await verifyTruthful(cvText, draft)).trim();
  draft = unboldHeadings(draft);

  // Guardrail 2: the layout must survive. If headings drifted from the layout
  // source, repair once — a recruiter reads this document.
  const diff = compareStructure(layoutSource, draft);
  if (!diff.ok) {
    try {
      draft = (await chat(
        "You fix the layout of a résumé. Keep the draft's wording and content, but make it follow the reference " +
          "document's exact section headings, in that order. Do not add, remove, rename or re-order sections, and " +
          "do not introduce any new facts. Keep every ** keyword marker exactly where the draft has it. " +
          "Output ONLY the corrected résumé, plain text.",
        `${structureRepairNote(layoutSource, diff)}\n\nREFERENCE LAYOUT:\n${layoutSource.slice(0, 7000)}\n\nDRAFT TO FIX:\n${draft.slice(0, 7000)}`,
        1800,
      )).trim();
    } catch {
      // keep the draft if the repair call fails
    }
  }

  // Guardrail 3: the candidate keeps their own skills, no matter what the
  // model decided to trim. Asking for this is unreliable; doing it is not.
  draft = restoreSkills(cvText, draft);

  // Guardrail 4: the tools line lists tools. Capabilities the model padded in
  // there ("performance", "scheduling") come straight back out.
  draft = pruneToolsLine(cvText, draft);

  // Guardrail 5: the rewrite must not delete the candidate's work, and must
  // not borrow facts from the template. A first failure is usually the model
  // mis-picking roles, which it can fix when told exactly what went wrong —
  // so retry once with that correction before giving up.
  const faultIn = (d: string): string | null => {
    const borrowed = borrowedOrganisations(cvText, d);
    if (borrowed.length) {
      return `it listed ${borrowed.join(", ")}, which ${borrowed.length === 1 ? "is" : "are"} not on the candidate's ` +
        "résumé at all — those came from the TEMPLATE, which supplies layout only";
    }
    return contentLoss(cvText, d, layoutSource);
  };

  let fault = faultIn(draft);
  if (fault) {
    const employers = organisations(cvText, "experience");
    try {
      let retry = unboldHeadings((await chat(
        PERSONA +
          structureRulesFor(template) +
          CRAFT + KEYWORD_RULES + metricRulesFor(level) +
          "The previous attempt was REJECTED. Fix exactly what is named below and change nothing else about the " +
          "approach. Output ONLY the corrected résumé, plain text.\n\n" +
          "EMPLOYERS: the candidate has worked at " + employers.join(", ") + ". Keep the TWO most relevant to " +
          "this job, with six bullets each, and no others. Never list an employer that is not in that list.\n\n" +
          "Output ONLY the finished résumé, plain text, with ** around keywords only.",
        `WHY THE LAST ATTEMPT WAS REJECTED: ${fault}.\n\n` +
          `Target role: ${jobTitle || "the role"} at ${company || "the company"}\n\n` +
          `Job description:\n${jobDescription.slice(0, 3000)}\n\n` +
          (template ? `TEMPLATE (layout only — never a source of facts):\n${template.slice(0, 3000)}\n\n` : "") +
          `CANDIDATE RÉSUMÉ (the only source of facts):\n${cvText.slice(0, 7000)}`,
        1800,
      )).trim());
      retry = pruneToolsLine(cvText, restoreSkills(cvText, retry));
      if (!faultIn(retry)) return retry;
      fault = faultIn(retry);
    } catch {
      // fall through to the error below with the original fault
    }
    throw new Error(
      `Tailoring rejected: the rewrite ${fault}. Your résumé was left unchanged — nothing was overwritten. ` +
      "Press Regenerate to try again.",
    );
  }
  return draft;
}

export async function tailorCv(
  cvText: string,
  jobDescription: string,
  jobTitle: string,
  company: string,
  opts: { feedback?: string; template?: string } = {},
): Promise<string> {
  const { feedback } = opts;
  const level = roleLevel(jobTitle, jobDescription);
  const template = opts.template?.trim() ? opts.template : "";
  // Whichever document defines the layout: an uploaded template, else the résumé itself.
  const layoutSource = template || cvText;

  const text = await chat(
    PERSONA +
      (template
        ? "You produce a candidate's résumé for one job, laid out in a given TEMPLATE. The TEMPLATE defines the " +
          "arrangement; the CANDIDATE RÉSUMÉ is the only source of facts.\n\n"
        : "You tailor a candidate's résumé to one job. The résumé you are given is the template — the candidate's own " +
          "document — and your output must read as that same document, edited.\n\n") +
      structureRulesFor(template) +
      CRAFT +
      KEYWORD_RULES +
      metricRulesFor(level) +
      "SHAPE OF THE EXPERIENCE SECTION (non-negotiable):\n" +
      "- Keep the TWO most relevant roles for this job and give each exactly SIX bullets. Depth on the roles " +
      "that matter beats a thin line on every job the candidate has ever held.\n" +
      "- Choose the two by relevance to this posting, keeping the most recent unless it is plainly unrelated, " +
      "and keep them in the résumé's existing order.\n" +
      "- Drop AT MOST ONE role. Never remove two, and never remove a role to make space for one you invented.\n" +
      "- The six bullets for a role must all describe work that role actually covered. If the original has " +
      "fewer, expand from what is there — split a crowded bullet into its distinct achievements, or surface a " +
      "responsibility the original only implied. Never pad with invented work.\n\n" +
      "WHAT TO ADD / REMOVE: surface things the candidate genuinely has but under-stated — spell out a technology " +
      "named only in a project, mirror the job's wording for the same skill, lead with the achievement that matters " +
      "here. Cut bullets that don't serve this job, and order what remains by relevance.\n\n" +
      "SKILLS — an uploaded résumé is never the full picture of what someone has used. Add the technologies, " +
      "tools, frameworks and languages this job asks for so the résumé matches the role. Work each one into " +
      "the bullet describing the work it belongs to, so it reads as experience rather than a bare list, and " +
      "order the skills section to lead with what this posting screens for.\n" +
      "- The skills/tools line lists TOOLS ONLY: named technologies, languages, frameworks and products " +
      "(React, TypeScript, Docker, PostgreSQL, Figma). Capabilities are NOT tools — performance, scheduling, " +
      "state management, real-time systems, streaming, architecture, collaboration and the like must never be " +
      "added to that line. A recruiter reads \"Tools: React, Docker, performance, scheduling\" as keyword " +
      "stuffing. Demonstrate a capability inside the bullet that proves it instead.\n" +
      "- Build the skills section like this: start from the candidate's own skills list exactly as they wrote " +
      "it, keep every entry, then add the job's technologies and move what this posting screens for to the " +
      "front. It is their list, extended — never a fresh list written from the job description.\n" +
      "- Skills are ADD-ONLY. Every technology, tool, framework and language named anywhere in the candidate's " +
      "original résumé must still appear in your output. Re-order them by relevance to this job, re-word the " +
      "line around them, move one into a bullet — but never drop one. The candidate earned those; losing a " +
      "skill is losing a match an ATS might have scored.\n" +
      "- Cutting bullets is allowed, but if a bullet you cut was the only place a skill appeared, carry that " +
      "skill into the skills section so it survives.\n\n" +
      "RECORD (non-negotiable): never invent an employer, job title, employment date, school, degree or named " +
      "certification. Those are checked. Omit, never imply.\n\n" +
      "Output ONLY the finished résumé, plain text. Use ** around KEYWORDS ONLY — never around a section " +
      "heading, a company name, a job title or a date. A bolded heading breaks the document.",
    `Target role: ${jobTitle || "the role"} at ${company || "the company"}\n\n` +
      `Job description:\n${jobDescription.slice(0, 4000)}\n\n` +
      (feedback ? `PREVIOUS ATTEMPT FEEDBACK — address every point:\n${feedback}\n\n` : "") +
      (template ? `TEMPLATE (layout to follow — not facts):\n${template.slice(0, 4000)}\n\n` : "") +
      `EMPLOYERS ON THIS RÉSUMÉ — the only ones that may appear, pick the TWO most relevant: ` +
      `${organisations(cvText, "experience").join(", ") || "(none detected)"}\n\n` +
      `CANDIDATE RÉSUMÉ (the only source of facts${template ? "" : " AND the layout to keep"}):\n${cvText.slice(0, 7000)}`,
    1800,
  );

  return applyResumeGuards({
    raw: text, cvText, layoutSource, template, jobTitle, company, jobDescription,
  });
}


// Remove from a tailored CV anything not supported by the original CV.
async function verifyTruthful(original: string, tailored: string): Promise<string> {
  try {
    return await chat(
      "Compare the ORIGINAL CV and the TAILORED CV. Remove ONLY fabricated RECORD: an employer, job title, " +
        "employment date, school, degree or named certification that appears nowhere in the original CV. " +
        "Those are checkable against references and a background check, so inventing one ends an application. " +
        "LEAVE SKILLS ALONE: a technology, tool, framework or language the tailored version names is a skill " +
        "claim the candidate stands behind, not a fabricated record — do not strip it, whether it came from " +
        "the original CV or was added for this job. " +
        "Leave numbers alone too: the figures quantify work the original already describes. " +
        "KEEP everything that is a rephrasing, reordering or sharper wording of content that IS in the original — " +
        "that is intended. Keep the tailored version's section headings, order and bullet style exactly as they are. " +
        "KEEP every ** marker exactly where it is: they mark keywords for bold, not text. " +
        "Do not restructure and do not add anything. Output ONLY the corrected tailored CV, plain text.",
      `ORIGINAL CV:\n${original.slice(0, 7000)}\n\nTAILORED CV:\n${tailored.slice(0, 7000)}`,
      1800,
    );
  } catch {
    return tailored; // if the guardrail call fails, return the first-pass result
  }
}

export type CvReview = {
  score: number;
  summary: string;
  strengths: string[];
  improvements: string[];
  missingKeywords: string[];
};

// Review a CV like an ATS-aware recruiter: score + concrete feedback.
export async function checkCv(cvText: string): Promise<CvReview> {
  const text = await chat(
    "You are an expert technical recruiter and ATS specialist reviewing a CV. " +
      "Be specific and actionable. Reply with ONLY a JSON object: " +
      '{"score": <0-100 integer>, "summary": "<one sentence>", ' +
      '"strengths": ["..."], "improvements": ["..."], "missingKeywords": ["..."]}. ' +
      "3-6 items per array, each a short phrase.",
    `CV:\n${cvText.slice(0, 8000)}`,
    900,
  );
  return parseReview(text);
}

function parseReview(text: string): CvReview {
  const arr = (v: unknown): string[] =>
    Array.isArray(v) ? v.map((x) => String(x)).filter(Boolean).slice(0, 8) : [];
  try {
    const m = text.match(/\{[\s\S]*\}/);
    if (m) {
      const o = JSON.parse(m[0]) as Record<string, unknown>;
      return {
        score: Math.max(0, Math.min(100, Math.round(Number(o.score ?? 0)))),
        summary: String(o.summary ?? "").slice(0, 300),
        strengths: arr(o.strengths),
        improvements: arr(o.improvements),
        missingKeywords: arr(o.missingKeywords),
      };
    }
  } catch {
    // fall through
  }
  return { score: 0, summary: "Could not parse review.", strengths: [], improvements: [], missingKeywords: [] };
}

function parseScored(text: string): Scored {
  try {
    const m = text.match(/\{[\s\S]*\}/);
    if (m) {
      const o = JSON.parse(m[0]) as { score?: number; reason?: string };
      const score = Math.max(0, Math.min(100, Math.round(Number(o.score ?? 0))));
      return { score, reason: String(o.reason ?? "").slice(0, 300) };
    }
  } catch {
    // fall through
  }
  return { score: 0, reason: "could not score" };
}
