import { jsPDF } from "jspdf";
import { db } from "@/lib/db";
import { embedFont } from "@/lib/pdf-font";
import { renderResumePdf, renderLetterPdf } from "@/lib/resume-pdf";

const safe = (s: string) => (s || "document").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60);

// Server-rendered PDFs so a real font can be embedded — what we measure is then
// exactly what every viewer draws (no substituted-bold overlap).
export async function GET(req: Request) {
  const url = new URL(req.url);
  const src = url.searchParams.get("src");
  const id = url.searchParams.get("id") ?? "";
  const doc = url.searchParams.get("doc") ?? "resume";

  let text = "";
  let name = "resume";
  let kind: "resume" | "letter" = "resume";

  if (src === "cv") {
    const cv = await db.cv.findUnique({ where: { id } });
    if (!cv) return new Response("Not found", { status: 404 });
    text = cv.text; name = `cv-${safe(cv.label)}`;
  } else if (src === "profile") {
    const p = await db.profile.findFirst();
    if (!p?.cvText) return new Response("No CV set", { status: 404 });
    text = p.cvText; name = `cv-${safe(p.fullName || "resume")}`;
  } else if (src === "tailoring") {
    const t = await db.tailoring.findUnique({ where: { id } });
    if (!t) return new Response("Not found", { status: 404 });
    if (doc === "cover") { text = t.cover; kind = "letter"; name = `cover-${safe(t.company || t.jobTitle)}`; }
    else { text = t.resume; name = `resume-${safe(t.company || t.jobTitle)}`; }
  } else if (src === "application") {
    const a = await db.application.findUnique({ where: { id }, include: { match: true } });
    if (!a?.coverText) return new Response("No cover letter", { status: 404 });
    text = a.coverText; kind = "letter"; name = `cover-${safe(a.match.company || a.match.title)}`;
  } else {
    return new Response("Unknown source", { status: 400 });
  }

  if (!text.trim()) return new Response("Nothing to render", { status: 404 });

  const pdf = new jsPDF({ unit: "pt", format: "letter" });
  const font = embedFont(pdf);
  if (kind === "letter") renderLetterPdf(pdf, text, font);
  else renderResumePdf(pdf, text, font);

  return new Response(new Uint8Array(pdf.output("arraybuffer") as ArrayBuffer), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="${name}.pdf"`,
      "Cache-Control": "no-store",
    },
  });
}
