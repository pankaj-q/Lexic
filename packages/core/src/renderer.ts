import fsSync from "node:fs";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import type { ClipEDL } from "@lexic/schema";
import {
  concatClipSegments,
  createClipSlice,
  mixSfxIntoVideo,
  renderSimpleFfmpegFallback,
} from "./ffmpeg.js";
import { resolvePathWithin } from "./security.js";
import { ensureSfxAssets } from "./sfx.js";

const LOCAL_UPLOAD_IMAGE_RE = /^\/api\/uploads\/images\/(img_[a-f0-9]{16})$/;
const IMAGE_EXTS = [".jpg", ".jpeg", ".png", ".webp"] as const;

let cachedBundleEntry = "";
let cachedBundleLocation = "";
let pendingBundlePromise: Promise<string> | null = null;

function resolveBrowserExecutable(): string | undefined {
  const fromEnv = process.env.REMOTION_BROWSER_EXECUTABLE?.trim();
  if (fromEnv && fsSync.existsSync(fromEnv)) return fromEnv;
  for (const p of ["/usr/bin/chromium", "/usr/bin/chromium-browser", "/usr/bin/google-chrome"]) {
    if (fsSync.existsSync(p)) return p;
  }
  return undefined;
}

async function getOrBuildRemotionBundle(
  bundlerMod: typeof import("@remotion/bundler"),
  entryPoint: string,
): Promise<string> {
  if (cachedBundleEntry === entryPoint && cachedBundleLocation) {
    const exists = await fs
      .stat(cachedBundleLocation)
      .then((s) => s.isDirectory())
      .catch(() => false);
    if (exists) return cachedBundleLocation;
  }

  if (pendingBundlePromise && cachedBundleEntry === entryPoint) {
    return pendingBundlePromise;
  }

  cachedBundleEntry = entryPoint;
  pendingBundlePromise = bundlerMod
    .bundle({ entryPoint })
    .then((loc) => {
      cachedBundleLocation = loc;
      return loc;
    })
    .finally(() => {
      pendingBundlePromise = null;
    });

  return pendingBundlePromise;
}

async function resolveClipImagesForRender(clip: ClipEDL): Promise<ClipEDL> {
  if (!clip.visualCues || clip.visualCues.length === 0) return clip;
  const jobImagesDir = path.join(path.dirname(clip.sourceVideoPath), "images");
  let changed = false;

  const nextCues = await Promise.all(
    clip.visualCues.map(async (vc) => {
      if (vc.type !== "image-cutaway" || !vc.imageUrl) return vc;
      const match = vc.imageUrl.match(LOCAL_UPLOAD_IMAGE_RE);
      if (!match?.[1]) return vc;
      for (const ext of IMAGE_EXTS) {
        try {
          const candidate = resolvePathWithin(jobImagesDir, `${match[1]}${ext}`);
          const stat = await fs.stat(candidate).catch(() => null);
          if (stat && stat.isFile()) {
            changed = true;
            return { ...vc, imageUrl: `file://${candidate}` };
          }
        } catch {
          return vc;
        }
      }
      return vc;
    }),
  );

  return changed ? { ...clip, visualCues: nextCues } : clip;
}

export interface RenderClipOptions {
  clip: ClipEDL;
  outPath: string;
  tempDir: string;
  remotionEntryPath?: string;
}

export interface RenderClipResult {
  outPath: string;
  engine: "remotion" | "ffmpeg-fallback";
  segmentCount: number;
  sfxCount: number;
}

export async function renderClipToMp4(
  opts: RenderClipOptions,
): Promise<RenderClipResult> {
  await fs.mkdir(path.dirname(opts.outPath), { recursive: true });
  await fs.mkdir(opts.tempDir, { recursive: true });

  if (opts.clip.segments.length === 0) {
    throw new Error(`Clip ${opts.clip.clipId} has no segments`);
  }

  const fps = opts.clip.blueprint.resolution.fps;
  const slicePaths: string[] = [];
  const tempArtifacts: string[] = [];

  try {
    for (let i = 0; i < opts.clip.segments.length; i++) {
      const seg = opts.clip.segments[i]!;
      const segPath = path.join(opts.tempDir, `${opts.clip.clipId}_seg_${i + 1}.mp4`);
      tempArtifacts.push(segPath);
      await createClipSlice({
        sourceVideoPath: opts.clip.sourceVideoPath,
        outPath: segPath,
        startMs: seg.sourceStartMs,
        endMs: seg.sourceEndMs,
        normalizeAudio: opts.clip.blueprint.audio.normalize,
        voiceCleanup: opts.clip.blueprint.audio.voiceCleanup ?? "light",
        targetLufs: opts.clip.blueprint.audio.targetLufs,
        fps,
      });
      slicePaths.push(segPath);
    }

    const joinedPath = path.join(opts.tempDir, `${opts.clip.clipId}_joined.mp4`);
    tempArtifacts.push(joinedPath);
    await concatClipSegments({ segmentPaths: slicePaths, outPath: joinedPath });

    let baseVideoPath = joinedPath;
    let mixedSfxCount = 0;
    if (opts.clip.blueprint.audio.enableSfx && opts.clip.sfxEvents.length > 0) {
      try {
        const neededTypes = opts.clip.sfxEvents.map((ev) => ev.type);
      const sfxAssets = await ensureSfxAssets(
        path.join(opts.tempDir, "sfx"),
        neededTypes,
      );
        const sfxInputs = opts.clip.sfxEvents.map((ev) => ({
          filePath: sfxAssets[ev.type],
          atMs: ev.atMs,
          gainDb: ev.gainDb,
        }));
        const mixedPath = path.join(opts.tempDir, `${opts.clip.clipId}_mixed.mp4`);
        tempArtifacts.push(mixedPath);
        baseVideoPath = await mixSfxIntoVideo({
          videoPath: joinedPath,
          outPath: mixedPath,
          sfx: sfxInputs,
        });
        mixedSfxCount = sfxInputs.length;
      } catch (err) {
        console.warn(
          "SFX mixing skipped:",
          err instanceof Error ? err.message : err,
        );
      }
    }

    if (opts.remotionEntryPath) {
      try {
        const bundlerSpec = "@remotion/bundler";
        const rendererSpec = "@remotion/renderer";
        const bundlerMod = (await import(/* webpackIgnore: true */ bundlerSpec)) as typeof import("@remotion/bundler");
        const rendererMod = (await import(/* webpackIgnore: true */ rendererSpec)) as typeof import("@remotion/renderer");
        const t0 = Date.now();
        const bundleLocation = await getOrBuildRemotionBundle(
          bundlerMod,
          opts.remotionEntryPath,
        );
        const browserExecutable = resolveBrowserExecutable();
        const chromiumOptions = {
          disableWebSecurity: true,
          gl: "swangle" as const,
        };
        const envConc = Number(process.env.REMOTION_CONCURRENCY ?? 0);
        const concurrency =
          Number.isFinite(envConc) && envConc >= 1
            ? Math.min(8, Math.floor(envConc))
            : Math.max(1, Math.min(2, os.cpus().length || 1));

        const renderReadyClip = await resolveClipImagesForRender(opts.clip);
        const inputProps = {
          clip: renderReadyClip,
          videoSrc: `file://${baseVideoPath}`,
          useOffthread: true,
          startFromFrame: 0,
        };

        const composition = await rendererMod.selectComposition({
          serveUrl: bundleLocation,
          id: "LexicShortClip",
          inputProps,
          browserExecutable,
          chromiumOptions,
        });

        await rendererMod.renderMedia({
          composition,
          serveUrl: bundleLocation,
          codec: "h264",
          outputLocation: opts.outPath,
          inputProps,
          overwrite: true,
          imageFormat: "jpeg",
          jpegQuality: 88,
          x264Preset: "veryfast",
          crf: 22,
          concurrency,
          browserExecutable,
          chromiumOptions,
        });

        console.info(
          `[Lexic Render] Full Remotion export done in ${((Date.now() - t0) / 1000).toFixed(1)}s (concurrency=${concurrency}, browser=${browserExecutable ?? "remotion-default"})`,
        );

        return {
          outPath: opts.outPath,
          engine: "remotion",
          segmentCount: slicePaths.length,
          sfxCount: mixedSfxCount,
        };
      } catch (err) {
        console.error(
          "[Lexic Render] Remotion render FAILED — falling back to FFmpeg crop/grade (NO captions/overlays!):",
          err instanceof Error ? err.stack ?? err.message : err,
        );
      }
    }

    const avgCx =
      opts.clip.reframeTrack.length > 0
        ? opts.clip.reframeTrack.reduce((acc, k) => acc + k.cx, 0) /
          opts.clip.reframeTrack.length
        : 0.5;
    await renderSimpleFfmpegFallback({
      clipPath: baseVideoPath,
      outPath: opts.outPath,
      width: opts.clip.blueprint.resolution.width,
      height: opts.clip.blueprint.resolution.height,
      brightness: opts.clip.blueprint.color.brightness,
      contrast: opts.clip.blueprint.color.contrast,
      saturation: opts.clip.blueprint.color.saturation,
      cropCenterX: avgCx,
    });

    return {
      outPath: opts.outPath,
      engine: "ffmpeg-fallback",
      segmentCount: slicePaths.length,
      sfxCount: mixedSfxCount,
    };
  } finally {
    // Always clean intermediate MP4 files so repeated local renders never bloat disk space
    await Promise.all(
      tempArtifacts.map((p) => fs.rm(p, { force: true }).catch(() => undefined)),
    );
  }
}
