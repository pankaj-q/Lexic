import { NextResponse } from "next/server";
import { getLexic } from "@/lib/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  try {
    const form = await req.formData();
    const audio = form.get("audio");
    if (!(audio instanceof File)) {
      return NextResponse.json(
        { error: "No audio clip received." },
        { status: 400 },
      );
    }

    const buffer = Buffer.from(await audio.arrayBuffer());
    const lexic = getLexic();
    const result = await lexic.transcribeVoiceCommand({
      buffer,
      fileName: audio.name || "command.webm",
      mimeType: audio.type || "audio/webm",
    });

    return NextResponse.json(result);
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Voice transcription failed" },
      { status: 500 },
    );
  }
}
