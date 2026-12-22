import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import { Readable } from "node:stream";
import { NextResponse } from "next/server";
import { resolvePathWithin } from "@lexic/core";
import { getJobForOwner } from "@/lib/dataRepo";
import { getLexic } from "@/lib/server";
import { resolveOwnerId } from "@/lib/supabase/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function mimeForExt(filePath: string): string {
  const ext = path.extname(filePath).toLowerCase();
  if (ext === ".mov") return "video/quicktime";
  if (ext === ".webm") return "video/webm";
  if (ext === ".mkv") return "video/x-matroska";
  return "video/mp4";
}

export async function GET(
  req: Request,
  context: { params: Promise<{ id: string }> },
) {
  const owner = await resolveOwnerId();
  if (!owner.ok) {
    return NextResponse.json({ error: "Please sign in first." }, { status: 401 });
  }
  const { id } = await context.params;
  const lexic = getLexic();
  let job;
  try {
    job = await getJobForOwner(id, owner.ownerId);
  } catch {
    return NextResponse.json({ error: "Invalid job id" }, { status: 400 });
  }
  if (!job) {
    return NextResponse.json({ error: "Job not found" }, { status: 404 });
  }

  let safeVideoPath: string;
  try {
    safeVideoPath = resolvePathWithin(lexic.config.dataDir, job.sourceVideoPath);
  } catch {
    return NextResponse.json({ error: "Invalid video path" }, { status: 403 });
  }

  const stat = await fsp.stat(safeVideoPath).catch(() => null);
  if (!stat) {
    return NextResponse.json({ error: "Source video missing" }, { status: 404 });
  }

  const contentType = mimeForExt(safeVideoPath);
  const range = req.headers.get("range");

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
    if (
      !Number.isFinite(start) ||
      !Number.isFinite(end) ||
      start < 0 ||
      start >= stat.size ||
      end < start
    ) {
      return new NextResponse(null, {
        status: 416,
        headers: { "Content-Range": `bytes */${stat.size}` },
      });
    }
    const clampedEnd = Math.min(end, stat.size - 1);
    const chunkSize = clampedEnd - start + 1;
    const stream = fs.createReadStream(safeVideoPath, { start, end: clampedEnd });
    return new NextResponse(Readable.toWeb(stream) as ReadableStream, {
      status: 206,
      headers: {
        "Content-Range": `bytes ${start}-${clampedEnd}/${stat.size}`,
        "Accept-Ranges": "bytes",
        "Content-Length": String(chunkSize),
        "Content-Type": contentType,
        "X-Content-Type-Options": "nosniff",
      },
    });
  }

  const stream = fs.createReadStream(safeVideoPath);
  return new NextResponse(Readable.toWeb(stream) as ReadableStream, {
    status: 200,
    headers: {
      "Content-Length": String(stat.size),
      "Accept-Ranges": "bytes",
      "Content-Type": contentType,
      "X-Content-Type-Options": "nosniff",
    },
  });
}
