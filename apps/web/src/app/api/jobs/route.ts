import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { NextResponse } from "next/server";
import type { LanguageMode, PresetId } from "@lexic/schema";
import { getLexic } from "@/lib/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const lexic = getLexic();
  const jobs = await lexic.store.listJobs();
  return NextResponse.json({ jobs });
}

export async function POST(req: Request) {
  try {
    const form = await req.formData();
    const file = form.get("video");
    if (!(file instanceof File)) {
      return NextResponse.json(
        { error: "Please upload a video file." },
        { status: 400 },
      );
    }

    const refFile = form.get("referenceVideo");
    const customStyleId = String(form.get("customStyleId") ?? "").trim();

    const prompt = String(form.get("prompt") ?? "").trim();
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
    const jobId = `job_${crypto.randomBytes(5).toString("hex")}`;
    const uploadsDir = path.join(lexic.config.dataDir, "uploads", jobId);
    await fs.mkdir(uploadsDir, { recursive: true });

    const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, "_") || "input.mp4";
    const videoPath = path.join(uploadsDir, safeName);
    await fs.writeFile(videoPath, Buffer.from(await file.arrayBuffer()));

    let referenceVideoPath: string | undefined;
    let referenceFileName: string | undefined;
    if (refFile instanceof File && refFile.size > 0) {
      const safeRef =
        refFile.name.replace(/[^a-zA-Z0-9._-]/g, "_") || "reference.mp4";
      referenceVideoPath = path.join(uploadsDir, `ref_${safeRef}`);
      referenceFileName = refFile.name;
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
      sourceFileName: file.name,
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
        sourceFileName: file.name,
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
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Upload failed" },
      { status: 500 },
    );
  }
}
