import fs from "node:fs/promises";
import path from "node:path";
import type { ClipEDL } from "@lexic/schema";
import {
  concatClipSegments,
  createClipSlice,
  mixSfxIntoVideo,
  renderSimpleFfmpegFallback,
} from "./ffmpeg.js";
import { ensureSfxAssets } from "./sfx.js";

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
        const bundleLocation = await bundlerMod.bundle({
          entryPoint: opts.remotionEntryPath,
        });

        const inputProps = {
          clip: opts.clip,
          videoSrc: `file://${baseVideoPath}`,
          useOffthread: true,
          startFromFrame: 0,
        };

        const composition = await rendererMod.selectComposition({
          serveUrl: bundleLocation,
          id: "LexicShortClip",
          inputProps,
        });

        await rendererMod.renderMedia({
          composition,
          serveUrl: bundleLocation,
          codec: "h264",
          outputLocation: opts.outPath,
          inputProps,
          chromiumOptions: { disableWebSecurity: true },
        });

        return {
          outPath: opts.outPath,
          engine: "remotion",
          segmentCount: slicePaths.length,
          sfxCount: mixedSfxCount,
        };
      } catch (err) {
        console.warn(
          "Remotion render unavailable, falling back to FFmpeg crop/grade:",
          err instanceof Error ? err.message : err,
        );
      }
    }

    await renderSimpleFfmpegFallback({
      clipPath: baseVideoPath,
      outPath: opts.outPath,
      width: opts.clip.blueprint.resolution.width,
      height: opts.clip.blueprint.resolution.height,
      brightness: opts.clip.blueprint.color.brightness,
      contrast: opts.clip.blueprint.color.contrast,
      saturation: opts.clip.blueprint.color.saturation,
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
