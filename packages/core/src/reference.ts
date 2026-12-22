import crypto from "node:crypto";
import path from "node:path";
import {
  type ColorPreset,
  type PresetId,
  type StyleBlueprint,
  StyleBlueprintSchema,
  getPreset,
} from "@lexic/schema";
import { z } from "zod";
import { probeVideo, runProcess } from "./ffmpeg.js";
import type { LLMClient } from "./providers/llm.js";

export interface ReferenceSignals {
  durationMs: number;
  width: number;
  height: number;
  fps: number;
  cutsPerMin: number;
  avgBrightness: number; // 0..1
  avgSaturation: number; // 0..1
  avgContrast: number;   // 0..1
  warmth: number;        // -0.25..0.25
  motionEnergy: number;  // 0..1
}

const StyleMoodInferenceSchema = z.object({
  name: z.string().min(1).max(40),
  tagline: z.string().min(1).max(120),
  basePreset: z.enum(["bold-viral", "clean-studio", "warm-podcast"]),
  captionActiveColor: z
    .string()
    .regex(/^#[0-9a-fA-F]{6}$/)
    .optional(),
  uppercase: z.boolean().optional(),
  wordsPerLine: z.number().int().min(1).max(6).optional(),
  enableSfx: z.boolean().optional(),
});

function clamp(v: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, v));
}

function inferBasePreset(s: ReferenceSignals): PresetId {
  if (s.cutsPerMin >= 14 || s.motionEnergy >= 0.55 || s.avgContrast >= 0.62) {
    return "bold-viral";
  }
  if (s.warmth >= 0.05) {
    return "warm-podcast";
  }
  return "clean-studio";
}

function inferColorPreset(s: ReferenceSignals): ColorPreset {
  if (s.avgSaturation < 0.08) return "bw-punch";
  if (s.warmth >= 0.06) return "warm-podcast";
  if (s.warmth <= -0.05) return "cool-studio";
  if (s.avgContrast >= 0.58) return "crisp-contrast";
  return "natural";
}

/**
 * Deterministically converts measured reference video signals into a valid StyleBlueprint.
 */
export function buildBlueprintFromSignals(opts: {
  signals: ReferenceSignals;
  refPath: string;
  name?: string;
  id?: string;
  llmHint?: z.infer<typeof StyleMoodInferenceSchema> | null;
}): StyleBlueprint {
  const s = opts.signals;
  const baseId: PresetId = opts.llmHint?.basePreset ?? inferBasePreset(s);
  const bp = getPreset(baseId);

  const brightness = clamp(0.92 + s.avgBrightness * 0.22, 0.85, 1.18);
  const contrast = clamp(0.95 + s.avgContrast * 0.32, 0.92, 1.28);
  const saturation =
    s.avgSaturation < 0.08
      ? 0
      : clamp(0.8 + s.avgSaturation * 0.65, 0.82, 1.35);
  const warmth = clamp(s.warmth, -0.2, 0.22);

  // Higher cut cadence -> punchier zooms & tighter silence gaps
  const zoomsPerMin = clamp(
    Math.round((s.cutsPerMin * 0.35 + s.motionEnergy * 4) * 2) / 2,
    2,
    7,
  );
  const punchInScale = clamp(1.08 + s.motionEnergy * 0.16, 1.08, 1.24);
  const maxSilenceGapMs = Math.round(
    clamp(520 - Math.min(20, s.cutsPerMin) * 10, 260, 520),
  );

  const baseName =
    opts.llmHint?.name ??
    opts.name ??
    `Ref: ${path.basename(opts.refPath, path.extname(opts.refPath)).slice(0, 24)}`;

  const tagline =
    opts.llmHint?.tagline ??
    `${Math.round(s.cutsPerMin)} cuts/min · ${inferColorPreset(s).replace("-", " ")} look · ${zoomsPerMin} zooms/min`;

  const bpId =
    opts.id ??
    `ref_${crypto.randomBytes(4).toString("hex")}`;

  return StyleBlueprintSchema.parse({
    ...bp,
    id: bpId,
    name: baseName,
    tagline,
    source: { type: "reference_video", refPath: opts.refPath },
    pacing: {
      ...bp.pacing,
      maxSilenceGapMs,
    },
    captions: {
      ...bp.captions,
      uppercase: opts.llmHint?.uppercase ?? bp.captions.uppercase,
      wordsPerLine: opts.llmHint?.wordsPerLine ?? bp.captions.wordsPerLine,
      colors: {
        ...bp.captions.colors,
        active: opts.llmHint?.captionActiveColor ?? bp.captions.colors.active,
      },
    },
    camera: {
      ...bp.camera,
      zoomsPerMin,
      punchInScale: Number(punchInScale.toFixed(2)),
      slowZoomScale: Number(clamp(punchInScale - 0.08, 1.04, 1.16).toFixed(2)),
    },
    color: {
      preset: inferColorPreset(s),
      brightness: Number(brightness.toFixed(2)),
      contrast: Number(contrast.toFixed(2)),
      saturation: Number(saturation.toFixed(2)),
      warmth: Number(warmth.toFixed(2)),
      vignette: baseId === "warm-podcast" ? 0.24 : baseId === "bold-viral" ? 0.18 : 0.12,
    },
    audio: {
      ...bp.audio,
      enableSfx: opts.llmHint?.enableSfx ?? s.cutsPerMin >= 10,
    },
  });
}

async function measureSignalsWithFfmpeg(videoPath: string): Promise<ReferenceSignals> {
  const meta = await probeVideo(videoPath);
  const sampleSec = Math.min(45, Math.max(2, meta.durationMs / 1000));

  // 1. Estimate scene cuts via FFmpeg scene score threshold
  let cutCount = 0;
  try {
    const { stderr } = await runProcess("ffmpeg", [
      "-hide_banner",
      "-t",
      sampleSec.toFixed(2),
      "-i",
      videoPath,
      "-vf",
      "select='gt(scene,0.28)',showinfo",
      "-f",
      "null",
      "-",
    ]);
    const matches = stderr.match(/pts_time:/g);
    cutCount = matches ? matches.length : 0;
  } catch {
    cutCount = 0;
  }

  // 2. Measure average luma, saturation & RGB warmth via FFmpeg signalstats + colorbalance hint
  let avgBrightness = 0.5;
  let avgSaturation = 0.35;
  let avgContrast = 0.5;
  let warmth = 0;

  try {
    const { stdout, stderr } = await runProcess("ffmpeg", [
      "-hide_banner",
      "-t",
      Math.min(20, sampleSec).toFixed(2),
      "-i",
      videoPath,
      "-vf",
      "fps=1,signalstats,metadata=print:file=-",
      "-f",
      "null",
      "-",
    ]);
    const statsText = `${stdout}\n${stderr}`;

    const parseMean = (key: string): number | null => {
      const re = new RegExp(`lavfi\\.signalstats\\.${key}=([0-9.]+)`, "g");
      const vals: number[] = [];
      let m: RegExpExecArray | null;
      while ((m = re.exec(statsText)) !== null) {
        vals.push(Number(m[1]));
      }
      if (vals.length === 0) return null;
      return vals.reduce((a, b) => a + b, 0) / vals.length;
    };

    const yAvg = parseMean("YAVG");
    const yLow = parseMean("YLOW");
    const yHigh = parseMean("YHIGH");
    const satAvg = parseMean("SATAVG");
    const uAvg = parseMean("UAVG");
    const vAvg = parseMean("VAVG");

    if (yAvg !== null) avgBrightness = clamp(yAvg / 255, 0, 1);
    if (yLow !== null && yHigh !== null) {
      avgContrast = clamp((yHigh - yLow) / 220, 0, 1);
    }
    if (satAvg !== null) avgSaturation = clamp(satAvg / 90, 0, 1);
    // In YUV, higher V = warmer (red), higher U = cooler (blue)
    if (uAvg !== null && vAvg !== null) {
      warmth = clamp((vAvg - uAvg) / 90, -0.22, 0.22);
    }
  } catch {
    // Keep neutral defaults if signalstats fails on an exotic codec
  }

  const cutsPerMin = clamp((cutCount / Math.max(1, sampleSec)) * 60, 0, 60);
  const motionEnergy = clamp(cutsPerMin / 28, 0.15, 0.95);

  return {
    durationMs: meta.durationMs,
    width: meta.width,
    height: meta.height,
    fps: meta.fps,
    cutsPerMin: Number(cutsPerMin.toFixed(1)),
    avgBrightness: Number(avgBrightness.toFixed(3)),
    avgSaturation: Number(avgSaturation.toFixed(3)),
    avgContrast: Number(avgContrast.toFixed(3)),
    warmth: Number(warmth.toFixed(3)),
    motionEnergy: Number(motionEnergy.toFixed(3)),
  };
}

async function trySidecarSignals(
  videoPath: string,
  workerUrl: string,
  workerApiKey?: string,
): Promise<Partial<ReferenceSignals> | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 6000);
  try {
    const headers: Record<string, string> = { "Content-Type": "application/json" };
    if (workerApiKey) headers["X-Worker-Key"] = workerApiKey;
    const res = await fetch(`${workerUrl.replace(/\/$/, "")}/analyze-style`, {
      method: "POST",
      headers,
      signal: controller.signal,
      body: JSON.stringify({ video_path: videoPath }),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as {
      cuts_per_min?: number;
      avg_brightness?: number;
      avg_saturation?: number;
      avg_contrast?: number;
      warmth?: number;
      motion_energy?: number;
    };
    return {
      ...(typeof data.cuts_per_min === "number" ? { cutsPerMin: data.cuts_per_min } : {}),
      ...(typeof data.avg_brightness === "number" ? { avgBrightness: data.avg_brightness } : {}),
      ...(typeof data.avg_saturation === "number" ? { avgSaturation: data.avg_saturation } : {}),
      ...(typeof data.avg_contrast === "number" ? { avgContrast: data.avg_contrast } : {}),
      ...(typeof data.warmth === "number" ? { warmth: data.warmth } : {}),
      ...(typeof data.motion_energy === "number" ? { motionEnergy: data.motion_energy } : {}),
    };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export async function extractReferenceStyle(opts: {
  referenceVideoPath: string;
  name?: string;
  workerUrl: string;
  workerApiKey?: string;
  llm: LLMClient | null;
}): Promise<{ blueprint: StyleBlueprint; signals: ReferenceSignals; analyzer: "ffmpeg" | "ffmpeg+sidecar" }> {
  const ffSignals = await measureSignalsWithFfmpeg(opts.referenceVideoPath);
  const sidecarSignals = await trySidecarSignals(
    opts.referenceVideoPath,
    opts.workerUrl,
    opts.workerApiKey,
  );

  const signals: ReferenceSignals = {
    ...ffSignals,
    ...(sidecarSignals ?? {}),
  };

  let llmHint: z.infer<typeof StyleMoodInferenceSchema> | null = null;
  if (opts.llm) {
    try {
      const raw = await opts.llm.completeJson({
        system: `You convert measured short-video editing metrics into a concise reusable StyleBlueprint summary.
Return STRICT JSON:
{
  "name": "2-3 word catchy style name",
  "tagline": "short 1-line description of pacing & mood",
  "basePreset": "bold-viral" | "clean-studio" | "warm-podcast",
  "captionActiveColor": "#RRGGBB",
  "uppercase": boolean,
  "wordsPerLine": 2..5,
  "enableSfx": boolean
}`,
        user: `Reference filename: ${path.basename(opts.referenceVideoPath)}
User requested name: ${opts.name ?? "(auto)"}
Measured metrics:
- cutsPerMin: ${signals.cutsPerMin}
- motionEnergy (0-1): ${signals.motionEnergy}
- avgBrightness (0-1): ${signals.avgBrightness}
- avgSaturation (0-1): ${signals.avgSaturation}
- avgContrast (0-1): ${signals.avgContrast}
- warmth (-0.22 cool .. +0.22 warm): ${signals.warmth}`,
        temperature: 0.3,
      });
      llmHint = StyleMoodInferenceSchema.parse(raw);
    } catch {
      llmHint = null;
    }
  }

  const blueprint = buildBlueprintFromSignals({
    signals,
    refPath: opts.referenceVideoPath,
    name: opts.name,
    llmHint,
  });

  return {
    blueprint,
    signals,
    analyzer: sidecarSignals ? "ffmpeg+sidecar" : "ffmpeg",
  };
}
