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
import { VisualCutawayLayer } from "./VisualCutawayLayer.js";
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

  // Exact CSS object-position math so an off-center tracked speaker lands at TRUE 50% horizontal center
  // (naive objectPosition: cx% aligns 25% of video to 25% of screen instead of centering them!)
  const targetW = clip.blueprint.resolution.width || 1080;
  const targetH = clip.blueprint.resolution.height || 1920;
  const targetAspect = targetW / Math.max(1, targetH);
  const srcAspect =
    clip.sourceWidth && clip.sourceHeight && clip.sourceHeight > 0
      ? clip.sourceWidth / clip.sourceHeight
      : 16 / 9;

  let objPosX = reframe.cx * 100;
  let objPosY = reframe.cy * 100;
  if (srcAspect > targetAspect * 1.02) {
    const scaledW = targetH * srcAspect;
    const overflowX = Math.max(1, scaledW - targetW);
    const ratio = (reframe.cx * scaledW - targetW * 0.5) / overflowX;
    objPosX = Math.min(100, Math.max(0, ratio * 100));
  } else if (targetAspect > srcAspect * 1.02) {
    const scaledH = targetW / Math.max(0.01, srcAspect);
    const overflowY = Math.max(1, scaledH - targetH);
    const ratio = (reframe.cy * scaledH - targetH * 0.42) / overflowY;
    objPosY = Math.min(100, Math.max(0, ratio * 100));
  }
  const objPos = `${objPosX.toFixed(1)}% ${objPosY.toFixed(1)}%`;
  const progressPct = Math.min(100, Math.max(0, (frame / Math.max(1, durationInFrames - 1)) * 100));

  const bgMode = clip.blueprint.camera.bgMode ?? "original";
  const filterCss =
    bgMode === "studio-dark"
      ? `brightness(${Math.max(0.7, color.brightness * 0.88)}) contrast(${(color.contrast * 1.12).toFixed(2)}) saturate(${color.saturation})`
      : `brightness(${color.brightness}) contrast(${color.contrast}) saturate(${color.saturation})`;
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
          // Speaker is already centered in the 9:16 crop -> always zoom into centered eyes (50% 38%)
          transformOrigin: "50% 38%",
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
                clip.blueprint.id === "warm-podcast"
                  ? "radial-gradient(circle at 50% 28%, #6d4633 0%, #2c1c16 58%, #160e0b 100%)"
                  : clip.blueprint.id === "clean-studio"
                    ? "radial-gradient(circle at 50% 28%, #2e4b70 0%, #162439 58%, #0d1522 100%)"
                    : "radial-gradient(circle at 50% 28%, #4d3f99 0%, #1f1a3d 58%, #110e24 100%)",
              display: "flex",
              alignItems: "center",
              justifyContent: "flex-start",
              paddingTop: 220,
            }}
          >
            <div
              style={{
                width: 280,
                height: 280,
                borderRadius: 999,
                background: "rgba(255,255,255,0.08)",
                border: "2px solid rgba(255,255,255,0.14)",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                color: "rgba(255,255,255,0.55)",
                fontFamily: "'Plus Jakarta Sans', system-ui, sans-serif",
                fontWeight: 700,
                fontSize: 42,
                letterSpacing: "0.06em",
              }}
            >
              9:16
            </div>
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
            background: `radial-gradient(ellipse at center, transparent 46%, rgba(6,7,14,${color.vignette}) 100%)`,
            pointerEvents: "none",
          }}
        />
      )}

      {/* Cinematic bottom dark gradient scrim so captions pop sharply on bright outfits/backgrounds */}
      {color.bottomGradient !== false && (
        <AbsoluteFill
          style={{
            background:
              "linear-gradient(to top, rgba(6,7,16,0.84) 0%, rgba(6,7,16,0.48) 24%, rgba(6,7,16,0.12) 44%, transparent 60%)",
            pointerEvents: "none",
            zIndex: 12,
          }}
        />
      )}

      {/* Subtle top edge depth gradient */}
      <AbsoluteFill
        style={{
          background:
            "linear-gradient(to bottom, rgba(6,7,16,0.3) 0%, transparent 18%)",
          pointerEvents: "none",
          zIndex: 12,
        }}
      />

      {/* Optional subtle editorial film grain overlay (zero external downloads) */}
      {color.filmGrain && (
        <AbsoluteFill
          style={{
            opacity: 0.08,
            mixBlendMode: "overlay",
            backgroundImage:
              "url(\"data:image/svg+xml,%3Csvg viewBox='0 0 200 200' xmlns='http://www.w3.org/2000/svg'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.85' numOctaves='2' stitchTiles='stitch'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23n)'/%3E%3C/svg%3E\")",
            pointerEvents: "none",
            zIndex: 14,
          }}
        />
      )}

      {/* Fullscreen/top visual cutaway cards (stat, quote, concept, or stock B-roll) */}
      <VisualCutawayLayer cues={clip.visualCues} blueprint={clip.blueprint} />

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
