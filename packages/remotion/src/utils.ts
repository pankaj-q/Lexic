import type { CaptionWord, ReframeKeyframe, ZoomEvent } from "@lexic/schema";
import { Easing, interpolate, spring } from "remotion";

export function computeReframeCenter(
  track: ReframeKeyframe[] | undefined,
  currentMs: number,
): { cx: number; cy: number } {
  if (!track || track.length === 0) return { cx: 0.5, cy: 0.35 };
  if (track.length === 1) return { cx: track[0]!.cx, cy: track[0]!.cy };

  const sorted = [...track].sort((a, b) => a.timelineMs - b.timelineMs);
  if (currentMs <= sorted[0]!.timelineMs) {
    return { cx: sorted[0]!.cx, cy: sorted[0]!.cy };
  }
  const last = sorted[sorted.length - 1]!;
  if (currentMs >= last.timelineMs) {
    return { cx: last.cx, cy: last.cy };
  }

  for (let i = 0; i < sorted.length - 1; i++) {
    const a = sorted[i]!;
    const b = sorted[i + 1]!;
    if (currentMs >= a.timelineMs && currentMs <= b.timelineMs) {
      const span = Math.max(1, b.timelineMs - a.timelineMs);
      const t = (currentMs - a.timelineMs) / span;
      return {
        cx: a.cx + (b.cx - a.cx) * t,
        cy: a.cy + (b.cy - a.cy) * t,
      };
    }
  }
  return { cx: 0.5, cy: 0.35 };
}

export interface CaptionChunk {
  words: CaptionWord[];
  startMs: number;
  endMs: number;
}

export function chunkCaptionWords(
  words: CaptionWord[],
  wordsPerLine: number,
): CaptionChunk[] {
  if (words.length === 0) return [];
  const size = Math.max(1, Math.min(7, wordsPerLine));
  const chunks: CaptionChunk[] = [];
  for (let i = 0; i < words.length; i += size) {
    const slice = words.slice(i, i + size);
    const first = slice[0];
    const last = slice[slice.length - 1];
    if (!first || !last) continue;
    chunks.push({
      words: slice,
      startMs: first.startMs,
      endMs: Math.max(last.endMs, first.startMs + 250),
    });
  }
  return chunks;
}

export function computeZoomScale(
  events: ZoomEvent[],
  currentMs: number,
  fps: number,
): number {
  let scale = 1;
  for (const ev of events) {
    if (currentMs < ev.startMs || currentMs > ev.endMs) continue;
    const duration = Math.max(200, ev.endMs - ev.startMs);
    const localMs = currentMs - ev.startMs;
    const tailMs = ev.endMs - currentMs;

    if (ev.easing === "snap-punch") {
      // Senior-editor instant jump-cut zoom: 1-2 frame snap IN, hold tight, 1-2 frame snap OUT
      const snapInMs = Math.min(48, duration * 0.12);
      const snapOutMs = Math.min(64, duration * 0.14);
      const enter =
        localMs < snapInMs
          ? interpolate(localMs, [0, snapInMs], [0, 1], {
              extrapolateLeft: "clamp",
              extrapolateRight: "clamp",
              easing: Easing.out(Easing.cubic),
            })
          : 1;
      const exit =
        tailMs < snapOutMs
          ? interpolate(tailMs, [0, snapOutMs], [0, 1], {
              extrapolateLeft: "clamp",
              extrapolateRight: "clamp",
              easing: Easing.out(Easing.quad),
            })
          : 1;
      scale = Math.max(scale, 1 + (ev.scale - 1) * enter * exit);
    } else if (ev.easing === "punch-in-out") {
      // Fast energetic punch-in + crisp release (great for numbers, hooks & punchlines)
      const inMs = Math.min(75, duration * 0.16);
      const outMs = Math.min(130, duration * 0.2);
      const enter = interpolate(localMs, [0, inMs], [0, 1], {
        extrapolateLeft: "clamp",
        extrapolateRight: "clamp",
        easing: Easing.out(Easing.exp),
      });
      const exit = interpolate(tailMs, [0, outMs], [0, 1], {
        extrapolateLeft: "clamp",
        extrapolateRight: "clamp",
        easing: Easing.out(Easing.cubic),
      });
      scale = Math.max(scale, 1 + (ev.scale - 1) * Math.min(enter, exit));
    } else if (ev.easing === "spring") {
      const rampOutMs = Math.min(180, duration * 0.2);
      const localFrame = Math.max(0, (localMs / 1000) * fps);
      const enter = spring({
        frame: localFrame,
        fps,
        config: { damping: 16, stiffness: 320, mass: 0.45 },
      });
      const exit =
        tailMs < rampOutMs
          ? interpolate(tailMs, [0, rampOutMs], [0, 1], {
              extrapolateLeft: "clamp",
              extrapolateRight: "clamp",
              easing: Easing.out(Easing.quad),
            })
          : 1;
      scale = Math.max(scale, 1 + (ev.scale - 1) * enter * exit);
    } else if (ev.easing === "ease-in-out") {
      const rampInMs = Math.min(180, duration * 0.2);
      const rampOutMs = Math.min(220, duration * 0.24);
      const enter = interpolate(localMs, [0, rampInMs], [0, 1], {
        extrapolateLeft: "clamp",
        extrapolateRight: "clamp",
        easing: Easing.inOut(Easing.ease),
      });
      const exit = interpolate(tailMs, [0, rampOutMs], [0, 1], {
        extrapolateLeft: "clamp",
        extrapolateRight: "clamp",
        easing: Easing.inOut(Easing.ease),
      });
      scale = Math.max(scale, 1 + (ev.scale - 1) * Math.min(enter, exit));
    } else {
      const progress = interpolate(localMs, [0, duration], [0, 1], {
        extrapolateLeft: "clamp",
        extrapolateRight: "clamp",
        easing: Easing.out(Easing.cubic),
      });
      scale = Math.max(scale, 1 + (ev.scale - 1) * progress);
    }
  }
  return Math.min(1.35, Math.max(1, scale));
}
