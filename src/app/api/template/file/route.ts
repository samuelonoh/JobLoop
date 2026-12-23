import { db } from "@/lib/db";

// Serve an uploaded template file for preview/download.
// ?kind=cover serves the cover-letter template; anything else, the résumé one.
export async function GET(req: Request) {
  const kind = new URL(req.url).searchParams.get("kind");
  const p = await db.profile.findFirst();
  if (!p) return new Response("No template uploaded", { status: 404 });

  const cover = kind === "cover";
  const data = cover ? p.coverTemplateData : p.templateData;
  const name = (cover ? p.coverTemplateName : p.templateName) || "template";
  const mime = (cover ? p.coverTemplateMime : p.templateMime) || "application/octet-stream";
  if (!data) return new Response("No template uploaded", { status: 404 });

  return new Response(new Uint8Array(data), {
    headers: {
      "Content-Type": mime,
      "Content-Disposition": `inline; filename="${name.replace(/"/g, "")}"`,
      "Cache-Control": "private, max-age=60",
    },
  });
}
