import crypto from "node:crypto";
import { NextResponse } from "next/server";
import {
  assertAllowedExtension,
  assertWithinSize,
  sanitizeFilename,
} from "@lexic/core";
import { createPresignedUploadUrl, isR2Configured } from "@/lib/r2";
import { checkRateLimit } from "@/lib/rateLimit";
import { resolveOwnerId } from "@/lib/supabase/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_RAW_VIDEO_BYTES = 500 * 1024 * 1024;
const MAX_REF_VIDEO_BYTES = 150 * 1024 * 1024;

export async function POST(req: Request) {
  if (!isR2Configured()) {
    return NextResponse.json(
      { error: "Direct cloud uploads (Backblaze B2 / S3 / R2) are not configured." },
      { status: 501 },
    );
  }

  const owner = await resolveOwnerId();
  if (!owner.ok) {
    return NextResponse.json({ error: "Please sign in first." }, { status: 401 });
  }

  const limit = await checkRateLimit(req, "uploads:presign", 20, 60_000);
  if (!limit.ok) {
    return NextResponse.json(
      { error: "Too many upload requests. Please wait." },
      { status: 429, headers: { "Retry-After": String(limit.retryAfterSec) } },
    );
  }

  try {
    const body = (await req.json()) as {
      fileName?: string;
      contentType?: string;
      sizeBytes?: number;
      kind?: "video" | "reference";
    };

    const fileName = String(body.fileName ?? "");
    const sizeBytes = Number(body.sizeBytes ?? 0);
    const kind = body.kind === "reference" ? "reference" : "video";
    const maxBytes = kind === "reference" ? MAX_REF_VIDEO_BYTES : MAX_RAW_VIDEO_BYTES;

    assertAllowedExtension(fileName, "video");
    assertWithinSize(sizeBytes, maxBytes, kind === "reference" ? "Reference video" : "Video");

    const safeName = sanitizeFilename(fileName, "video.mp4");
    const token = crypto.randomBytes(8).toString("hex");
    const key = `uploads/${owner.ownerId}/${token}_${safeName}`;
    const uploadUrl = await createPresignedUploadUrl({
      key,
      contentType: body.contentType || "video/mp4",
    });

    return NextResponse.json({ key, uploadUrl });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Presign failed";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
