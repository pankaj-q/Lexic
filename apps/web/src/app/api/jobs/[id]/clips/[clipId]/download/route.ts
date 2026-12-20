import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import { Readable } from "node:stream";
import { NextResponse } from "next/server";
import { getLexic } from "@/lib/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(
  _req: Request,
  context: { params: Promise<{ id: string; clipId: string }> },
) {
  const { id, clipId } = await context.params;
  const lexic = getLexic();
  const job = await lexic.store.getJob(id);
  const clip = job?.clips.find((c) => c.clipId === clipId);
  if (!clip?.renderedVideoPath) {
    return NextResponse.json(
      { error: "Clip has not been rendered yet." },
      { status: 404 },
    );
  }

  const stat = await fsp.stat(clip.renderedVideoPath).catch(() => null);
  if (!stat) {
    return NextResponse.json({ error: "Rendered file missing." }, { status: 404 });
  }

  const fileName = path.basename(clip.renderedVideoPath);
  const stream = fs.createReadStream(clip.renderedVideoPath);
  return new NextResponse(Readable.toWeb(stream) as ReadableStream, {
    status: 200,
    headers: {
      "Content-Type": "video/mp4",
      "Content-Length": String(stat.size),
      "Content-Disposition": `attachment; filename="${fileName}"`,
    },
  });
}
