import path from "node:path";

const SAFE_ID_RE = /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$/;
const VIDEO_EXTS = new Set([".mp4", ".mov", ".mkv", ".webm"]);
const AUDIO_EXTS = new Set([".webm", ".ogg", ".wav", ".mp3", ".m4a"]);
const IMAGE_EXTS = new Set([".jpg", ".jpeg", ".png", ".webp"]);

export function assertSafeId(value: string, label = "id"): string {
  if (!SAFE_ID_RE.test(value)) {
    throw new Error(`Invalid ${label}: contains disallowed characters.`);
  }
  return value;
}

export function resolvePathWithin(rootDir: string, ...segments: string[]): string {
  const resolvedRoot = path.resolve(rootDir);
  const resolvedTarget = path.resolve(resolvedRoot, ...segments);
  const prefix = resolvedRoot.endsWith(path.sep)
    ? resolvedRoot
    : `${resolvedRoot}${path.sep}`;
  if (resolvedTarget !== resolvedRoot && !resolvedTarget.startsWith(prefix)) {
    throw new Error("Path traversal detected: target escapes allowed directory.");
  }
  return resolvedTarget;
}

export function sanitizeFilename(rawName: string, fallback = "upload.mp4"): string {
  const base = path.basename(rawName || fallback);
  const cleaned = base.replace(/[^a-zA-Z0-9._-]/g, "_").replace(/^\.+/, "");
  return cleaned.slice(0, 120) || fallback;
}

export function assertAllowedExtension(
  fileName: string,
  kind: "video" | "audio" | "image",
): string {
  const ext = path.extname(fileName).toLowerCase();
  const allowed =
    kind === "video" ? VIDEO_EXTS : kind === "audio" ? AUDIO_EXTS : IMAGE_EXTS;
  if (!allowed.has(ext)) {
    throw new Error(
      `Unsupported ${kind} file type "${ext || "unknown"}". Allowed: ${[...allowed].join(", ")}`,
    );
  }
  return ext;
}

export function assertWithinSize(
  sizeBytes: number,
  maxBytes: number,
  label = "file",
): void {
  if (sizeBytes <= 0) {
    throw new Error(`Empty ${label} is not allowed.`);
  }
  if (sizeBytes > maxBytes) {
    const mb = Math.round(maxBytes / (1024 * 1024));
    throw new Error(`${label} exceeds maximum allowed size (${mb} MB).`);
  }
}

export function escapeContentDispositionFilename(name: string): string {
  return sanitizeFilename(name, "clip.mp4").replace(/["\\\r\n]/g, "_");
}

function isPrivateOrReservedHost(hostname: string): boolean {
  const h = hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (
    h === "localhost" ||
    h === "0.0.0.0" ||
    h === "::1" ||
    h.endsWith(".local") ||
    h.endsWith(".internal") ||
    h.startsWith("fc") ||
    h.startsWith("fd") ||
    h.startsWith("fe80:")
  ) {
    return true;
  }

  const ipv4 = h.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (ipv4) {
    const a = Number(ipv4[1]);
    const b = Number(ipv4[2]);
    if (a === 10 || a === 127 || a === 0) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
  }

  return false;
}

/**
 * Blocks non-HTTPS, localhost, loopback, link-local, and private RFC1918 targets (SSRF defense).
 */
export function assertPublicHttpsUrl(rawUrl: string): URL {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error("A valid public HTTPS URL is required.");
  }
  if (parsed.protocol !== "https:") {
    throw new Error("Only HTTPS URLs are allowed (localhost/HTTP blocked).");
  }
  if (isPrivateOrReservedHost(parsed.hostname)) {
    throw new Error(
      "Private, loopback, or local network URLs are not allowed (SSRF protection).",
    );
  }
  return parsed;
}

export function safeExternalHttpsUrl(rawUrl: string | undefined): string | undefined {
  if (!rawUrl) return undefined;
  try {
    const parsed = new URL(rawUrl);
    return parsed.protocol === "https:" ? parsed.toString() : undefined;
  } catch {
    return undefined;
  }
}
