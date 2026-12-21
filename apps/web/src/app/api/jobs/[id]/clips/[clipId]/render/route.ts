import { NextResponse } from "next/server";
import { serializeClipForWeb } from "@/lib/clipResponse";
import { checkRateLimit } from "@/lib/rateLimit";
import { getLexic, getRemotionEntryPath } from "@/lib/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(
  req: Request,
  context: { params: Promise<{ id: string; clipId: string }> },
) {
  const limit = checkRateLimit(req, "clips:render", 10, 60_000);
  if (!limit.ok) {
    return NextResponse.json(
      { error: "Render limit reached. Please wait a minute." },
      { status: 429, headers: { "Retry-After": String(limit.retryAfterSec) } },
    );
  }

  try {
    const { id, clipId } = await context.params;
    const lexic = getLexic();
    const { clip, result } = await lexic.renderClip(id, clipId, {
      remotionEntryPath: getRemotionEntryPath(),
    });
    return NextResponse.json({
      clip: serializeClipForWeb(id, clip),
      engine: result.engine,
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Render failed" },
      { status: 500 },
    );
  }
}
