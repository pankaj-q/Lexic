import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { NextResponse } from "next/server";
import {
  type BrollImageInput,
  assertAllowedExtension,
  assertSafeId,
  assertWithinSize,
  resolvePathWithin,
  sanitizeFilename,
} from "@lexic/core";
import type { LanguageMode, PresetId } from "@lexic/schema";
import { getLexicForRequest, hasByokKeyInRequest } from "@/lib/byok";
import { serializeJobForWeb } from "@/lib/clipResponse";
import {
  getStyleForOwner,
  listJobsForOwner,
  syncJobToDb,
} from "@/lib/dataRepo";
import { downloadR2ToFile, isR2Configured } from "@/lib/r2";
import {
  checkDailyJobQuota,
  checkRateLimit,
  formatResetDuration,
  getSharedAiCooldown,
  isProviderQuotaError,
  markSharedAiCooldown,
} from "@/lib/rateLimit";
import { cleanupExpiredJobs } from "@/lib/retention";
import { resolveOwnerId } from "@/lib/supabase/server";
import {
  MAX_BROLL_IMAGES_PER_JOB,
  findOwnerImageFile,
  humanizeImageName,
} from "@/lib/userImages";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_RAW_VIDEO_BYTES = 500 * 1024 * 1024;
const MAX_REF_VIDEO_BYTES = 150 * 1024 * 1024;
const MAX_PROMPT_CHARS = 1000;

export async function GET() {
  void cleanupExpiredJobs();
  const owner = await resolveOwnerId();
  if (!owner.ok) {
    return NextResponse.json({ jobs: [] });
  }
  const jobs = await listJobsForOwner(owner.ownerId);
  return NextResponse.json({ jobs: jobs.map(serializeJobForWeb) });
}

export async function POST(req: Request) {
  void cleanupExpiredJobs();
  const owner = await resolveOwnerId();
  if (!owner.ok) {
    return NextResponse.json(
      { error: "Please sign in to create shorts." },
      { status: 401 },
    );
  }

  const limit = await checkRateLimit(req, "jobs:create", 10, 60_000);
  if (!limit.ok) {
    return NextResponse.json(
      { error: "Too many uploads. Please wait a moment and try again." },
      { status: 429, headers: { "Retry-After": String(limit.retryAfterSec) } },
    );
  }

  const usingByok = hasByokKeyInRequest(req);
  if (!usingByok) {
    const cooldown = await getSharedAiCooldown();
    if (cooldown > 0) {
      return NextResponse.json(
        {
          error: `Shared free AI quota is temporarily exhausted. Try again in ${formatResetDuration(cooldown)}, or add your own free Gemini/Groq key via Keys.`,
        },
        { status: 429, headers: { "Retry-After": String(cooldown) } },
      );
    }

    const quota = await checkDailyJobQuota(owner.ownerId);
    if (!quota.ok) {
      const waitStr = formatResetDuration(quota.retryAfterSec);
      const msg =
        quota.scope === "global"
          ? `Today's shared free app limit (${quota.limit} videos/day) is reached. Try again in ${waitStr}, or add your own free Gemini/Groq key via Keys.`
          : `Your daily free limit (${quota.limit} videos/day) is reached. Try again in ${waitStr}, or add your own free Gemini/Groq key via Keys.`;
      return NextResponse.json(
        { error: msg },
        { status: 429, headers: { "Retry-After": String(quota.retryAfterSec) } },
      );
    }
  }

  try {
    const lexic = getLexicForRequest(req);
    const jobId = `job_${crypto.randomBytes(6).toString("hex")}`;
    const uploadsDir = resolvePathWithin(lexic.config.dataDir, "uploads", jobId);
    await fs.mkdir(uploadsDir, { recursive: true });

    let sourceFileName = "input.mp4";
    let videoPath = "";
    let referenceVideoPath: string | undefined;
    let referenceFileName: string | undefined;
    let r2VideoKey: string | undefined;
    let r2RefKey: string | undefined;
    let prompt = "";
    let rawPreset = "bold-viral";
    let rawLang = "auto";
    let rawClipCount = 3;
    let customStyleIdRaw = "";
    let rawBrollImages: Array<{ id?: string; name?: string }> = [];

    const contentType = req.headers.get("content-type") ?? "";

    if (contentType.includes("application/json")) {
      // Direct Cloudflare R2 presigned upload completion path
      const body = (await req.json()) as {
        r2VideoKey?: string;
        r2RefKey?: string;
        sourceFileName?: string;
        referenceFileName?: string;
        prompt?: string;
        presetId?: string;
        language?: string;
        clipCount?: number;
        customStyleId?: string;
        brollImages?: Array<{ id?: string; name?: string }>;
      };
      if (!isR2Configured() || !body.r2VideoKey) {
        return NextResponse.json({ error: "Missing R2 upload key." }, { status: 400 });
      }
      const expectedPrefix = `uploads/${owner.ownerId}/`;
      if (!body.r2VideoKey.startsWith(expectedPrefix)) {
        return NextResponse.json({ error: "Invalid R2 object scope." }, { status: 403 });
      }
      r2VideoKey = body.r2VideoKey;
      sourceFileName = path.basename(body.sourceFileName || "input.mp4");
      assertAllowedExtension(sourceFileName, "video");
      videoPath = resolvePathWithin(uploadsDir, sanitizeFilename(sourceFileName, "input.mp4"));
      await downloadR2ToFile(r2VideoKey, videoPath);

      if (body.r2RefKey) {
        if (!body.r2RefKey.startsWith(expectedPrefix)) {
          return NextResponse.json({ error: "Invalid R2 reference scope." }, { status: 403 });
        }
        r2RefKey = body.r2RefKey;
        referenceFileName = path.basename(body.referenceFileName || "reference.mp4");
        assertAllowedExtension(referenceFileName, "video");
        referenceVideoPath = resolvePathWithin(
          uploadsDir,
          `ref_${sanitizeFilename(referenceFileName, "reference.mp4")}`,
        );
        await downloadR2ToFile(r2RefKey, referenceVideoPath);
      }

      prompt = String(body.prompt ?? "").trim().slice(0, MAX_PROMPT_CHARS);
      rawPreset = String(body.presetId ?? "bold-viral");
      rawLang = String(body.language ?? "auto");
      rawClipCount = Number(body.clipCount ?? 3) || 3;
      customStyleIdRaw = String(body.customStyleId ?? "").trim();
      if (Array.isArray(body.brollImages)) {
        rawBrollImages = body.brollImages;
      }
    } else {
      // Standard local multipart upload path
      const form = await req.formData();
      const file = form.get("video");
      if (!(file instanceof File)) {
        return NextResponse.json({ error: "Please upload a video file." }, { status: 400 });
      }

      assertAllowedExtension(file.name, "video");
      assertWithinSize(file.size, MAX_RAW_VIDEO_BYTES, "Video file");
      sourceFileName = path.basename(file.name);
      videoPath = resolvePathWithin(uploadsDir, sanitizeFilename(file.name, "input.mp4"));
      await fs.writeFile(videoPath, Buffer.from(await file.arrayBuffer()));

      const refFile = form.get("referenceVideo");
      if (refFile instanceof File && refFile.size > 0) {
        assertAllowedExtension(refFile.name, "video");
        assertWithinSize(refFile.size, MAX_REF_VIDEO_BYTES, "Reference video");
        referenceFileName = path.basename(refFile.name);
        referenceVideoPath = resolvePathWithin(
          uploadsDir,
          `ref_${sanitizeFilename(refFile.name, "reference.mp4")}`,
        );
        await fs.writeFile(referenceVideoPath, Buffer.from(await refFile.arrayBuffer()));
      }

      prompt = String(form.get("prompt") ?? "").trim().slice(0, MAX_PROMPT_CHARS);
      rawPreset = String(form.get("presetId") ?? "bold-viral");
      rawLang = String(form.get("language") ?? "auto");
      rawClipCount = Number(form.get("clipCount") ?? 3) || 3;
      customStyleIdRaw = String(form.get("customStyleId") ?? "").trim();
      const rawImgsStr = String(form.get("brollImages") ?? "").trim();
      if (rawImgsStr) {
        try {
          const parsedImgs = JSON.parse(rawImgsStr);
          if (Array.isArray(parsedImgs)) rawBrollImages = parsedImgs;
        } catch {
          rawBrollImages = [];
        }
      }
    }

    // Validate & copy any user-uploaded B-roll photos into this job folder (prevents IDOR & ties retention to job)
    const brollImages: BrollImageInput[] = [];
    if (rawBrollImages.length > 0) {
      const jobImagesDir = resolvePathWithin(uploadsDir, "images");
      await fs.mkdir(jobImagesDir, { recursive: true });
      const seenIds = new Set<string>();
      for (const item of rawBrollImages.slice(0, MAX_BROLL_IMAGES_PER_JOB)) {
        const rawId = typeof item?.id === "string" ? item.id.trim() : "";
        if (!rawId || seenIds.has(rawId)) continue;
        let safeId: string;
        try {
          safeId = assertSafeId(rawId, "imageId");
        } catch {
          continue;
        }
        const found = await findOwnerImageFile(
          lexic.config.dataDir,
          owner.ownerId,
          safeId,
        );
        if (!found) continue;
        const jobDest = resolvePathWithin(jobImagesDir, `${safeId}${found.ext}`);
        await fs.copyFile(found.filePath, jobDest);
        seenIds.add(safeId);
        brollImages.push({
          id: safeId,
          name: humanizeImageName(typeof item?.name === "string" ? item.name : "Visual"),
          url: `/api/uploads/images/${safeId}`,
        });
      }
    }

    const customStyleId = customStyleIdRaw
      ? assertSafeId(customStyleIdRaw, "customStyleId")
      : "";
    const presetId: PresetId =
      rawPreset === "clean-studio" || rawPreset === "warm-podcast"
        ? rawPreset
        : "bold-viral";
    const language: LanguageMode =
      rawLang === "en" || rawLang === "hi" || rawLang === "hinglish"
        ? rawLang
        : "auto";
    const clipCountTarget = Math.min(6, Math.max(1, rawClipCount));

    const customBlueprint =
      !referenceVideoPath && customStyleId
        ? (await getStyleForOwner(customStyleId, owner.ownerId)) ?? undefined
        : undefined;

    const now = new Date().toISOString();
    const initialJob = {
      id: jobId,
      ownerId: owner.ownerId,
      createdAt: now,
      updatedAt: now,
      stage: "queued" as const,
      progress: 5,
      message: "Queued for processing…",
      sourceFileName,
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
    };
    await lexic.store.saveJob(initialJob);
    await syncJobToDb(initialJob, owner.ownerId, { r2VideoKey, r2RefKey });

    void lexic
      .processVideo({
        jobId,
        videoPath,
        sourceFileName,
        referenceVideoPath,
        referenceFileName,
        customBlueprint,
        prompt,
        presetId,
        language,
        clipCountTarget,
        brollImages,
        onProgress: (j) => {
          void syncJobToDb({ ...j, ownerId: owner.ownerId }, owner.ownerId, {
            r2VideoKey,
            r2RefKey,
          });
        },
      })
      .then((doneJob) => {
        if (!usingByok && doneJob.stage === "failed" && doneJob.error && isProviderQuotaError(doneJob.error)) {
          void markSharedAiCooldown(doneJob.error);
        }
        return syncJobToDb({ ...doneJob, ownerId: owner.ownerId }, owner.ownerId, {
          r2VideoKey,
          r2RefKey,
        });
      })
      .catch((err) => {
        if (!usingByok && isProviderQuotaError(err)) {
          void markSharedAiCooldown(err);
        }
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
