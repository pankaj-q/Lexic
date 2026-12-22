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
  const limit = await checkRateLimit(req, "clips:publish", 5, 60_000);
  if (!limit.ok) {
    return NextResponse.json(
      { error: "Too many publish requests. Please wait a minute." },
      { status: 429, headers: { "Retry-After": String(limit.retryAfterSec) } },
    );
  }

  try {
    const { id, clipId } = await context.params;
    const body = (await req.json().catch(() => ({}))) as {
      caption?: string;
      videoUrl?: string;
      shareToFeed?: boolean;
    };

    const lexic = getLexic();
    const igStatus = lexic.getInstagramStatus();
    if (!igStatus.configured) {
      return NextResponse.json(
        {
          error: `Instagram Reels is not configured yet. Set ${igStatus.missingEnv.join(" and ")} in .env (Creator/Business account required).`,
        },
        { status: 400 },
      );
    }

    const job = await getJobForOwner(id, owner.ownerId);
    const existing = job?.clips.find((c) => c.clipId === clipId);
    if (!existing) {
      return NextResponse.json({ error: "Clip not found." }, { status: 404 });
    }

    if (!existing.renderedVideoPath) {
      await lexic.renderClip(id, clipId, {
        remotionEntryPath: getRemotionEntryPath(),
      });
    }

    const publicBase = lexic.config.instagram.publicBaseUrl?.replace(/\/$/, "");
    const videoUrl =
      body.videoUrl?.trim() ||
      (publicBase ? `${publicBase}/api/jobs/${id}/clips/${clipId}/download` : "");

    if (!videoUrl) {
      return NextResponse.json(
        {
          error:
            "Set PUBLIC_BASE_URL (HTTPS) or pass a public videoUrl (e.g., Cloudflare R2 URL) so Meta can fetch your rendered MP4.",
        },
        { status: 400 },
      );
    }

    const { job: updatedJob, clip, result } = await lexic.publishClipToInstagram(id, clipId, {
      videoUrl,
      caption: body.caption,
      shareToFeed: body.shareToFeed,
    });
    await syncJobToDb(updatedJob, owner.ownerId);

    return NextResponse.json({
      clip: serializeClipForWeb(id, clip),
      result,
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Instagram publish failed" },
      { status: 500 },
    );
  }
}
