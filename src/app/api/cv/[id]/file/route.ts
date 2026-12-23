import { db } from "@/lib/db";

// Serve the originally-uploaded résumé file (inline, so PDFs open in the viewer).
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const cv = await db.cv.findUnique({ where: { id } });
  if (!cv?.fileData) return new Response("No file stored for this résumé", { status: 404 });
  const name = (cv.fileName || "resume").replace(/"/g, "");
  return new Response(new Uint8Array(cv.fileData), {
    headers: {
      "Content-Type": cv.fileMime || "application/octet-stream",
      "Content-Disposition": `inline; filename="${name}"`,
      "Cache-Control": "private, max-age=60",
    },
  });
}
