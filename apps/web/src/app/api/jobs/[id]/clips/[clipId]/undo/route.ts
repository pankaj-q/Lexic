import { NextResponse } from "next/server";
import { serializeClipForWeb } from "@/lib/clipResponse";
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
    return NextResponse.json({ clip: serializeClipForWeb(id, clip) });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Undo failed" },
      { status: 500 },
    );
  }
}
