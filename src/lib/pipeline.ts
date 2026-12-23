// What happens to an application after you send it.
//
// Four pages used to each decide for themselves what counted as a "response"
// by testing `result === "interview" || result === "offer"`. Adding a stage
// meant finding every one of those. They all come here now.

export type Stage = {
  v: string;
  /** What to call it in the product. */
  l: string;
  /** Still in play — it can still become an offer. */
  open: boolean;
  /** They came back to you. The thing worth measuring. */
  response: boolean;
  /** Pill class, so colour is decided once. */
  tone: string;
  /** What this stage means, for the stage picker. */
  hint: string;
};

export const STAGES: Stage[] = [
  { v: "applied",   l: "Applied",   open: true,  response: false, tone: "stage-applied",   hint: "Sent. Waiting to hear back." },
  { v: "screening", l: "Screening", open: true,  response: true,  tone: "stage-screening", hint: "A recruiter call, take-home or form." },
  { v: "interview", l: "Interview", open: true,  response: true,  tone: "stage-interview", hint: "Talking to the team." },
  { v: "offer",     l: "Offer",     open: true,  response: true,  tone: "stage-offer",     hint: "They made an offer." },
  { v: "rejected",  l: "Rejected",  open: false, response: true,  tone: "stage-rejected",  hint: "They said no." },
  { v: "ghosted",   l: "No reply",  open: false, response: false, tone: "stage-ghosted",   hint: "Silence. Most applications end here." },
  { v: "withdrawn", l: "Withdrawn", open: false, response: false, tone: "stage-withdrawn", hint: "You pulled out." },
];

const BY_V = new Map(STAGES.map((s) => [s.v, s]));

export function stage(v: string): Stage {
  // Rows written before a stage existed must still render as something.
  return BY_V.get(v) ?? { v, l: v, open: true, response: false, tone: "pill-source", hint: "" };
}

export function isResponse(v: string): boolean { return stage(v).response; }
export function isOpen(v: string): boolean { return stage(v).open; }

/** Days since something last happened on an application. */
export function daysSince(d: Date): number {
  return Math.floor((Date.now() - d.getTime()) / 86_400_000);
}

/** How long silence is allowed to run before it is worth a nudge.
 *  A week covers a recruiter's "we'll be in touch this week"; much less and
 *  the page nags about applications sent yesterday. */
export const CHASE_AFTER_DAYS = 10;

export type Chaseable = {
  result: string;
  nextActionAt: Date | null;
  lastActivityAt: Date;
};

/** Why this application wants attention today, or null if it does not.
 *
 *  A follow-up you set yourself always wins — you had a reason. Otherwise it
 *  is silence on something still in play. */
export function attention(a: Chaseable): string | null {
  if (!isOpen(a.result)) return null;
  if (a.nextActionAt && a.nextActionAt.getTime() <= Date.now()) return "Follow-up due";
  if (a.nextActionAt) return null;   // you already decided when to chase
  const quiet = daysSince(a.lastActivityAt);
  return quiet >= CHASE_AFTER_DAYS ? `No reply in ${quiet} days` : null;
}
