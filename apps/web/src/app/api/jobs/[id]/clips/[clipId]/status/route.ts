import { NextResponse } from "next/server";
import { ClipStatusSchema } from "@lexic/schema";
import { getLexic } from "@/lib/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function PATCH(
  req: Request,
  context: { params: Promise<{ id: string; clipId: string }> },
) {
  try {
    const { id, clipId } = await context.params;
    const body = (await req.json()) as { status?: string };
    const status = ClipStatusSchema.parse(body.status);
    const lexic = getLexic();
    const { clip } = await lexic.setClipStatus(id, clipId, status);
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
      { error: err instanceof Error ? err.message : "Status update failed" },
      { status: 400 },
    );
  }
}
