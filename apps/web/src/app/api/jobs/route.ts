import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { NextResponse } from "next/server";
import {
  assertAllowedExtension,
  assertSafeId,
  assertWithinSize,
  resolvePathWithin,
  sanitizeFilename,
} from "@lexic/core";
import type { LanguageMode, PresetId } from "@lexic/schema";
import { serializeJobForWeb } from "@/lib/clipResponse";
import { checkRateLimit } from "@/lib/rateLimit";
import { getLexic } from "@/lib/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_RAW_VIDEO_BYTES = 500 * 1024 * 1024; // 500 MB
const MAX_REF_VIDEO_BYTES = 150 * 1024 * 1024; // 150 MB
const MAX_PROMPT_CHARS = 1000;

export async function GET() {
  const lexic = getLexic();
  const jobs = await lexic.store.listJobs();
  return NextResponse.json({ jobs: jobs.map(serializeJobForWeb) });
}

export async function POST(req: Request) {
  const limit = checkRateLimit(req, "jobs:create", 10, 60_000);
  if (!limit.ok) {
    return NextResponse.json(
      { error: "Too many uploads. Please wait a moment and try again." },
      { status: 429, headers: { "Retry-After": String(limit.retryAfterSec) } },
    );
  }

  try {
    const form = await req.formData();
    const file = form.get("video");
    if (!(file instanceof File)) {
      return NextResponse.json(
        { error: "Please upload a video file." },
        { status: 400 },
      );
    }

    assertAllowedExtension(file.name, "video");
    assertWithinSize(file.size, MAX_RAW_VIDEO_BYTES, "Video file");

    const refFile = form.get("referenceVideo");
    if (refFile instanceof File && refFile.size > 0) {
      assertAllowedExtension(refFile.name, "video");
      assertWithinSize(refFile.size, MAX_REF_VIDEO_BYTES, "Reference video");
    }

    const customStyleIdRaw = String(form.get("customStyleId") ?? "").trim();
    const customStyleId = customStyleIdRaw
      ? assertSafeId(customStyleIdRaw, "customStyleId")
      : "";

    const prompt = String(form.get("prompt") ?? "").trim().slice(0, MAX_PROMPT_CHARS);
    const rawPreset = String(form.get("presetId") ?? "bold-viral");
    const presetId: PresetId =
      rawPreset === "clean-studio" || rawPreset === "warm-podcast"
        ? rawPreset
        : "bold-viral";

    const rawLang = String(form.get("language") ?? "auto");
    const language: LanguageMode =
      rawLang === "en" || rawLang === "hi" || rawLang === "hinglish"
        ? rawLang
        : "auto";

    const clipCountTarget = Math.min(
      6,
      Math.max(1, Number(form.get("clipCount") ?? 3) || 3),
    );

    const lexic = getLexic();
    const jobId = `job_${crypto.randomBytes(6).toString("hex")}`;
    const uploadsDir = resolvePathWithin(lexic.config.dataDir, "uploads", jobId);
    await fs.mkdir(uploadsDir, { recursive: true });

    const safeName = sanitizeFilename(file.name, "input.mp4");
    const videoPath = resolvePathWithin(uploadsDir, safeName);
    await fs.writeFile(videoPath, Buffer.from(await file.arrayBuffer()));

    let referenceVideoPath: string | undefined;
    let referenceFileName: string | undefined;
    if (refFile instanceof File && refFile.size > 0) {
      const safeRef = sanitizeFilename(refFile.name, "reference.mp4");
      referenceVideoPath = resolvePathWithin(uploadsDir, `ref_${safeRef}`);
      referenceFileName = path.basename(refFile.name);
      await fs.writeFile(
        referenceVideoPath,
        Buffer.from(await refFile.arrayBuffer()),
      );
    }

    const customBlueprint =
      !referenceVideoPath && customStyleId
        ? (await lexic.store.getStyle(customStyleId)) ?? undefined
        : undefined;

    const now = new Date().toISOString();
    await lexic.store.saveJob({
      id: jobId,
      createdAt: now,
      updatedAt: now,
      stage: "queued",
      progress: 5,
      message: "Queued for processing…",
      sourceFileName: path.basename(file.name),
      sourceVideoPath: videoPath,
      sourceDurationMs: 0,
      prompt,
      presetId,
      styleId: customBlueprint?.id,
      styleName: customBlueprint?.name,
      referenceFileName,
      language,
      clipCountTarget,
      clips: [],
    });

    void lexic
      .processVideo({
        jobId,
        videoPath,
        sourceFileName: path.basename(file.name),
        referenceVideoPath,
        referenceFileName,
        customBlueprint,
        prompt,
        presetId,
        language,
        clipCountTarget,
      })
      .catch((err) => {
        console.error(`Lexic job ${jobId} failed:`, err);
      });

    return NextResponse.json({ id: jobId }, { status: 201 });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Upload failed";
    const isValidation = /unsupported|exceeds|empty|invalid|traversal/i.test(message);
    return NextResponse.json(
      { error: message },
      { status: isValidation ? 400 : 500 },
    );
  }
}
