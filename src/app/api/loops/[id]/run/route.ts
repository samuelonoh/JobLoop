import { NextResponse } from "next/server";
import { runLoop } from "@/lib/runner";

// POST /api/loops/:id/run  -> run one loop on demand (e.g. from cron/curl).
export async function POST(
  _req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  try {
    const result = await runLoop(id);
    return NextResponse.json(result);
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 400 });
  }
}
