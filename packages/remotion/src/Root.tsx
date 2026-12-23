import React from "react";
import { getPreset } from "@lexic/schema";
import { Composition, registerRoot } from "remotion";
import { ShortClip, type ShortClipProps } from "./ShortClip.js";

const DEFAULT_PROPS: ShortClipProps = {
  videoSrc: "",
  useOffthread: true,
  startFromFrame: 0,
  clip: {
    clipId: "preview",
    jobId: "preview",
    status: "needs_review",
    title: "Lexic Preview",
    hookReason: "Sample preview clip",
    language: "en",
    scores: { hook: 9, clarity: 9, retention: 9, intentMatch: 9 },
    blueprint: getPreset("bold-viral"),
    durationMs: 15000,
    sourceVideoPath: "",
    segments: [{ id: "seg_1", sourceStartMs: 0, sourceEndMs: 15000, reason: "hook" }],
    reframeTrack: [{ timelineMs: 0, cx: 0.5, cy: 0.35 }],
    zoomEvents: [
      { id: "z1", startMs: 1500, endMs: 4500, scale: 1.16, easing: "spring", reason: "hook" },
    ],
    sfxEvents: [],
    visualCues: [],
    captionWords: [
      { text: "Drop", startMs: 0, endMs: 350, emphasis: false },
      { text: "a", startMs: 360, endMs: 480, emphasis: false },
      { text: "podcast.", startMs: 490, endMs: 1100, emphasis: true },
    ],
    silenceTightened: false,
    progressBar: true,
    commandHistory: [],
    version: 1,
  },
};

export const LexicRoot: React.FC = () => {
  return (
    <Composition
      id="LexicShortClip"
      component={ShortClip as unknown as React.FC<Record<string, unknown>>}
      durationInFrames={450}
      fps={30}
      width={1080}
      height={1920}
      defaultProps={DEFAULT_PROPS as unknown as Record<string, unknown>}
      calculateMetadata={({ props }) => {
        const p = props as unknown as ShortClipProps;
        const fps = p.clip?.blueprint?.resolution?.fps ?? 30;
        const width = p.clip?.blueprint?.resolution?.width ?? 1080;
        const height = p.clip?.blueprint?.resolution?.height ?? 1920;
        const frames = Math.max(
          fps,
          Math.ceil(((p.clip?.durationMs ?? 15000) / 1000) * fps),
        );
        return { durationInFrames: frames, fps, width, height };
      }}
    />
  );
};

registerRoot(LexicRoot);
