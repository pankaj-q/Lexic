import React from "react";
import type { ClipEDL } from "@lexic/schema";
import {
  AbsoluteFill,
  OffthreadVideo,
  Video,
  useCurrentFrame,
  useVideoConfig,
} from "remotion";
import { CaptionsLayer } from "./CaptionsLayer.js";
import { computeReframeCenter, computeZoomScale } from "./utils.js";

export interface ShortClipProps {
  clip: ClipEDL;
  videoSrc: string;
  useOffthread?: boolean;
  startFromFrame?: number;
}

export const ShortClip: React.FC<ShortClipProps> = ({
  clip,
  videoSrc,
  useOffthread = false,
  startFromFrame = 0,
}) => {
  const frame = useCurrentFrame();
  const { fps, durationInFrames } = useVideoConfig();
  const currentMs = (frame / fps) * 1000;
  const { color } = clip.blueprint;

  const zoomScale = computeZoomScale(clip.zoomEvents, currentMs, fps);
  const reframe = computeReframeCenter(clip.reframeTrack, currentMs);
  const reframeMode = clip.blueprint.camera.reframeMode;
  const objPos = `${Math.round(reframe.cx * 100)}% ${Math.round(reframe.cy * 100)}%`;
  const progressPct = Math.min(100, Math.max(0, (frame / Math.max(1, durationInFrames - 1)) * 100));

  const filterCss = `brightness(${color.brightness}) contrast(${color.contrast}) saturate(${color.saturation})`;
  const warmColor =
    color.warmth > 0
      ? `rgba(255, 165, 60, ${Math.min(0.28, color.warmth)})`
      : `rgba(80, 160, 255, ${Math.min(0.25, Math.abs(color.warmth))})`;

  const VideoTag = useOffthread ? OffthreadVideo : Video;

  return (
    <AbsoluteFill style={{ backgroundColor: "#0D0E17", overflow: "hidden" }}>
      <style>{`@import url('https://fonts.googleapis.com/css2?family=Noto+Sans+Devanagari:wght@600;700;800;900&family=Plus+Jakarta+Sans:wght@600;700;800&display=swap');`}</style>

      <AbsoluteFill
        style={{
          transform: `scale(${zoomScale})`,
          transformOrigin: objPos,
          filter: filterCss,
        }}
      >
        {videoSrc ? (
          reframeMode === "podcast-split" ? (
            <div style={{ display: "flex", flexDirection: "column", width: "100%", height: "100%" }}>
              <div style={{ flex: 1, overflow: "hidden", borderBottom: "4px solid rgba(255,255,255,0.22)" }}>
                <VideoTag
                  src={videoSrc}
                  startFrom={startFromFrame}
                  style={{ width: "100%", height: "100%", objectFit: "cover", objectPosition: "28% 35%" }}
                />
              </div>
              <div style={{ flex: 1, overflow: "hidden" }}>
                <VideoTag
                  src={videoSrc}
                  startFrom={startFromFrame}
                  muted
                  style={{ width: "100%", height: "100%", objectFit: "cover", objectPosition: "72% 35%" }}
                />
              </div>
            </div>
          ) : (
            <VideoTag
              src={videoSrc}
              startFrom={startFromFrame}
              style={{
                width: "100%",
                height: "100%",
                objectFit: "cover",
                objectPosition: objPos,
              }}
            />
          )
        ) : (
          <AbsoluteFill
            style={{
              background:
                "linear-gradient(155deg, #27294A 0%, #16182B 52%, #1D293A 100%)",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              color: "rgba(255,255,255,0.65)",
              fontFamily: "'Plus Jakarta Sans', system-ui, sans-serif",
              fontSize: 34,
            }}
          >
            Preview Video Loading…
          </AbsoluteFill>
        )}
      </AbsoluteFill>

      {color.warmth !== 0 && (
        <AbsoluteFill
          style={{
            backgroundColor: warmColor,
            mixBlendMode: "soft-light",
            pointerEvents: "none",
          }}
        />
      )}

      {color.vignette > 0 && (
        <AbsoluteFill
          style={{
            background: `radial-gradient(ellipse at center, transparent 48%, rgba(8,9,18,${color.vignette}) 100%)`,
            pointerEvents: "none",
          }}
        />
      )}

      <CaptionsLayer words={clip.captionWords} blueprint={clip.blueprint} />

      {clip.progressBar && (
        <div
          style={{
            position: "absolute",
            left: 0,
            right: 0,
            bottom: 0,
            height: 10,
            backgroundColor: "rgba(255,255,255,0.18)",
            zIndex: 30,
          }}
        >
          <div
            style={{
              width: `${progressPct}%`,
              height: "100%",
              backgroundColor: clip.blueprint.captions.colors.active,
              boxShadow: `0 0 14px ${clip.blueprint.captions.colors.active}`,
            }}
          />
        </div>
      )}
    </AbsoluteFill>
  );
};
