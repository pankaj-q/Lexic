import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import { Readable } from "node:stream";
import { NextResponse } from "next/server";
import { escapeContentDispositionFilename, resolvePathWithin } from "@lexic/core";
import { getLexic } from "@/lib/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(
  _req: Request,
  context: { params: Promise<{ id: string; clipId: string }> },
) {
  const { id, clipId } = await context.params;
  const lexic = getLexic();
  let job;
  try {
    job = await lexic.store.getJob(id);
  } catch {
    return NextResponse.json({ error: "Invalid job id" }, { status: 400 });
  }
  const clip = job?.clips.find((c) => c.clipId === clipId);
  if (!clip?.renderedVideoPath) {
    return NextResponse.json(
      { error: "Clip has not been rendered yet." },
      { status: 404 },
    );
  }

  let safePath: string;
  try {
    safePath = resolvePathWithin(lexic.config.dataDir, clip.renderedVideoPath);
  } catch {
    return NextResponse.json({ error: "Invalid download path" }, { status: 403 });
  }

  const stat = await fsp.stat(safePath).catch(() => null);
  if (!stat) {
    return NextResponse.json({ error: "Rendered file missing." }, { status: 404 });
  }

  const fileName = escapeContentDispositionFilename(path.basename(safePath));
  const stream = fs.createReadStream(safePath);
  return new NextResponse(Readable.toWeb(stream) as ReadableStream, {
    status: 200,
    headers: {
      "Content-Type": "video/mp4",
      "Content-Length": String(stat.size),
      "Content-Disposition": `attachment; filename="${fileName}"`,
      "X-Content-Type-Options": "nosniff",
    },
  });
}
