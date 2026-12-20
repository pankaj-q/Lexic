import React from "react";
import type { StyleBlueprint, CaptionWord } from "@lexic/schema";
import { interpolate, spring, useCurrentFrame, useVideoConfig } from "remotion";
import { chunkCaptionWords } from "./utils.js";

const FONT_STACK =
  "'Plus Jakarta Sans', 'Noto Sans Devanagari', 'Kohinoor Devanagari', 'Inter', system-ui, sans-serif";

interface CaptionsLayerProps {
  words: CaptionWord[];
  blueprint: StyleBlueprint;
}

export const CaptionsLayer: React.FC<CaptionsLayerProps> = ({
  words,
  blueprint,
}) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const { captions } = blueprint;

  if (!captions.enabled || words.length === 0) return null;

  const currentMs = (frame / fps) * 1000;
  const chunks = chunkCaptionWords(words, captions.wordsPerLine);
  const activeChunk = chunks.find(
    (c) => currentMs >= c.startMs - 80 && currentMs <= c.endMs + 160,
  );
  if (!activeChunk) return null;

  const chunkFrame = Math.max(0, ((currentMs - activeChunk.startMs) / 1000) * fps);
  const chunkEnter =
    captions.animation === "spring-pop"
      ? spring({
          frame: chunkFrame,
          fps,
          config: { damping: 12, stiffness: 220, mass: 0.6 },
        })
      : interpolate(chunkFrame, [0, 8], [0, 1], {
          extrapolateLeft: "clamp",
          extrapolateRight: "clamp",
        });

  const translateY =
    captions.animation === "fade-rise"
      ? interpolate(chunkEnter, [0, 1], [18, 0])
      : 0;
  const containerScale =
    captions.animation === "spring-pop"
      ? interpolate(chunkEnter, [0, 1], [0.88, 1])
      : 1;

  const textShadow = captions.shadow
    ? captions.strokePx > 0
      ? `0 6px 24px rgba(0,0,0,0.55), 0 2px 0 ${captions.colors.outline}`
      : "0 4px 18px rgba(0,0,0,0.5)"
    : "none";

  return (
    <div
      style={{
        position: "absolute",
        left: "6%",
        right: "6%",
        top: `${captions.positionYPercent}%`,
        transform: `translateY(-50%) translateY(${translateY}px) scale(${containerScale})`,
        display: "flex",
        justifyContent: "center",
        pointerEvents: "none",
        zIndex: 20,
        opacity: Math.min(1, chunkEnter + 0.15),
      }}
    >
      <div
        style={{
          display: "flex",
          flexWrap: "wrap",
          justifyContent: "center",
          alignItems: "center",
          gap: captions.presetId === "bold-viral" ? "10px 16px" : "8px 12px",
          maxWidth: "92%",
          padding: captions.colors.pillBg ? "14px 26px" : "6px 12px",
          borderRadius: captions.colors.pillBg ? 26 : 0,
          backgroundColor: captions.colors.pillBg ?? "transparent",
          backdropFilter: captions.colors.pillBg ? "blur(10px)" : undefined,
          boxShadow: captions.colors.pillBg
            ? "0 14px 36px rgba(0,0,0,0.32)"
            : undefined,
          textAlign: "center",
          lineHeight: 1.18,
          fontFamily: FONT_STACK,
          fontWeight: captions.fontWeight,
          fontSize: captions.fontSizePx,
          letterSpacing: captions.presetId === "bold-viral" ? "-0.02em" : "-0.01em",
        }}
      >
        {activeChunk.words.map((word, idx) => {
          const isCurrent =
            currentMs >= word.startMs - 40 && currentMs <= word.endMs + 90;
          const wordFrame = Math.max(
            0,
            ((currentMs - word.startMs) / 1000) * fps,
          );
          const popScale =
            isCurrent && captions.animation === "spring-pop"
              ? interpolate(
                  spring({
                    frame: wordFrame,
                    fps,
                    config: { damping: 10, stiffness: 280, mass: 0.5 },
                  }),
                  [0, 1],
                  [1, 1.12],
                )
              : 1;

          const color = isCurrent
            ? captions.colors.active
            : word.emphasis
              ? captions.colors.emphasis
              : captions.colors.base;

          const displayText = captions.uppercase
            ? word.text.toUpperCase()
            : word.text;

          const showHighlightPill =
            isCurrent && captions.animation === "highlight-slide";

          return (
            <span
              key={`${word.startMs}-${idx}`}
              style={{
                display: "inline-block",
                color: showHighlightPill ? "#1A120A" : color,
                backgroundColor: showHighlightPill
                  ? captions.colors.active
                  : "transparent",
                padding: showHighlightPill ? "2px 12px" : "0 2px",
                borderRadius: showHighlightPill ? 12 : 0,
                transform: `scale(${popScale})`,
                WebkitTextStroke:
                  captions.strokePx > 0 && !showHighlightPill
                    ? `${captions.strokePx}px ${captions.colors.outline}`
                    : undefined,
                paintOrder: "stroke fill",
                textShadow: showHighlightPill ? "none" : textShadow,
                transition: "color 90ms linear",
              }}
            >
              {displayText}
            </span>
          );
        })}
      </div>
    </div>
  );
};
