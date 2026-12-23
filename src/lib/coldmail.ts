// What makes a cold email about a job get answered.
//
// An earlier version of this file was eight rules about what NOT to write and
// nothing about what the message must contain. The result was exactly what
// you would expect: fluent, clean, and shapeless — no greeting, no name at
// the bottom, never actually saying the candidate wanted the job, and an ask
// that made the recruiter do the work ("can you share how the team
// collaborates?"). Banning clichés does not produce structure.
//
// So the shape comes first here, as ordered beats the message must hit, and
// the prohibitions come second. A recruiter reads the first line and the last
// line; everything in between has to earn the thirty seconds between them.

/** Who you are writing to, which changes what the note should say. */
export type Angle = {
  v: string;
  l: string;
  /** What this choice is for, in the picker. */
  hint: string;
  /** What the drafter must do differently for this reader. */
  brief: string;
  /** The ask this reader can actually say yes to. */
  ask: string;
  /** Whether to send the CV with the first message.
   *
   *  Not a universal yes. An attachment from an unknown sender is a real
   *  deliverability cost, and for some readers it is also the wrong move:
   *  someone you already applied to has the CV, and someone you are asking to
   *  forward you does not want to forward a file. */
  attach: boolean;
  /** Why, for the UI to say out loud. */
  attachWhy: string;
};

export const ANGLES: Angle[] = [
  {
    v: "recruiter",
    l: "Recruiter or talent team",
    hint: "The usual choice. Someone whose job is filling this role.",
    brief:
      "They are screening dozens of people for this exact role and will give the email seconds, not minutes. " +
      "Match yourself to the two requirements the ad puts first. Be concrete and fast to scan.",
    ask: "Ask whether it is worth a short call this week, or offer to send the CV straight over.",
    attach: true,
    attachWhy: "Reading it is their job, and making them ask for it costs you a round trip.",
  },
  {
    v: "hiring-manager",
    l: "Hiring manager",
    hint: "The person the role reports to. Fewer of these, warmer when they land.",
    brief:
      "They care about the problem the hire is meant to solve, not a keyword list. Name one thing the candidate " +
      "built or fixed that maps to that problem, and what it produced.",
    ask: "Ask for fifteen minutes to hear what the first six months need to look like — your time, their convenience.",
    attach: true,
    attachWhy: "They will want the detail before agreeing to a call.",
  },
  {
    v: "founder",
    l: "Founder or small team",
    hint: "No recruiter exists. Direct, human, light on process.",
    brief:
      "A small company reads every email and hates corporate tone. Be brief and plain, and say specifically why " +
      "this company rather than any company in the same market.",
    ask: "Offer something useful — a look at their product, a short call — before asking for anything.",
    attach: false,
    attachWhy: "A file from a stranger is friction at a small company. Offer it instead and send it when they say yes.",
  },
  {
    v: "followup-applied",
    l: "I already applied",
    hint: "You went through the portal and heard nothing.",
    brief:
      "Say in the first line that the application is already in, with roughly when, so this is not read as a " +
      "second application. Then give the one reason this candidate is worth pulling out of the pile.",
    ask: "Ask them to take a look at the application already on file. Nothing more.",
    attach: false,
    attachWhy: "Your CV is already in their system. Attaching it again contradicts the whole point of the message.",
  },
  {
    v: "referral",
    l: "Ask to be pointed to the right person",
    hint: "You are not sure who owns this role.",
    brief:
      "Do not pitch. Two or three sentences, enough about the candidate to be worth forwarding, and no more.",
    ask: "Ask who owns hiring for this role, and whether they would pass it on.",
    attach: false,
    attachWhy: "You are asking them to forward you on, and nobody forwards an attachment.",
  },
];

export const angle = (v: string): Angle => ANGLES.find((a) => a.v === v) ?? ANGLES[0];

/** What the note must say about the CV, so the words match what is actually
 *  being sent. A message that offers to send a CV which is already attached
 *  reads as careless, and the reverse leaves them waiting for a file. */
export function attachRule(attaching: boolean): string {
  return attaching
    ? "THE CV IS ATTACHED to this email. Refer to it once, in passing, in the closing line — 'My CV is attached' " +
      "or similar. Never offer to send a CV, and never describe what is in it."
    : "NO CV IS ATTACHED. Offer to send it as part of the ask, in the same sentence, so replying is one decision. " +
      "Never write 'please find attached' or 'as you can see in my CV'.";
}

/** A cold email with no job attached is a different message.
 *
 *  Beat 2 of the shape below says "name the exact role", which is the single
 *  most important line — and there is no role when you are writing on spec.
 *  Left unhandled the drafter invents vagueness: "I am interested in
 *  opportunities at your company", which is the emptiest sentence in the
 *  genre. So an enquiry with no job says what you do and what you want
 *  instead, and asks a smaller question.
 */
export const SPECULATIVE_BEAT =
  "LINE 1 — WHY YOU ARE WRITING: there is no advertised role, so say in one sentence what the candidate does " +
  "and the kind of work they are looking for, concretely — 'a senior React role on a product team', not " +
  "'opportunities'. Say plainly that you are asking on spec, so they do not hunt for a job reference.";

export const SPECULATIVE_ASK =
  "Ask whether anything like that is coming up, or who to speak to when it does. Make it answerable in one line.";

/** The beats, in order. This is the part that was missing.
 *
 *  Every one of these exists because a recruiter notices when it is absent:
 *  no greeting reads as a mail merge, no role named means they do not know
 *  which of eleven openings you mean, and no sign-off means they cannot tell
 *  who wrote it without scrolling to the From line. */
export const SHAPE = [
  "GREETING: one line. 'Hi <their first name>,' when the name is known, otherwise 'Hi there,'. Never 'Dear Sir/Madam', " +
    "never 'To whom it may concern', never no greeting at all.",
  "LINE 1 — WHY YOU ARE WRITING: name the exact role, and where it was seen, in one sentence. The reader must know " +
    "within four seconds which opening this is about. Never open by complimenting the company.",
  "LINE 2 — THE PROOF: one thing the candidate has actually done that answers the requirement the ad puts first, " +
    "with a number, a scale or a named system attached. It must be the relevant thing — not the most impressive " +
    "thing. A Python data pipeline is the wrong proof for a React role however good it is.",
  "LINE 3 — THE FIT, one sentence, optional: years in the stack the ad names, or the closest adjacent experience. " +
    "Skip it entirely if line 2 already covers it rather than padding.",
  "LINE 4 — THE ASK: one specific, low-effort thing they can say yes to. The recruiter must not have to compose a " +
    "paragraph to answer. Never ask them to explain their team, their process or their culture — that is work for them.",
  "SIGN-OFF: 'Best,' or 'Thanks,' then the candidate's real name on its own line. Never leave the message unsigned.",
];

/** The prohibitions, which matter but only after the shape is right. */
export const CRAFT = [
  "LENGTH: 70–130 words in the body, not counting the greeting and sign-off. Four short paragraphs, each 1–2 " +
    "sentences, with a blank line between them. Never one dense block.",
  "OPENING: never 'I hope this email finds you well', 'I am reaching out', 'I came across your posting', " +
    "'I was excited to see'. Never open with what the company does — they know what they do.",
  "HONESTY: never claim experience the CV does not show. Never invent an employer, a metric, a title or a date. " +
    "If the CV has no number for something, give the scale or the system name instead of inventing one.",
  "TONE: plain and direct, the way one working person writes to another. No 'passionate', 'excited', 'dynamic', " +
    "'synergy', 'leverage', 'robust solutions', 'proven track record', 'circle back', 'touch base'.",
  "NO FLATTERY: 'your company's focus on X aligns with my experience' is the single most common opening in the pile " +
    "and it says nothing. Cut it.",
  "FORM: plain text. No markdown, no bullet points, no headers, no placeholders in brackets, nothing left for a " +
    "human to fill in before sending.",
  "CONTACT DETAILS: do not write a phone number, an email address or a link — those are appended afterwards from " +
    "the candidate's profile. Stop at the name.",
];

/** The follow-up is a different message, not the same one again. */
export const FOLLOWUP_RULES = [
  "Under 60 words, greeting and sign-off included.",
  "It sits under the original as a reply, so do not reintroduce the candidate from scratch.",
  "Add one thing the first email did not say — a detail, a piece of work, a reason the timing matters.",
  "No guilt. Never 'just bumping this', 'following up again', 'in case you missed it'. Assume they were busy.",
  "Give them an easy out: one line saying it is fine to say if the role is filled or it is not a fit.",
  "Sign off with the candidate's name, same as the first.",
];

export const SUBJECT_RULES =
  "SUBJECT: under 60 characters, sentence case, no exclamation marks, never 'Application for' or 'Job Inquiry'. " +
  "Name the role, and the candidate's single strongest relevant qualification if it fits. " +
  "It should read like a message from a colleague.";

// ------------------------------------------------------------------ checks --

/** What a draft is missing, in the words the drafter needs to fix it.
 *
 *  The model is told all of the above and still drops the greeting or the
 *  sign-off perhaps one time in four, so the rules are checked rather than
 *  trusted — the same approach the résumé pipeline already takes. */
export type MailFault = { fault: string };

const BANNED = [
  "hope this email finds you well",
  "i am reaching out",
  "i'm reaching out",
  "came across your posting",
  "came across the posting",
  "to whom it may concern",
  "dear sir",
  "dear madam",
  "proven track record",
  "robust solutions",
  "passionate about",
  "circle back",
  "touch base",
  "aligns with my experience",
  "i was excited to see",
];

export function mailFault(body: string, opts: { fullName: string; jobTitle: string }): string | null {
  // A speculative note has no role to name, so that beat is checked
  // differently: it must still say what the candidate actually wants.
  const text = body.trim();
  if (!text) return "The body is empty.";

  const lines = text.split("\n").map((l) => l.trim());
  const first = lines[0] ?? "";
  const lower = text.toLowerCase();

  // Greeting.
  if (!/^(hi|hello|hey|good (morning|afternoon))\b/i.test(first)) {
    return "There is no greeting. Open with 'Hi <first name>,' on its own line, or 'Hi there,' when the name is unknown.";
  }

  // Sign-off with the real name.
  const surname = opts.fullName.trim().split(/\s+/)[0]?.toLowerCase();
  const tail = lines.slice(-3).join(" ").toLowerCase();
  if (surname && !tail.includes(surname)) {
    return `The message is not signed. End with 'Best,' and then ${opts.fullName} on its own line.`;
  }

  // Does it say which job? A recruiter runs several openings at once.
  //
  // Counting how many of the title's words appear anywhere is too weak: a
  // React note that mentions "the whole stack" scores two hits for "React
  // Full-stack Developer" without naming the role at all. So it has to appear
  // as a phrase — two of the title's words, adjacent, in that order.
  if (opts.jobTitle) {
    const flat = (t: string) => t.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
    const words = flat(opts.jobTitle).split(" ").filter((w) => w.length > 2);
    const body = ` ${flat(text)} `;
    const named = words.length < 2
      ? Boolean(words[0]) && body.includes(` ${words[0]} `)
      : words.slice(0, -1).some((w, i) => body.includes(` ${w} ${words[i + 1]} `));
    if (words.length && !named) {
      return `It never names the role. Say "${opts.jobTitle}" in the first sentence so they know which opening this is about.`;
    }
  }

  // A speculative enquiry must still be about something.
  if (!opts.jobTitle) {
    const saysWhat = /\b(role|position|work|engineer|developer|designer|manager|analyst|looking for|move into|focus on)\b/i.test(text);
    if (!saysWhat) {
      return "It never says what the candidate does or wants. With no advertised role to name, the first line has " +
        "to say that concretely — 'a senior React role on a product team', never 'opportunities'.";
    }
  }

  // An ask they can answer.
  if (!/\?/.test(text) && !/\b(happy to|can i|could i|would you|let me|i can send|worth a)\b/i.test(text)) {
    return "There is no ask. Close with one specific, low-effort thing they can say yes to.";
  }

  // Length. Too long is the commoner failure, but a two-line note says nothing.
  const words = text.split(/\s+/).filter(Boolean).length;
  if (words > 190) return `It is ${words} words. Cut it to under 130 — a recruiter reads this on a phone.`;
  if (words < 55) return `It is only ${words} words. It needs the greeting, why you are writing, one piece of proof, an ask and a sign-off.`;

  // Shape on the page.
  const paras = text.split(/\n\s*\n/).filter((p) => p.trim()).length;
  if (paras < 3) return "It is one block of text. Break it into four short paragraphs with a blank line between them.";

  // Clichés.
  const used = BANNED.find((p) => lower.includes(p));
  if (used) return `It uses "${used}", which is in every other email in their inbox. Say the specific thing instead.`;

  return null;
}

/** The candidate's own contact line, added after drafting.
 *
 *  The model is told not to write contact details precisely so that it cannot
 *  invent them — a wrong phone number in a cold email is worse than none. */
export function signature(p: { fullName: string; email: string; phone: string }): string {
  const bits = [p.email.trim(), p.phone.trim()].filter(Boolean);
  return bits.length ? `\n${bits.join(" · ")}` : "";
}
