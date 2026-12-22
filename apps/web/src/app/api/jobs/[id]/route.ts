import { NextResponse } from "next/server";
import { serializeJobForWeb } from "@/lib/clipResponse";
import { deleteJobForOwner, getJobForOwner } from "@/lib/dataRepo";
import { resolveOwnerId } from "@/lib/supabase/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(
  _req: Request,
  context: { params: Promise<{ id: string }> },
) {
  const owner = await resolveOwnerId();
  if (!owner.ok) {
    return NextResponse.json({ error: "Please sign in first." }, { status: 401 });
  }
  const { id } = await context.params;
  try {
    const job = await getJobForOwner(id, owner.ownerId);
    if (!job) {
      return NextResponse.json({ error: "Job not found" }, { status: 404 });
    }
    return NextResponse.json({ job: serializeJobForWeb(job) });
  } catch {
    return NextResponse.json({ error: "Invalid job id" }, { status: 400 });
  }
}

export async function DELETE(
  _req: Request,
  context: { params: Promise<{ id: string }> },
) {
  const owner = await resolveOwnerId();
  if (!owner.ok) {
    return NextResponse.json({ error: "Please sign in first." }, { status: 401 });
  }
  const { id } = await context.params;
  try {
    await deleteJobForOwner(id, owner.ownerId);
    return NextResponse.json({ ok: true });
  } catch {
    return NextResponse.json({ error: "Invalid job id" }, { status: 400 });
  }
}
