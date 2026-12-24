import { NextResponse } from "next/server";
import { serializeClipForWeb } from "@/lib/clipResponse";
import { getJobForOwner, syncJobToDb } from "@/lib/dataRepo";
import { checkRateLimit } from "@/lib/rateLimit";
import { getLexic, getRemotionEntryPath } from "@/lib/server";
import { resolveOwnerId } from "@/lib/supabase/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(
  req: Request,
  context: { params: Promise<{ id: string; clipId: string }> },
) {
  const owner = await resolveOwnerId();
  if (!owner.ok) {
    return NextResponse.json({ error: "Please sign in first." }, { status: 401 });
  }
  const limit = await checkRateLimit(req, "clips:render", 10, 60_000);
  if (!limit.ok) {
    return NextResponse.json(
      { error: "Render limit reached. Please wait a minute." },
      { status: 429, headers: { "Retry-After": String(limit.retryAfterSec) } },
    );
  }

  try {
    const { id, clipId } = await context.params;
    const owned = await getJobForOwner(id, owner.ownerId);
    if (!owned) return NextResponse.json({ error: "Job not found" }, { status: 404 });
    const lexic = getLexic();
    const { job, clip, result } = await lexic.renderClip(id, clipId, {
      remotionEntryPath: getRemotionEntryPath(),
    });
    await syncJobToDb(job, owner.ownerId);
    return NextResponse.json({
      clip: serializeClipForWeb(id, clip),
      engine: result.engine,
      ...(result.engine === "ffmpeg-fallback"
        ? {
            warning:
              "Exported with basic FFmpeg fallback (no captions/overlays). Check server logs for Remotion/Chromium details.",
          }
        : {}),
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Render failed" },
      { status: 500 },
    );
  }
}
