import fs from "node:fs/promises";
import path from "node:path";
import { assertSafeId, resolvePathWithin } from "@lexic/core";

export const MAX_BROLL_IMAGE_BYTES = 8 * 1024 * 1024;
export const MAX_BROLL_IMAGES_PER_JOB = 6;
export const ALLOWED_IMAGE_EXTS = [".jpg", ".jpeg", ".png", ".webp"] as const;

export const IMAGE_MIME_BY_EXT: Record<string, string> = {
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".webp": "image/webp",
};

export function detectImageExtFromMagic(buf: Buffer): ".jpg" | ".png" | ".webp" | null {
  if (buf.length < 12) return null;
  // JPEG: FF D8 FF
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return ".jpg";
  }
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47 &&
    buf[4] === 0x0d &&
    buf[5] === 0x0a &&
    buf[6] === 0x1a &&
    buf[7] === 0x0a
  ) {
    return ".png";
  }
  // WEBP: "RIFF"...."WEBP"
  if (
    buf.subarray(0, 4).toString("ascii") === "RIFF" &&
    buf.subarray(8, 12).toString("ascii") === "WEBP"
  ) {
    return ".webp";
  }
  return null;
}

export function getOwnerImagesDir(dataDir: string, ownerId: string): string {
  const safeOwner = assertSafeId(ownerId, "ownerId");
  return resolvePathWithin(dataDir, "user-images", safeOwner);
}

export async function findOwnerImageFile(
  dataDir: string,
  ownerId: string,
  imageId: string,
): Promise<{ filePath: string; ext: string; mimeType: string } | null> {
  const safeId = assertSafeId(imageId, "imageId");
  const dir = getOwnerImagesDir(dataDir, ownerId);

  for (const ext of ALLOWED_IMAGE_EXTS) {
    const candidate = resolvePathWithin(dir, `${safeId}${ext}`);
    const stat = await fs.stat(candidate).catch(() => null);
    if (stat && stat.isFile()) {
      return {
        filePath: candidate,
        ext,
        mimeType: IMAGE_MIME_BY_EXT[ext] ?? "image/jpeg",
      };
    }
  }
  return null;
}

export function humanizeImageName(rawName: string): string {
  const base = path.basename(rawName, path.extname(rawName));
  const cleaned = base
    .replace(/[_-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!cleaned) return "Key Visual";
  return cleaned.slice(0, 48);
}

export async function pruneExpiredUserImages(
  dataDir: string,
  cutoffMs: number,
): Promise<number> {
  const root = resolvePathWithin(dataDir, "user-images");
  const owners = await fs.readdir(root, { withFileTypes: true }).catch(() => []);
  let deleted = 0;

  for (const entry of owners) {
    if (!entry.isDirectory()) continue;
    let ownerDir: string;
    try {
      ownerDir = resolvePathWithin(root, entry.name);
    } catch {
      continue;
    }
    const files = await fs.readdir(ownerDir, { withFileTypes: true }).catch(() => []);
    for (const f of files) {
      if (!f.isFile()) continue;
      let filePath: string;
      try {
        filePath = resolvePathWithin(ownerDir, f.name);
      } catch {
        continue;
      }
      const stat = await fs.stat(filePath).catch(() => null);
      if (stat && stat.mtimeMs < cutoffMs) {
        await fs.rm(filePath, { force: true }).catch(() => undefined);
        deleted += 1;
      }
    }
  }

  return deleted;
}
