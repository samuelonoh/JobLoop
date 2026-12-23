import { jsPDF } from "jspdf";
import { db } from "./db";
import { embedFont } from "./pdf-font";
import { renderResumePdf } from "./resume-pdf";

// The CV that goes with a cold email.
//
// Which CV is not a free choice: if the job was already tailored for, that
// version is the one to send — it is the one written against this posting.
// Sending the generic CV instead throws away the work and sends a worse
// document than the app already produced.

export type Attachment = {
  /** Where the text came from, so the choice survives a reload. */
  src: "tailoring" | "cv" | "profile";
  id: string;
  /** What the file will be called. */
  filename: string;
  /** What to call it in the UI. */
  label: string;
  /** Why this one was picked, for the UI to explain. */
  why: string;
};

const safe = (s: string) =>
  (s || "cv").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60);

/** Everything that could be attached, best first.
 *
 *  A CV tailored to this exact job outranks a saved variant, which outranks
 *  the primary CV. */
export async function attachmentOptions(matchId: string | null, fullName: string): Promise<Attachment[]> {
  const out: Attachment[] = [];

  if (matchId) {
    const tailorings = await db.tailoring.findMany({
      where: { matchId, tailored: true, resume: { not: "" } },
      orderBy: [{ attempt: "desc" }, { createdAt: "desc" }],
      take: 3,
    });
    for (const t of tailorings) {
      out.push({
        src: "tailoring",
        id: t.id,
        filename: `${safe(fullName || "cv")}-${safe(t.company || t.jobTitle)}.pdf`,
        label: `Tailored for ${t.company || t.jobTitle}`,
        why: "Written against this exact posting — the strongest thing to send",
      });
    }
  }

  const cvs = await db.cv.findMany({ where: { text: { not: "" } }, orderBy: { createdAt: "asc" } });
  for (const c of cvs) {
    out.push({
      src: "cv",
      id: c.id,
      filename: `${safe(fullName || "cv")}-${safe(c.label)}.pdf`,
      label: c.label,
      why: c.isActive ? "Your default CV" : "A saved variant",
    });
  }

  const p = await db.profile.findFirst({ select: { cvText: true } });
  if (p?.cvText?.trim()) {
    out.push({
      src: "profile",
      id: "",
      filename: `${safe(fullName || "cv")}.pdf`,
      label: "Primary CV",
      why: "The CV on your profile",
    });
  }
  return out;
}

/** Render one to a PDF, for SMTP to attach or the browser to download. */
export async function renderAttachment(src: string, id: string): Promise<{ bytes: Uint8Array; filename: string } | null> {
  let text = "";
  let name = "cv";

  if (src === "tailoring") {
    const t = await db.tailoring.findUnique({ where: { id } });
    if (!t?.resume) return null;
    text = t.resume;
    name = `resume-${safe(t.company || t.jobTitle)}`;
  } else if (src === "cv") {
    const c = await db.cv.findUnique({ where: { id } });
    if (!c?.text) return null;
    text = c.text;
    name = `cv-${safe(c.label)}`;
  } else if (src === "profile") {
    const p = await db.profile.findFirst({ select: { cvText: true, fullName: true } });
    if (!p?.cvText) return null;
    text = p.cvText;
    name = `cv-${safe(p.fullName || "resume")}`;
  } else {
    return null;
  }

  const pdf = new jsPDF({ unit: "pt", format: "letter" });
  const font = embedFont(pdf);
  renderResumePdf(pdf, text, font);
  return { bytes: new Uint8Array(pdf.output("arraybuffer") as ArrayBuffer), filename: `${name}.pdf` };
}
