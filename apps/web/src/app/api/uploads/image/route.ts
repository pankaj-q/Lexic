import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { NextResponse } from "next/server";
import {
  assertAllowedExtension,
  assertWithinSize,
  resolvePathWithin,
  sanitizeFilename,
} from "@lexic/core";
import { checkRateLimit } from "@/lib/rateLimit";
import { getLexic } from "@/lib/server";
import { resolveOwnerId } from "@/lib/supabase/server";
import {
  MAX_BROLL_IMAGE_BYTES,
  detectImageExtFromMagic,
  getOwnerImagesDir,
  humanizeImageName,
} from "@/lib/userImages";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const owner = await resolveOwnerId();
  if (!owner.ok) {
    return NextResponse.json(
      { error: "Please sign in to upload photos." },
      { status: 401 },
    );
  }

  const limit = await checkRateLimit(req, "uploads:image", 30, 60_000);
  if (!limit.ok) {
    return NextResponse.json(
      { error: "Too many photo uploads. Please wait a moment." },
      { status: 429, headers: { "Retry-After": String(limit.retryAfterSec) } },
    );
  }

  try {
    const form = await req.formData();
    const file = form.get("image");
    if (!(file instanceof File)) {
      return NextResponse.json(
        { error: "Please select a JPG, PNG, or WEBP image." },
        { status: 400 },
      );
    }

    assertAllowedExtension(file.name, "image");
    assertWithinSize(file.size, MAX_BROLL_IMAGE_BYTES, "Image file");

    const buffer = Buffer.from(await file.arrayBuffer());
    const realExt = detectImageExtFromMagic(buffer);
    if (!realExt) {
      return NextResponse.json(
        { error: "Invalid image file content. Upload a real JPG, PNG, or WEBP image." },
        { status: 400 },
      );
    }

    const id = `img_${crypto.randomBytes(8).toString("hex")}`;
    const safeOrigName = sanitizeFilename(path.basename(file.name), `photo${realExt}`);
    const label = humanizeImageName(safeOrigName);
    const dataDir = getLexic().config.dataDir;
    const ownerDir = getOwnerImagesDir(dataDir, owner.ownerId);
    await fs.mkdir(ownerDir, { recursive: true });

    const destPath = resolvePathWithin(ownerDir, `${id}${realExt}`);
    await fs.writeFile(destPath, buffer);

    return NextResponse.json(
      {
        id,
        name: label,
        fileName: safeOrigName,
        url: `/api/uploads/images/${id}`,
      },
      { status: 201 },
    );
  } catch (err) {
    const message = err instanceof Error ? err.message : "Image upload failed";
    const isValidation = /unsupported|exceeds|empty|invalid|traversal/i.test(message);
    return NextResponse.json(
      { error: message },
      { status: isValidation ? 400 : 500 },
    );
  }
}
