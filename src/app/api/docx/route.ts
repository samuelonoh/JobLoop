import { db } from "@/lib/db";
import { fillDocxTemplate } from "@/lib/docx-fill";

const DOCX_MIME = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
const safe = (s: string) => (s || "resume").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60);

// Fill the user's own .docx template with tailored content, keeping its exact
// formatting. Requires a .docx template on Profile & CV.
export async function GET(req: Request) {
  const url = new URL(req.url);
  const src = url.searchParams.get("src");
  const id = url.searchParams.get("id") ?? "";

  const profile = await db.profile.findFirst();
  if (!profile?.templateData || !/\.docx$/i.test(profile.templateName)) {
    return new Response("Upload a .docx template on Profile & CV to download in your own format.", { status: 400 });
  }

  let text = "";
  let name = "resume";
  if (src === "tailoring") {
    const t = await db.tailoring.findUnique({ where: { id } });
    if (!t) return new Response("Not found", { status: 404 });
    text = t.resume; name = `resume-${safe(t.company || t.jobTitle)}`;
  } else if (src === "cv") {
    const cv = await db.cv.findUnique({ where: { id } });
    if (!cv) return new Response("Not found", { status: 404 });
    text = cv.text; name = `cv-${safe(cv.label)}`;
  } else if (src === "profile") {
    text = profile.cvText; name = `cv-${safe(profile.fullName)}`;
  } else {
    return new Response("Unknown source", { status: 400 });
  }
  if (!text.trim()) return new Response("Nothing to render", { status: 404 });

  try {
    const out = await fillDocxTemplate(Buffer.from(profile.templateData), text);
    return new Response(new Uint8Array(out), {
      headers: {
        "Content-Type": DOCX_MIME,
        "Content-Disposition": `attachment; filename="${name}.docx"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (e) {
    return new Response(`Could not fill that template: ${(e as Error).message}`, { status: 422 });
  }
}
