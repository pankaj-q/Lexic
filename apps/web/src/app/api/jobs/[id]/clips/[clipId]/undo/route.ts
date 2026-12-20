import { NextResponse } from "next/server";
import { getLexic } from "@/lib/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(
  _req: Request,
  context: { params: Promise<{ id: string; clipId: string }> },
) {
  try {
    const { id, clipId } = await context.params;
    const lexic = getLexic();
    const { clip } = await lexic.undoClip(id, clipId);
    return NextResponse.json({
      clip: {
        ...clip,
        previewVideoUrl: `/api/jobs/${id}/video`,
        renderedVideoUrl: clip.renderedVideoPath
          ? `/api/jobs/${id}/clips/${clipId}/download`
          : undefined,
      },
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Undo failed" },
      { status: 500 },
    );
  }
}
