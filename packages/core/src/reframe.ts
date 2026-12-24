import crypto from "node:crypto";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import type { ReframeKeyframe, ReframeMode } from "@lexic/schema";
import { runProcess } from "./ffmpeg.js";

/**
 * Smooths raw per-frame face centers with EMA filtering + deadzone hysteresis,
 * while snapping cleanly when a second speaker takes over in a 2-person podcast.
 */
export function smoothReframeTrack(
  raw: ReframeKeyframe[],
  alpha = 0.28,
  deadzone = 0.08,
  speakerCutThreshold = 0.28,
): ReframeKeyframe[] {
  if (raw.length === 0) return [];
  const sorted = [...raw].sort((a, b) => a.timelineMs - b.timelineMs);
  const first = sorted[0]!;
  let curX = Math.min(0.85, Math.max(0.15, first.cx));
  let curY = Math.min(0.75, Math.max(0.2, first.cy));
  const out: ReframeKeyframe[] = [
    {
      timelineMs: first.timelineMs,
      cx: Number(curX.toFixed(3)),
      cy: Number(curY.toFixed(3)),
    },
  ];

  for (let i = 1; i < sorted.length; i++) {
    const pt = sorted[i]!;
    const targetX = Math.min(0.85, Math.max(0.15, pt.cx));
    const targetY = Math.min(0.75, Math.max(0.2, pt.cy));
    const dx = Math.abs(targetX - curX);
    const dy = Math.abs(targetY - curY);

    if (dx >= speakerCutThreshold) {
      // Instant snap-cut to the new speaker instead of drifting awkwardly across the frame
      curX = targetX;
      curY = targetY;
      out.push({
        timelineMs: Math.round(pt.timelineMs),
        cx: Number(curX.toFixed(3)),
        cy: Number(curY.toFixed(3)),
      });
    } else if (dx > deadzone || dy > deadzone) {
      curX = curX + alpha * (targetX - curX);
      curY = curY + alpha * (targetY - curY);
      out.push({
        timelineMs: Math.round(pt.timelineMs),
        cx: Number(curX.toFixed(3)),
        cy: Number(curY.toFixed(3)),
      });
    }
  }

  return out;
}

function isRemoteWorker(workerUrl: string): boolean {
  try {
    const h = new URL(workerUrl).hostname.toLowerCase();
    return h !== "localhost" && h !== "127.0.0.1" && h !== "::1";
  } catch {
    return false;
  }
}

async function createTinyReframeProxy(
  videoPath: string,
  startMs: number,
  endMs: number,
): Promise<string> {
  const outPath = path.join(
    os.tmpdir(),
    `lexic_reframe_${crypto.randomBytes(6).toString("hex")}.mp4`,
  );
  const startSec = Math.max(0, startMs / 1000);
  const durationSec = Math.max(1, (endMs - startMs) / 1000);
  await runProcess("ffmpeg", [
    "-y",
    "-ss",
    startSec.toFixed(3),
    "-i",
    videoPath,
    "-t",
    durationSec.toFixed(3),
    "-an",
    "-vf",
    "fps=2,scale=480:-2",
    "-c:v",
    "libx264",
    "-preset",
    "ultrafast",
    "-crf",
    "28",
    "-pix_fmt",
    "yuv420p",
    outPath,
  ]);
  return outPath;
}

export async function analyzeReframeTrack(opts: {
  videoPath: string;
  startMs: number;
  endMs: number;
  mode: ReframeMode;
  workerUrl: string;
  workerApiKey?: string;
}): Promise<ReframeKeyframe[]> {
  if (opts.mode === "center") {
    return [{ timelineMs: 0, cx: 0.5, cy: 0.36 }];
  }

  const baseUrl = opts.workerUrl.replace(/\/$/, "");
  const remote = isRemoteWorker(baseUrl);
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let proxyPath: string | null = null;

  try {
    let res: Response;
    if (remote) {
      // Remote Modal/cloud worker cannot read local disk paths -> upload a tiny ~300KB-1.5MB 2fps proxy!
      proxyPath = await createTinyReframeProxy(
        opts.videoPath,
        opts.startMs,
        opts.endMs,
      );
      const buf = await fs.readFile(proxyPath);
      const form = new FormData();
      form.append(
        "video",
        new Blob([new Uint8Array(buf)], { type: "video/mp4" }),
        "proxy.mp4",
      );
      const headers: Record<string, string> = {};
      if (opts.workerApiKey) headers["X-Worker-Key"] = opts.workerApiKey;
      // Start HTTP timeout only after local FFmpeg proxy finishes so encoding never eats cold-start budget
      timer = setTimeout(() => controller.abort(), 25_000);
      res = await fetch(`${baseUrl}/reframe-upload`, {
        method: "POST",
        headers,
        signal: controller.signal,
        body: form,
      });
    } else {
      const headers: Record<string, string> = { "Content-Type": "application/json" };
      if (opts.workerApiKey) headers["X-Worker-Key"] = opts.workerApiKey;
      timer = setTimeout(() => controller.abort(), 8_000);
      res = await fetch(`${baseUrl}/reframe`, {
        method: "POST",
        headers,
        signal: controller.signal,
        body: JSON.stringify({
          video_path: opts.videoPath,
          start_ms: opts.startMs,
          end_ms: opts.endMs,
        }),
      });
    }

    if (!res.ok) {
      console.warn(
        `[Lexic Reframe] Worker returned HTTP ${res.status} (${remote ? "remote /reframe-upload" : "local /reframe"}) — falling back to center crop.`,
      );
      return [{ timelineMs: 0, cx: 0.5, cy: 0.36 }];
    }

    const data = (await res.json()) as {
      detector?: string;
      keyframes?: Array<{ timeline_ms: number; cx: number; cy: number }>;
    };
    const raw: ReframeKeyframe[] = (data.keyframes ?? []).map((k) => ({
      timelineMs: k.timeline_ms,
      cx: k.cx,
      cy: k.cy,
    }));
    const smoothed = smoothReframeTrack(raw);
    console.info(
      `[Lexic Reframe] detector=${data.detector ?? "unknown"} raw=${raw.length} smoothed=${smoothed.length}`,
    );
    return smoothed.length > 0 ? smoothed : [{ timelineMs: 0, cx: 0.5, cy: 0.36 }];
  } catch (err) {
    console.warn(
      "[Lexic Reframe] Failed — falling back to center crop:",
      err instanceof Error ? err.message : err,
    );
    return [{ timelineMs: 0, cx: 0.5, cy: 0.36 }];
  } finally {
    if (timer) clearTimeout(timer);
    if (proxyPath) {
      await fs.rm(proxyPath, { force: true }).catch(() => undefined);
    }
  }
}
