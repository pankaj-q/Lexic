import { NextResponse } from "next/server";
import { getLexic } from "@/lib/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(
  req: Request,
  context: { params: Promise<{ id: string; clipId: string }> },
) {
  try {
    const { id, clipId } = await context.params;
    const body = (await req.json()) as { command?: string };
    const command = String(body.command ?? "").trim();
    if (!command) {
      return NextResponse.json(
        { error: "Please enter a command for Lexic." },
        { status: 400 },
      );
    }

    const lexic = getLexic();
    const { clip, patch } = await lexic.applyCommand(id, clipId, command);
    return NextResponse.json({
      clip: {
        ...clip,
        previewVideoUrl: `/api/jobs/${id}/video`,
        renderedVideoUrl: clip.renderedVideoPath
          ? `/api/jobs/${id}/clips/${clipId}/download`
          : undefined,
      },
      patch,
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to apply command" },
      { status: 500 },
    );
  }
}
