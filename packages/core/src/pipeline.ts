import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import type {
  ClipEDL,
  ClipStatus,
  EDLPatch,
  JobRecord,
  LanguageMode,
  PresetId,
  StyleBlueprint,
} from "@lexic/schema";
import { loadConfigFromEnv, type LexicConfig } from "./config.js";
import {
  type BrollImageInput,
  interpretCommand,
  proofreadCaptionWords,
  selectClipsAndDirect,
  transliterateCaptionWords,
} from "./director.js";
import { probeVideo } from "./ffmpeg.js";
import { applyEDLPatch } from "./guardrails.js";
import { transcribeAudioBuffer, transcribeVideo } from "./providers/asr.js";
import { createLLMClient } from "./providers/llm.js";
import type { PublishResult } from "./publisher.js";
import {
  InstagramReelsPublisher,
  getInstagramStatus,
  type InstagramStatus,
} from "./publishers/instagram.js";
import { extractReferenceStyle } from "./reference.js";
import { analyzeReframeTrack } from "./reframe.js";
import { renderClipToMp4, type RenderClipResult } from "./renderer.js";
import { enrichClipsWithUnsplash } from "./stock.js";
import { LexicStore } from "./store.js";

export interface ProcessVideoInput {
  videoPath: string;
  sourceFileName?: string;
  referenceVideoPath?: string;
  referenceFileName?: string;
  customBlueprint?: StyleBlueprint;
  prompt?: string;
  presetId?: PresetId;
  language?: LanguageMode;
  clipCountTarget?: number;
  brollImages?: BrollImageInput[];
  jobId?: string;
  onProgress?: (job: JobRecord) => void;
}

export class Lexic {
  readonly config: LexicConfig;
  readonly store: LexicStore;

  constructor(overrides?: Partial<LexicConfig>) {
    this.config = loadConfigFromEnv(overrides);
    this.store = new LexicStore(this.config.dataDir);
  }

  private async updateJob(
    job: JobRecord,
    patch: Partial<JobRecord>,
    onProgress?: (j: JobRecord) => void,
  ): Promise<JobRecord> {
    const updated = await this.store.saveJob({ ...job, ...patch });
    onProgress?.(updated);
    return updated;
  }

  async processVideo(input: ProcessVideoInput): Promise<JobRecord> {
    const id = input.jobId ?? `job_${crypto.randomBytes(5).toString("hex")}`;
    const now = new Date().toISOString();
    const llm = createLLMClient(this.config);

    let job: JobRecord = {
      id,
      createdAt: now,
      updatedAt: now,
      stage: "queued",
      progress: 5,
      message: "Queued for processing",
      sourceFileName: input.sourceFileName ?? path.basename(input.videoPath),
      sourceVideoPath: path.resolve(input.videoPath),
      sourceDurationMs: 0,
      prompt: input.prompt ?? "",
      presetId: input.presetId ?? "bold-viral",
      styleId: input.customBlueprint?.id,
      styleName: input.customBlueprint?.name,
      referenceFileName: input.referenceFileName,
      language: input.language ?? "auto",
      clipCountTarget: input.clipCountTarget ?? 3,
      llmProvider: llm?.name ?? "heuristic-offline",
      asrProvider: this.config.asr.provider,
      clips: [],
    };
    job = await this.updateJob(job, {}, input.onProgress);

    try {
      job = await this.updateJob(
        job,
        { stage: "ingesting", progress: 15, message: "Analyzing video metadata…" },
        input.onProgress,
      );
      const meta = await probeVideo(job.sourceVideoPath);
      if (!meta.hasAudio && this.config.asr.provider !== "mock") {
        throw new Error("Input video has no audio track for talking-head transcription.");
      }

      let activeBlueprint = input.customBlueprint;
      if (!activeBlueprint && input.referenceVideoPath) {
        job = await this.updateJob(
          job,
          {
            stage: "ingesting",
            progress: 26,
            message: "Analyzing reference video style (pacing, zoom & color)…",
          },
          input.onProgress,
        );
        const extracted = await extractReferenceStyle({
          referenceVideoPath: input.referenceVideoPath,
          workerUrl: this.config.asr.mlxWorkerUrl,
          workerApiKey: this.config.asr.workerApiKey,
          llm,
        });
        activeBlueprint = await this.store.saveStyle(extracted.blueprint);
        job = await this.updateJob(
          job,
          {
            styleId: activeBlueprint.id,
            styleName: activeBlueprint.name,
            referenceFileName:
              input.referenceFileName ?? path.basename(input.referenceVideoPath),
          },
          input.onProgress,
        );
      }

      job = await this.updateJob(
        job,
        {
          stage: "transcribing",
          progress: 38,
          sourceDurationMs: meta.durationMs,
          message: `Transcribing speech (${job.language}) via ${this.config.asr.provider}…`,
        },
        input.onProgress,
      );
      const transcript = await transcribeVideo(
        job.sourceVideoPath,
        this.store.jobDir(id),
        meta.durationMs,
        job.language,
        this.config,
      );
      await this.store.saveTranscript(id, transcript);

      job = await this.updateJob(
        job,
        {
          stage: "directing",
          progress: 68,
          asrProvider: transcript.provider,
          message: "Finding strongest hooks, zoom moments & captions…",
        },
        input.onProgress,
      );
      let clips = await selectClipsAndDirect({
        jobId: id,
        sourceVideoPath: job.sourceVideoPath,
        sourceWidth: meta.width,
        sourceHeight: meta.height,
        sourceDurationMs: meta.durationMs,
        transcript,
        prompt: job.prompt,
        presetId: job.presetId,
        blueprint: activeBlueprint,
        language: job.language,
        clipCountTarget: job.clipCountTarget,
        brollImages: input.brollImages,
        llm,
      });

      if (this.config.stock?.unsplashAccessKey) {
        clips = await enrichClipsWithUnsplash(clips, this.config.stock.unsplashAccessKey);
      }

      job = await this.updateJob(
        job,
        {
          stage: "guardrails",
          progress: 86,
          message: "Tracking active speaker & polishing captions…",
        },
        input.onProgress,
      );

      clips = await Promise.all(
        clips.map(async (c) => {
          const seg = c.segments[0];
          const reframeTrack = seg
            ? await analyzeReframeTrack({
                videoPath: job.sourceVideoPath,
                startMs: seg.sourceStartMs,
                endMs: seg.sourceEndMs,
                mode: c.blueprint.camera.reframeMode,
                workerUrl: this.config.asr.mlxWorkerUrl,
                workerApiKey: this.config.asr.workerApiKey,
              })
            : c.reframeTrack;

          const captionWords = await proofreadCaptionWords(
            c.captionWords,
            job.language,
            llm,
          );

          return { ...c, reframeTrack, captionWords };
        }),
      );

      job = await this.updateJob(
        job,
        {
          stage: "ready",
          progress: 100,
          message: `${clips.length} short clip${clips.length === 1 ? "" : "s"} ready for your approval.`,
          clips,
        },
        input.onProgress,
      );
      return job;
    } catch (err) {
      const errorMsg = err instanceof Error ? err.message : String(err);
      job = await this.updateJob(
        job,
        { stage: "failed", error: errorMsg, message: errorMsg },
        input.onProgress,
      );
      throw err;
    }
  }

  async applyCommand(
    jobId: string,
    clipId: string,
    command: string,
  ): Promise<{ job: JobRecord; clip: ClipEDL; patch: EDLPatch }> {
    const job = await this.store.getJob(jobId);
    if (!job) throw new Error(`Job not found: ${jobId}`);
    const idx = job.clips.findIndex((c) => c.clipId === clipId);
    if (idx < 0) throw new Error(`Clip not found: ${clipId}`);
    const current = job.clips[idx]!;

    const llm = createLLMClient(this.config);
    const patch = await interpretCommand(current, command, llm);
    const transcript = await this.store.getTranscript(jobId);

    await this.store.pushClipSnapshot(jobId, current);
    let updated = applyEDLPatch(
      current,
      patch,
      command,
      transcript?.words ?? [],
      job.sourceDurationMs,
    );

    if (patch.targetLanguage && (patch.targetLanguage === "hinglish" || patch.targetLanguage === "hi")) {
      updated = {
        ...updated,
        captionWords: await transliterateCaptionWords(
          updated.captionWords,
          patch.targetLanguage,
          llm,
        ),
      };
    }

    job.clips[idx] = updated;
    const savedJob = await this.store.saveJob(job);
    return { job: savedJob, clip: updated, patch };
  }

  async undoClip(jobId: string, clipId: string): Promise<{ job: JobRecord; clip: ClipEDL }> {
    const job = await this.store.getJob(jobId);
    if (!job) throw new Error(`Job not found: ${jobId}`);
    const idx = job.clips.findIndex((c) => c.clipId === clipId);
    if (idx < 0) throw new Error(`Clip not found: ${clipId}`);

    const previous = await this.store.popClipSnapshot(jobId, clipId);
    if (!previous) {
      return { job, clip: job.clips[idx]! };
    }

    job.clips[idx] = previous;
    const savedJob = await this.store.saveJob(job);
    return { job: savedJob, clip: previous };
  }

  async setClipStatus(
    jobId: string,
    clipId: string,
    status: ClipStatus,
  ): Promise<{ job: JobRecord; clip: ClipEDL }> {
    const job = await this.store.getJob(jobId);
    if (!job) throw new Error(`Job not found: ${jobId}`);
    const idx = job.clips.findIndex((c) => c.clipId === clipId);
    if (idx < 0) throw new Error(`Clip not found: ${clipId}`);
    const updated: ClipEDL = { ...job.clips[idx]!, status };
    job.clips[idx] = updated;
    const savedJob = await this.store.saveJob(job);
    return { job: savedJob, clip: updated };
  }

  async renderClip(
    jobId: string,
    clipId: string,
    opts?: { outDir?: string; remotionEntryPath?: string },
  ): Promise<{ job: JobRecord; clip: ClipEDL; result: RenderClipResult }> {
    const job = await this.store.getJob(jobId);
    if (!job) throw new Error(`Job not found: ${jobId}`);
    const idx = job.clips.findIndex((c) => c.clipId === clipId);
    if (idx < 0) throw new Error(`Clip not found: ${clipId}`);

    const clip = job.clips[idx]!;
    const outDir = opts?.outDir ?? this.config.exportDir ?? path.join(this.store.jobDir(jobId), "exports");
    await fs.mkdir(outDir, { recursive: true });
    const safeSlug = clip.title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "")
      .slice(0, 42) || clip.clipId;
    const outPath = path.join(outDir, `${clip.clipId}_${safeSlug}.mp4`);

    job.clips[idx] = { ...clip, status: "rendering" };
    await this.store.saveJob(job);

    try {
      const result = await renderClipToMp4({
        clip,
        outPath,
        tempDir: path.join(this.store.jobDir(jobId), "temp"),
        remotionEntryPath: opts?.remotionEntryPath,
      });
      const rendered: ClipEDL = {
        ...clip,
        status: "rendered",
        renderedVideoPath: result.outPath,
      };
      job.clips[idx] = rendered;
      const savedJob = await this.store.saveJob(job);
      return { job: savedJob, clip: rendered, result };
    } catch (err) {
      job.clips[idx] = { ...clip, status: "failed" };
      await this.store.saveJob(job);
      throw err;
    }
  }

  async renderApprovedClips(
    jobId: string,
    opts?: { outDir?: string; remotionEntryPath?: string },
  ): Promise<RenderClipResult[]> {
    const job = await this.store.getJob(jobId);
    if (!job) throw new Error(`Job not found: ${jobId}`);
    const targets = job.clips.filter(
      (c) => c.status === "approved" || c.status === "rendered",
    );
    const results: RenderClipResult[] = [];
    for (const c of targets) {
      const { result } = await this.renderClip(jobId, c.clipId, opts);
      results.push(result);
    }
    return results;
  }

  async transcribeVoiceCommand(opts: {
    buffer: Buffer;
    fileName: string;
    mimeType: string;
  }): Promise<{ text: string; provider: string }> {
    return transcribeAudioBuffer({
      ...opts,
      config: this.config,
    });
  }

  async extractAndSaveReferenceStyle(opts: {
    referenceVideoPath: string;
    name?: string;
  }) {
    const llm = createLLMClient(this.config);
    const extracted = await extractReferenceStyle({
      referenceVideoPath: opts.referenceVideoPath,
      name: opts.name,
      workerUrl: this.config.asr.mlxWorkerUrl,
      workerApiKey: this.config.asr.workerApiKey,
      llm,
    });
    const saved = await this.store.saveStyle(extracted.blueprint);
    return { ...extracted, blueprint: saved };
  }

  getInstagramStatus(): InstagramStatus {
    return getInstagramStatus(this.config.instagram);
  }

  async publishClipToInstagram(
    jobId: string,
    clipId: string,
    opts: { videoUrl: string; caption?: string; shareToFeed?: boolean },
  ): Promise<{ job: JobRecord; clip: ClipEDL; result: PublishResult }> {
    const job = await this.store.getJob(jobId);
    if (!job) throw new Error(`Job not found: ${jobId}`);
    const idx = job.clips.findIndex((c) => c.clipId === clipId);
    if (idx < 0) throw new Error(`Clip not found: ${clipId}`);

    const clip = job.clips[idx]!;
    const publisher = new InstagramReelsPublisher({ config: this.config.instagram });
    const result = await publisher.publishClip({
      clip,
      videoUrl: opts.videoUrl,
      caption: opts.caption,
      shareToFeed: opts.shareToFeed,
    });

    const updated: ClipEDL = {
      ...clip,
      instagramMediaId: result.externalId,
      instagramPermalink: result.permalink,
      publishedAt: new Date().toISOString(),
    };
    job.clips[idx] = updated;
    const savedJob = await this.store.saveJob(job);
    return { job: savedJob, clip: updated, result };
  }
}
