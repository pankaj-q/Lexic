import { spawn } from "node:child_process";
import fs from "node:fs/promises";
import path from "node:path";

export interface VideoMetadata {
  durationMs: number;
  width: number;
  height: number;
  fps: number;
  hasAudio: boolean;
  codec: string;
}

export function runProcess(
  cmd: string,
  args: string[],
): Promise<{ stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, { stdio: ["ignore", "pipe", "pipe"] });
    const MAX_STDERR_CHARS = 32_000;
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (d) => {
      stdout += String(d);
    });
    child.stderr.on("data", (d) => {
      stderr += String(d);
      if (stderr.length > MAX_STDERR_CHARS) {
        stderr = stderr.slice(-MAX_STDERR_CHARS);
      }
    });
    child.on("error", (err) => reject(err));
    child.on("close", (code) => {
      if (code === 0) {
        resolve({ stdout, stderr });
      } else {
        reject(new Error(`${cmd} exited with code ${code}: ${stderr.slice(-800)}`));
      }
    });
  });
}

export async function checkFfmpeg(): Promise<{
  ok: boolean;
  version?: string;
  error?: string;
}> {
  try {
    const { stdout } = await runProcess("ffmpeg", ["-version"]);
    const firstLine = stdout.split("\n")[0]?.trim() ?? "ffmpeg available";
    return { ok: true, version: firstLine };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

export async function probeVideo(filePath: string): Promise<VideoMetadata> {
  const { stdout } = await runProcess("ffprobe", [
    "-v",
    "error",
    "-print_format",
    "json",
    "-show_format",
    "-show_streams",
    filePath,
  ]);
  const parsed = JSON.parse(stdout) as {
    format?: { duration?: string };
    streams?: Array<{
      codec_type?: string;
      codec_name?: string;
      width?: number;
      height?: number;
      r_frame_rate?: string;
    }>;
  };

  const videoStream = parsed.streams?.find((s) => s.codec_type === "video");
  const audioStream = parsed.streams?.find((s) => s.codec_type === "audio");
  if (!videoStream) {
    throw new Error(`No video stream found in ${filePath}`);
  }

  let fps = 30;
  if (videoStream.r_frame_rate && videoStream.r_frame_rate.includes("/")) {
    const [num, den] = videoStream.r_frame_rate.split("/").map(Number);
    if (num && den) fps = Math.round((num / den) * 100) / 100;
  }

  const durationSec = Number(parsed.format?.duration ?? 0);
  return {
    durationMs: Math.max(0, Math.round(durationSec * 1000)),
    width: videoStream.width ?? 1920,
    height: videoStream.height ?? 1080,
    fps: fps > 0 && fps <= 120 ? fps : 30,
    hasAudio: Boolean(audioStream),
    codec: videoStream.codec_name ?? "unknown",
  };
}

export async function extractAudioForAsr(
  videoPath: string,
  outPath: string,
): Promise<string> {
  await fs.mkdir(path.dirname(outPath), { recursive: true });
  await runProcess("ffmpeg", [
    "-y",
    "-i",
    videoPath,
    "-vn",
    "-ac",
    "1",
    "-ar",
    "16000",
    "-c:a",
    "libmp3lame",
    "-b:a",
    "48k",
    outPath,
  ]);
  return outPath;
}

export async function chunkAudioIfNeeded(
  audioPath: string,
  outDir: string,
  maxBytes = 23 * 1024 * 1024,
  chunkDurationSec = 600,
): Promise<Array<{ path: string; offsetMs: number }>> {
  const stat = await fs.stat(audioPath);
  if (stat.size <= maxBytes) {
    return [{ path: audioPath, offsetMs: 0 }];
  }

  await fs.mkdir(outDir, { recursive: true });
  const pattern = path.join(outDir, "chunk_%03d.mp3");
  await runProcess("ffmpeg", [
    "-y",
    "-i",
    audioPath,
    "-f",
    "segment",
    "-segment_time",
    String(chunkDurationSec),
    "-c",
    "copy",
    pattern,
  ]);

  const files = (await fs.readdir(outDir))
    .filter((f) => f.startsWith("chunk_") && f.endsWith(".mp3"))
    .sort();

  return files.map((file, idx) => ({
    path: path.join(outDir, file),
    offsetMs: idx * chunkDurationSec * 1000,
  }));
}

export function buildVoiceAudioFilter(opts: {
  voiceCleanup?: "off" | "light" | "strong";
  normalizeAudio?: boolean;
  targetLufs?: number;
}): string | null {
  const filters: string[] = [];
  const cleanup = opts.voiceCleanup ?? "light";

  if (cleanup === "light") {
    // Clean podcast voice chain: remove rumble/AC hum, gentle adaptive denoise, subtle presence EQ & leveling
    filters.push(
      "highpass=f=85",
      "afftdn=nr=10:nf=-28:tn=1",
      "equalizer=f=3200:t=q:w=1.2:g=2.5",
      "acompressor=threshold=-20dB:ratio=2.8:attack=12:release=140:makeup=2",
    );
  } else if (cleanup === "strong") {
    // Stronger cleanup for noisy cafe/fan/outdoor talking-head recordings
    filters.push(
      "highpass=f=100",
      "afftdn=nr=18:nf=-22:tn=1",
      "equalizer=f=220:t=q:w=1.0:g=-2",
      "equalizer=f=3200:t=q:w=1.2:g=3.2",
      "acompressor=threshold=-22dB:ratio=3.5:attack=10:release=120:makeup=3",
    );
  }

  if (opts.normalizeAudio !== false) {
    filters.push(
      `loudnorm=I=${opts.targetLufs ?? -14}:TP=-1.5:LRA=${cleanup === "strong" ? 9 : 11}`,
    );
  }

  return filters.length > 0 ? filters.join(",") : null;
}

export async function createClipSlice(opts: {
  sourceVideoPath: string;
  outPath: string;
  startMs: number;
  endMs: number;
  normalizeAudio?: boolean;
  voiceCleanup?: "off" | "light" | "strong";
  targetLufs?: number;
  fps?: number;
}): Promise<string> {
  await fs.mkdir(path.dirname(opts.outPath), { recursive: true });
  const startSec = Math.max(0, opts.startMs / 1000);
  const durationSec = Math.max(0.5, (opts.endMs - opts.startMs) / 1000);
  const args = [
    "-y",
    "-ss",
    startSec.toFixed(3),
    "-i",
    opts.sourceVideoPath,
    "-t",
    durationSec.toFixed(3),
    "-c:v",
    "libx264",
    "-preset",
    "ultrafast",
    "-crf",
    "18",
    "-pix_fmt",
    "yuv420p",
    "-r",
    String(opts.fps ?? 30),
    "-movflags",
    "+faststart",
  ];

  const audioFilter = buildVoiceAudioFilter({
    voiceCleanup: opts.voiceCleanup,
    normalizeAudio: opts.normalizeAudio,
    targetLufs: opts.targetLufs,
  });
  if (audioFilter) {
    args.push("-af", audioFilter);
  }

  args.push("-c:a", "aac", "-b:a", "160k", "-ar", "48000", opts.outPath);
  await runProcess("ffmpeg", args);
  return opts.outPath;
}

export async function concatClipSegments(opts: {
  segmentPaths: string[];
  outPath: string;
}): Promise<string> {
  if (opts.segmentPaths.length === 1) {
    await fs.copyFile(opts.segmentPaths[0]!, opts.outPath);
    return opts.outPath;
  }
  await fs.mkdir(path.dirname(opts.outPath), { recursive: true });
  const listPath = `${opts.outPath}.concat.txt`;
  const lines = opts.segmentPaths
    .map((p) => `file '${p.replace(/'/g, "'\\''")}'`)
    .join("\n");
  await fs.writeFile(listPath, lines, "utf8");
  try {
    await runProcess("ffmpeg", [
      "-y",
      "-f",
      "concat",
      "-safe",
      "0",
      "-i",
      listPath,
      "-c",
      "copy",
      "-movflags",
      "+faststart",
      opts.outPath,
    ]);
  } finally {
    await fs.rm(listPath, { force: true }).catch(() => undefined);
  }
  return opts.outPath;
}

export async function mixSfxIntoVideo(opts: {
  videoPath: string;
  outPath: string;
  sfx: Array<{ filePath: string; atMs: number; gainDb: number }>;
}): Promise<string> {
  if (opts.sfx.length === 0) {
    return opts.videoPath;
  }
  await fs.mkdir(path.dirname(opts.outPath), { recursive: true });

  const args: string[] = ["-y", "-i", opts.videoPath];
  const filterParts: string[] = [];
  const mixInputs: string[] = ["[0:a]"];

  opts.sfx.forEach((ev, idx) => {
    const inputIdx = idx + 1;
    args.push("-i", ev.filePath);
    const delayMs = Math.max(0, Math.round(ev.atMs));
    const tag = `[s${inputIdx}]`;
    filterParts.push(
      `[${inputIdx}:a]volume=${ev.gainDb}dB,adelay=${delayMs}|${delayMs}${tag}`,
    );
    mixInputs.push(tag);
  });

  const filterComplex = `${filterParts.join(";")};${mixInputs.join("")}amix=inputs=${mixInputs.length}:duration=first:dropout_transition=0:normalize=0[aout]`;

  args.push(
    "-filter_complex",
    filterComplex,
    "-map",
    "0:v",
    "-map",
    "[aout]",
    "-c:v",
    "copy",
    "-c:a",
    "aac",
    "-b:a",
    "160k",
    "-movflags",
    "+faststart",
    opts.outPath,
  );

  await runProcess("ffmpeg", args);
  return opts.outPath;
}

export async function renderSimpleFfmpegFallback(opts: {
  clipPath: string;
  outPath: string;
  width: number;
  height: number;
  brightness: number;
  contrast: number;
  saturation: number;
  cropCenterX?: number;
}): Promise<string> {
  await fs.mkdir(path.dirname(opts.outPath), { recursive: true });
  const b = (opts.brightness - 1).toFixed(3);
  const cx = Math.min(0.9, Math.max(0.1, opts.cropCenterX ?? 0.5));
  const cropXExpr = `max(0\\,min(iw-${opts.width}\\,iw*${cx.toFixed(3)}-${Math.round(opts.width / 2)}))`;
  const vf = `scale=${opts.width}:${opts.height}:force_original_aspect_ratio=increase,crop=${opts.width}:${opts.height}:${cropXExpr}:(ih-${opts.height})/2,eq=brightness=${b}:contrast=${opts.contrast.toFixed(3)}:saturation=${opts.saturation.toFixed(3)}`;
  await runProcess("ffmpeg", [
    "-y",
    "-i",
    opts.clipPath,
    "-vf",
    vf,
    "-c:v",
    "libx264",
    "-preset",
    "veryfast",
    "-crf",
    "22",
    "-pix_fmt",
    "yuv420p",
    "-c:a",
    "copy",
    "-movflags",
    "+faststart",
    opts.outPath,
  ]);
  return opts.outPath;
}
