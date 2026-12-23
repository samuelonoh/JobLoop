import { NextResponse } from "next/server";
import { db } from "@/lib/db";

// PATCH /api/matches/:id  { status }  -> update a match's status.
export async function PATCH(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  const body = (await req.json()) as { status?: string };
  const match = await db.match.update({
    where: { id },
    data: { status: body.status },
  });
  return NextResponse.json(match);
}
