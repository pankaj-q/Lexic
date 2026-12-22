import type { ReframeKeyframe, ReframeMode } from "@lexic/schema";

/**
 * Smooths raw per-frame face centers with an EMA filter + deadzone hysteresis
 * so 16:9 -> 9:16 vertical cropping feels like a calm human camera operator.
 */
export function smoothReframeTrack(
  raw: ReframeKeyframe[],
  alpha = 0.28,
  deadzone = 0.08,
): ReframeKeyframe[] {
  if (raw.length === 0) return [];
  const sorted = [...raw].sort((a, b) => a.timelineMs - b.timelineMs);
  const first = sorted[0]!;
  let curX = Math.min(0.85, Math.max(0.15, first.cx));
  let curY = Math.min(0.75, Math.max(0.2, first.cy));
  const out: ReframeKeyframe[] = [{ timelineMs: first.timelineMs, cx: Number(curX.toFixed(3)), cy: Number(curY.toFixed(3)) }];

  for (let i = 1; i < sorted.length; i++) {
    const pt = sorted[i]!;
    const targetX = Math.min(0.85, Math.max(0.15, pt.cx));
    const targetY = Math.min(0.75, Math.max(0.2, pt.cy));
    const dx = Math.abs(targetX - curX);
    const dy = Math.abs(targetY - curY);

    if (dx > deadzone || dy > deadzone) {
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

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const headers: Record<string, string> = { "Content-Type": "application/json" };
    if (opts.workerApiKey) headers["X-Worker-Key"] = opts.workerApiKey;
    const res = await fetch(`${opts.workerUrl.replace(/\/$/, "")}/reframe`, {
      method: "POST",
      headers,
      signal: controller.signal,
      body: JSON.stringify({
        video_path: opts.videoPath,
        start_ms: opts.startMs,
        end_ms: opts.endMs,
      }),
    });

    if (!res.ok) {
      return [{ timelineMs: 0, cx: 0.5, cy: 0.36 }];
    }

    const data = (await res.json()) as {
      keyframes?: Array<{ timeline_ms: number; cx: number; cy: number }>;
    };
    const raw: ReframeKeyframe[] = (data.keyframes ?? []).map((k) => ({
      timelineMs: k.timeline_ms,
      cx: k.cx,
      cy: k.cy,
    }));
    const smoothed = smoothReframeTrack(raw);
    return smoothed.length > 0 ? smoothed : [{ timelineMs: 0, cx: 0.5, cy: 0.36 }];
  } catch {
    // Graceful fallback when optional Python CV sidecar isn't running
    return [{ timelineMs: 0, cx: 0.5, cy: 0.36 }];
  } finally {
    clearTimeout(timer);
  }
}
