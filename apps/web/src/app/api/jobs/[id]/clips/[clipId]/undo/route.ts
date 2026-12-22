import { NextResponse } from "next/server";
import { serializeClipForWeb } from "@/lib/clipResponse";
import { getJobForOwner, syncJobToDb } from "@/lib/dataRepo";
import { getLexic } from "@/lib/server";
import { resolveOwnerId } from "@/lib/supabase/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(
  _req: Request,
  context: { params: Promise<{ id: string; clipId: string }> },
) {
  const owner = await resolveOwnerId();
  if (!owner.ok) {
    return NextResponse.json({ error: "Please sign in first." }, { status: 401 });
  }
  try {
    const { id, clipId } = await context.params;
    const owned = await getJobForOwner(id, owner.ownerId);
    if (!owned) return NextResponse.json({ error: "Job not found" }, { status: 404 });
    const lexic = getLexic();
    const { job, clip } = await lexic.undoClip(id, clipId);
    await syncJobToDb(job, owner.ownerId);
    return NextResponse.json({ clip: serializeClipForWeb(id, clip) });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Undo failed" },
      { status: 500 },
    );
  }
}
