import crypto from "node:crypto";
import fs from "node:fs/promises";
import os from "node:os";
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
import type { LLMClient, LLMImagePart } from "./providers/llm.js";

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
  silenceRatio?: number; // 0..1 fraction of dead air measured
  audioRmsDb?: number;   // rough loudness energy
}

const HexColorSchema = z.string().regex(/^#[0-9a-fA-F]{6}$/);
const PillColorSchema = z
  .string()
  .regex(
    /^(#[0-9a-fA-F]{6}|rgba?\(\s*\d{1,3}\s*,\s*\d{1,3}\s*,\s*\d{1,3}(?:\s*,\s*(?:0|1|0?\.\d+))?\s*\))$/,
  )
  .nullable();

const StyleMoodInferenceSchema = z.object({
  name: z.string().min(1).max(40),
  tagline: z.string().min(1).max(120),
  basePreset: z.enum(["bold-viral", "clean-studio", "warm-podcast"]),
  captionActiveColor: HexColorSchema.optional(),
  captionBaseColor: HexColorSchema.optional(),
  captionEmphasisColor: HexColorSchema.optional(),
  captionOutlineColor: HexColorSchema.optional(),
  captionPillBg: PillColorSchema.optional(),
  captionFontSizePx: z.number().min(36).max(96).optional(),
  captionFontWeight: z.number().int().min(500).max(900).optional(),
  captionPositionYPercent: z.number().min(28).max(76).optional(),
  captionStrokePx: z.number().min(0).max(10).optional(),
  captionAnimation: z.enum(["spring-pop", "fade-rise", "highlight-slide"]).optional(),
  uppercase: z.boolean().optional(),
  wordsPerLine: z.number().int().min(1).max(6).optional(),
  reframeMode: z.enum(["center", "active-speaker", "podcast-split"]).optional(),
  zoomsPerMin: z.number().min(0).max(4).optional(),
  punchInScale: z.number().min(1.06).max(1.26).optional(),
  filmGrain: z.boolean().optional(),
  vignette: z.number().min(0).max(0.45).optional(),
  enableSfx: z.boolean().optional(),
  enableWordSfx: z.boolean().optional(),
  enableZoomOutClick: z.boolean().optional(),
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

  // Keep zooms genuinely restrained & purposeful (no dizzying zoom spam!)
  const silenceBonus =
    typeof s.silenceRatio === "number" ? (1 - s.silenceRatio) * 0.5 : 0;
  const computedZooms = clamp(
    Math.round((s.cutsPerMin * 0.1 + s.motionEnergy * 1.6 + silenceBonus) * 2) / 2,
    1.5,
    3.5,
  );
  const zoomsPerMin =
    typeof opts.llmHint?.zoomsPerMin === "number"
      ? clamp(opts.llmHint.zoomsPerMin, 0, 4)
      : computedZooms;
  const punchInScale = clamp(
    opts.llmHint?.punchInScale ?? 1.12 + s.motionEnergy * 0.1,
    1.08,
    1.26,
  );
  const derivedGap =
    typeof s.silenceRatio === "number" && s.silenceRatio < 0.14
      ? 260
      : 520 - Math.min(20, s.cutsPerMin) * 10;
  const maxSilenceGapMs = Math.round(clamp(derivedGap, 220, 500));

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
      fontSizePx: opts.llmHint?.captionFontSizePx
        ? Math.round(clamp(opts.llmHint.captionFontSizePx, 36, 96))
        : bp.captions.fontSizePx,
      fontWeight: opts.llmHint?.captionFontWeight ?? bp.captions.fontWeight,
      uppercase: opts.llmHint?.uppercase ?? bp.captions.uppercase,
      wordsPerLine: opts.llmHint?.wordsPerLine ?? bp.captions.wordsPerLine,
      positionYPercent: opts.llmHint?.captionPositionYPercent
        ? Math.round(clamp(opts.llmHint.captionPositionYPercent, 28, 76))
        : bp.captions.positionYPercent,
      strokePx:
        typeof opts.llmHint?.captionStrokePx === "number"
          ? clamp(opts.llmHint.captionStrokePx, 0, 10)
          : bp.captions.strokePx,
      animation: opts.llmHint?.captionAnimation ?? bp.captions.animation,
      colors: {
        ...bp.captions.colors,
        base: opts.llmHint?.captionBaseColor ?? bp.captions.colors.base,
        active: opts.llmHint?.captionActiveColor ?? bp.captions.colors.active,
        emphasis: opts.llmHint?.captionEmphasisColor ?? bp.captions.colors.emphasis,
        outline: opts.llmHint?.captionOutlineColor ?? bp.captions.colors.outline,
        pillBg:
          opts.llmHint?.captionPillBg !== undefined
            ? opts.llmHint.captionPillBg
            : bp.captions.colors.pillBg,
      },
    },
    camera: {
      ...bp.camera,
      reframeMode: opts.llmHint?.reframeMode ?? bp.camera.reframeMode,
      zoomsPerMin,
      punchInScale: Number(punchInScale.toFixed(2)),
      slowZoomScale: Number(clamp(punchInScale - 0.06, 1.04, 1.14).toFixed(2)),
    },
    color: {
      preset: inferColorPreset(s),
      brightness: Number(brightness.toFixed(2)),
      contrast: Number(contrast.toFixed(2)),
      saturation: Number(saturation.toFixed(2)),
      warmth: Number(warmth.toFixed(2)),
      vignette:
        typeof opts.llmHint?.vignette === "number"
          ? Number(clamp(opts.llmHint.vignette, 0, 0.45).toFixed(2))
          : baseId === "warm-podcast"
            ? 0.24
            : baseId === "bold-viral"
              ? 0.18
              : 0.12,
      // Always apply subtle readability polish beyond raw reference
      bottomGradient: true,
      filmGrain:
        typeof opts.llmHint?.filmGrain === "boolean"
          ? opts.llmHint.filmGrain
          : baseId === "warm-podcast" || s.avgContrast > 0.65,
    },
    audio: {
      ...bp.audio,
      voiceCleanup: "light",
      enableSfx: opts.llmHint?.enableSfx ?? s.cutsPerMin >= 8,
      enableWordSfx: opts.llmHint?.enableWordSfx ?? opts.llmHint?.enableSfx ?? s.cutsPerMin >= 12,
      enableZoomOutClick: opts.llmHint?.enableZoomOutClick ?? true,
      sfxGainDb: s.cutsPerMin >= 16 ? -15 : -17,
    },
  });
}

async function measureSignalsWithFfmpeg(videoPath: string): Promise<ReferenceSignals> {
  const meta = await probeVideo(videoPath);
  const sampleSec = Math.min(45, Math.max(2, meta.durationMs / 1000));

  // 1. Estimate scene & punch-zoom cuts via tuned scene score threshold (0.24 catches fast zooms)
  let cutCount = 0;
  try {
    const { stderr } = await runProcess("ffmpeg", [
      "-hide_banner",
      "-t",
      sampleSec.toFixed(2),
      "-i",
      videoPath,
      "-vf",
      "select='gt(scene,0.24)',showinfo",
      "-f",
      "null",
      "-",
    ]);
    const matches = stderr.match(/pts_time:/g);
    cutCount = matches ? matches.length : 0;
  } catch {
    cutCount = 0;
  }

  // 1b. Measure speech pacing (dead-air silence ratio) & RMS energy from audio track
  let silenceRatio: number | undefined;
  let audioRmsDb: number | undefined;
  if (meta.hasAudio) {
    try {
      const { stderr: silErr } = await runProcess("ffmpeg", [
        "-hide_banner",
        "-t",
        Math.min(35, sampleSec).toFixed(2),
        "-i",
        videoPath,
        "-af",
        "silencedetect=noise=-32dB:d=0.35,astats=metadata=0:reset=0",
        "-f",
        "null",
        "-",
      ]);
      const durMatches = [...silErr.matchAll(/silence_duration:\s*([0-9.]+)/g)];
      const totalSilence = durMatches.reduce((acc, m) => acc + (Number(m[1]) || 0), 0);
      silenceRatio = clamp(totalSilence / Math.max(1, Math.min(35, sampleSec)), 0, 1);

      const rmsMatch = silErr.match(/RMS level dB:\s*(-?[0-9.]+)/);
      if (rmsMatch?.[1]) {
        const val = Number(rmsMatch[1]);
        if (Number.isFinite(val)) audioRmsDb = val;
      }
    } catch {
      // Optional signal — keep undefined if audio analysis fails
    }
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
  const densityBoost =
    typeof silenceRatio === "number" && silenceRatio < 0.16 ? 0.12 : 0;
  const motionEnergy = clamp(cutsPerMin / 26 + densityBoost, 0.15, 0.96);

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
    ...(typeof silenceRatio === "number"
      ? { silenceRatio: Number(silenceRatio.toFixed(3)) }
      : {}),
    ...(typeof audioRmsDb === "number"
      ? { audioRmsDb: Number(audioRmsDb.toFixed(1)) }
      : {}),
  };
}

function isRemoteWorker(workerUrl: string): boolean {
  try {
    const h = new URL(workerUrl).hostname.toLowerCase();
    return h !== "localhost" && h !== "127.0.0.1" && h !== "::1";
  } catch {
    return false;
  }
}

async function extractReferenceKeyframes(
  videoPath: string,
  durationMs: number,
  count = 5,
): Promise<LLMImagePart[]> {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "lexic-ref-frames-"));
  const parts: LLMImagePart[] = [];
  const safeDurSec = Math.max(2, Math.min(60, durationMs / 1000));
  const slots = Array.from({ length: count }, (_, i) =>
    Number((((i + 0.5) / count) * safeDurSec).toFixed(2)),
  );

  try {
    for (let i = 0; i < slots.length; i++) {
      const outPath = path.join(tmpDir, `frame_${i}.jpg`);
      try {
        await runProcess("ffmpeg", [
          "-y",
          "-ss",
          String(slots[i]),
          "-i",
          videoPath,
          "-frames:v",
          "1",
          "-vf",
          "scale=512:-2",
          "-q:v",
          "4",
          outPath,
        ]);
        const bytes = await fs.readFile(outPath);
        if (bytes.byteLength > 500 && bytes.byteLength < 600_000) {
          parts.push({
            mimeType: "image/jpeg",
            base64: bytes.toString("base64"),
          });
        }
      } catch {
        // Skip individual frame extraction errors cleanly
      }
    }
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true }).catch(() => undefined);
  }
  return parts;
}

async function trySidecarSignals(
  videoPath: string,
  workerUrl: string,
  workerApiKey?: string,
): Promise<Partial<ReferenceSignals> | null> {
  const baseUrl = workerUrl.replace(/\/$/, "");
  const remote = isRemoteWorker(baseUrl);
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let proxyPath: string | null = null;
  try {
    let res: Response;
    if (remote) {
      proxyPath = path.join(
        os.tmpdir(),
        `lexic_style_proxy_${crypto.randomBytes(6).toString("hex")}.mp4`,
      );
      await runProcess("ffmpeg", [
        "-y",
        "-i",
        videoPath,
        "-t",
        "35",
        "-an",
        "-vf",
        "fps=3,scale=360:-2",
        "-c:v",
        "libx264",
        "-preset",
        "ultrafast",
        "-crf",
        "32",
        "-pix_fmt",
        "yuv420p",
        proxyPath,
      ]);
      const buf = await fs.readFile(proxyPath);
      const form = new FormData();
      form.append(
        "video",
        new Blob([new Uint8Array(buf)], { type: "video/mp4" }),
        "ref_proxy.mp4",
      );
      const headers: Record<string, string> = {};
      if (workerApiKey) headers["X-Worker-Key"] = workerApiKey;
      timer = setTimeout(() => controller.abort(), 20_000);
      res = await fetch(`${baseUrl}/analyze-style-upload`, {
        method: "POST",
        headers,
        signal: controller.signal,
        body: form,
      });
    } else {
      const headers: Record<string, string> = { "Content-Type": "application/json" };
      if (workerApiKey) headers["X-Worker-Key"] = workerApiKey;
      timer = setTimeout(() => controller.abort(), 8_000);
      res = await fetch(`${baseUrl}/analyze-style`, {
        method: "POST",
        headers,
        signal: controller.signal,
        body: JSON.stringify({ video_path: videoPath }),
      });
    }
    if (!res.ok) {
      console.warn(`Reference sidecar returned HTTP ${res.status}`);
      return null;
    }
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
  } catch (err) {
    console.warn("Reference sidecar skipped:", err instanceof Error ? err.message : err);
    return null;
  } finally {
    if (timer) clearTimeout(timer);
    if (proxyPath) {
      await fs.rm(proxyPath, { force: true }).catch(() => undefined);
    }
  }
}

export async function extractReferenceStyle(opts: {
  referenceVideoPath: string;
  name?: string;
  workerUrl: string;
  workerApiKey?: string;
  llm: LLMClient | null;
}): Promise<{
  blueprint: StyleBlueprint;
  signals: ReferenceSignals;
  analyzer: "ffmpeg" | "ffmpeg+sidecar" | "ffmpeg+vision" | "ffmpeg+sidecar+vision";
}> {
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

  // Extract 5 real JPEG keyframes so Gemini Vision can ACTUALLY SEE captions, colors, layout & framing!
  const useVision = Boolean(opts.llm && opts.llm.supportsVision !== false);
  const keyframes = useVision
    ? await extractReferenceKeyframes(opts.referenceVideoPath, signals.durationMs, 5)
    : [];

  let llmHint: z.infer<typeof StyleMoodInferenceSchema> | null = null;
  if (opts.llm) {
    try {
      const raw = await opts.llm.completeJson({
        system: `You are Lexic's senior video editor cloning a REFERENCE SHORT VIDEO with surgical precision.
${keyframes.length > 0 ? `You are given ${keyframes.length} real keyframes sampled across the reference video. Visually inspect them carefully:` : "Analyze the measured metrics carefully:"}
- Exact **caption highlight/active color**, base text color, emphasis color, outline color, and whether captions sit inside a dark/colored **pill box** (`captionPillBg`).
- Exact **caption font size** (36–96px on a 1080×1920 canvas), **weight**, **stroke**, **vertical position** (`positionYPercent`: 28=upper, 50=center, 70=lower-third), **uppercase vs sentence case**, and **words per line** (1–6).
- Exact **framing** (`active-speaker` single talking head, `podcast-split` stacked 2-speaker, or `center`).
- Exact **zoom restraint** (`zoomsPerMin`: keep 0–4 max! Only recommend punchy zooms when the reference actually uses zoom cuts — never spam zooms).
- Exact **film grain**, **vignette**, and **SFX restraint**.

Return STRICT JSON matching:
{
  "name": "2-3 word catchy style name",
  "tagline": "short 1-line description of cloned style & pacing",
  "basePreset": "bold-viral" | "clean-studio" | "warm-podcast",
  "captionActiveColor": "#RRGGBB",
  "captionBaseColor": "#RRGGBB",
  "captionEmphasisColor": "#RRGGBB",
  "captionOutlineColor": "#RRGGBB",
  "captionPillBg": "rgba(r,g,b,a)" | null,
  "captionFontSizePx": 36..96,
  "captionFontWeight": 500..900,
  "captionPositionYPercent": 28..76,
  "captionStrokePx": 0..10,
  "captionAnimation": "spring-pop" | "fade-rise" | "highlight-slide",
  "uppercase": boolean,
  "wordsPerLine": 1..6,
  "reframeMode": "active-speaker" | "podcast-split" | "center",
  "zoomsPerMin": 0..4,
  "punchInScale": 1.06..1.26,
  "filmGrain": boolean,
  "vignette": 0..0.45,
  "enableSfx": boolean,
  "enableWordSfx": boolean,
  "enableZoomOutClick": boolean
}`,
        user: `Reference filename: ${path.basename(opts.referenceVideoPath)}
User requested name: ${opts.name ?? "(auto)"}
Measured FFmpeg/CV signals:
- duration: ${(signals.durationMs / 1000).toFixed(1)}s (${signals.width}x${signals.height} @ ${signals.fps}fps)
- cutsPerMin: ${signals.cutsPerMin}
- motionEnergy (0-1): ${signals.motionEnergy}
- avgBrightness (0-1): ${signals.avgBrightness}
- avgSaturation (0-1): ${signals.avgSaturation}
- avgContrast (0-1): ${signals.avgContrast}
- warmth (-0.22 cool .. +0.22 warm): ${signals.warmth}${
          typeof signals.silenceRatio === "number"
            ? `\n- silenceRatio (0=nonstop punchy .. 1=very quiet): ${signals.silenceRatio}`
            : ""
        }${
          typeof signals.audioRmsDb === "number"
            ? `\n- audioRmsDb: ${signals.audioRmsDb} dB`
            : ""
        }`,
        temperature: 0.2,
        images: keyframes.length > 0 ? keyframes : undefined,
      });
      llmHint = StyleMoodInferenceSchema.parse(raw);
    } catch (err) {
      console.warn(
        "Reference vision analysis fallback to signals:",
        err instanceof Error ? err.message : err,
      );
      llmHint = null;
    }
  }

  const blueprint = buildBlueprintFromSignals({
    signals,
    refPath: opts.referenceVideoPath,
    name: opts.name,
    llmHint,
  });

  const analyzer =
    sidecarSignals && keyframes.length > 0 && llmHint
      ? "ffmpeg+sidecar+vision"
      : keyframes.length > 0 && llmHint
        ? "ffmpeg+vision"
        : sidecarSignals
          ? "ffmpeg+sidecar"
          : "ffmpeg";

  console.info(
    `[Lexic Reference] analyzer=${analyzer} frames=${keyframes.length} style="${blueprint.name}" active=${blueprint.captions.colors.active} y=${blueprint.captions.positionYPercent}% zooms=${blueprint.camera.zoomsPerMin}/min cuts=${signals.cutsPerMin}/min`,
  );

  return {
    blueprint,
    signals,
    analyzer,
  };
}
