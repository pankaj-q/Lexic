import fs from "node:fs/promises";
import path from "node:path";
import type { ClipEDL } from "@lexic/schema";
import { createClipSlice, renderSimpleFfmpegFallback } from "./ffmpeg.js";

export interface RenderClipOptions {
  clip: ClipEDL;
  outPath: string;
  tempDir: string;
  remotionEntryPath?: string;
}

export interface RenderClipResult {
  outPath: string;
  engine: "remotion" | "ffmpeg-fallback";
}

export async function renderClipToMp4(
  opts: RenderClipOptions,
): Promise<RenderClipResult> {
  await fs.mkdir(path.dirname(opts.outPath), { recursive: true });
  await fs.mkdir(opts.tempDir, { recursive: true });

  const seg = opts.clip.segments[0];
  if (!seg) {
    throw new Error(`Clip ${opts.clip.clipId} has no segments`);
  }

  const slicePath = path.join(opts.tempDir, `${opts.clip.clipId}_slice.mp4`);
  await createClipSlice({
    sourceVideoPath: opts.clip.sourceVideoPath,
    outPath: slicePath,
    startMs: seg.sourceStartMs,
    endMs: seg.sourceEndMs,
    normalizeAudio: opts.clip.blueprint.audio.normalize,
    targetLufs: opts.clip.blueprint.audio.targetLufs,
    fps: opts.clip.blueprint.resolution.fps,
  });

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
        videoSrc: `file://${slicePath}`,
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

      return { outPath: opts.outPath, engine: "remotion" };
    } catch (err) {
      console.warn(
        "Remotion render unavailable, falling back to FFmpeg crop/grade:",
        err instanceof Error ? err.message : err,
      );
    }
  }

  await renderSimpleFfmpegFallback({
    clipPath: slicePath,
    outPath: opts.outPath,
    width: opts.clip.blueprint.resolution.width,
    height: opts.clip.blueprint.resolution.height,
    brightness: opts.clip.blueprint.color.brightness,
    contrast: opts.clip.blueprint.color.contrast,
    saturation: opts.clip.blueprint.color.saturation,
  });

  return { outPath: opts.outPath, engine: "ffmpeg-fallback" };
}
