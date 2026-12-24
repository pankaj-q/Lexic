import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import { Readable } from "node:stream";
import { NextResponse } from "next/server";
import { escapeContentDispositionFilename, resolvePathWithin } from "@lexic/core";
import { getJobForOwner } from "@/lib/dataRepo";
import { getLexic } from "@/lib/server";
import { resolveOwnerId } from "@/lib/supabase/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(
  _req: Request,
  context: { params: Promise<{ id: string; clipId: string }> },
) {
  const owner = await resolveOwnerId();
  if (!owner.ok) {
    return NextResponse.json({ error: "Please sign in first." }, { status: 401 });
  }
  const { id, clipId } = await context.params;
  const lexic = getLexic();
  let job;
  try {
    job = await getJobForOwner(id, owner.ownerId);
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
  const range = _req.headers.get("range");
  if (range) {
    const match = range.match(/^bytes=(\d*)-(\d*)$/);
    if (!match) {
      return new NextResponse(null, {
        status: 416,
        headers: { "Content-Range": `bytes */${stat.size}` },
      });
    }
    const start = match[1] ? Number(match[1]) : 0;
    const end = match[2] ? Number(match[2]) : stat.size - 1;
    if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || start >= stat.size || end < start) {
      return new NextResponse(null, {
        status: 416,
        headers: { "Content-Range": `bytes */${stat.size}` },
      });
    }
    const clampedEnd = Math.min(end, stat.size - 1);
    const stream = fs.createReadStream(safePath, { start, end: clampedEnd });
    return new NextResponse(Readable.toWeb(stream) as ReadableStream, {
      status: 206,
      headers: {
        "Content-Range": `bytes ${start}-${clampedEnd}/${stat.size}`,
        "Accept-Ranges": "bytes",
        "Content-Type": "video/mp4",
        "Content-Length": String(clampedEnd - start + 1),
        "Content-Disposition": `attachment; filename="${fileName}"`,
        "Cache-Control": "private, max-age=3600",
        "X-Content-Type-Options": "nosniff",
      },
    });
  }

  const stream = fs.createReadStream(safePath);
  return new NextResponse(Readable.toWeb(stream) as ReadableStream, {
    status: 200,
    headers: {
      "Accept-Ranges": "bytes",
      "Content-Type": "video/mp4",
      "Content-Length": String(stat.size),
      "Content-Disposition": `attachment; filename="${fileName}"`,
      "Cache-Control": "private, max-age=3600",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
