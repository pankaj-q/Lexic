import { NextResponse } from "next/server";
import { getLexic, getRemotionEntryPath } from "@/lib/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(
  _req: Request,
  context: { params: Promise<{ id: string; clipId: string }> },
) {
  try {
    const { id, clipId } = await context.params;
    const lexic = getLexic();
    const { clip, result } = await lexic.renderClip(id, clipId, {
      remotionEntryPath: getRemotionEntryPath(),
    });
    return NextResponse.json({
      clip: {
        ...clip,
        previewVideoUrl: `/api/jobs/${id}/video`,
        renderedVideoUrl: `/api/jobs/${id}/clips/${clipId}/download`,
      },
      engine: result.engine,
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Render failed" },
      { status: 500 },
    );
  }
}
