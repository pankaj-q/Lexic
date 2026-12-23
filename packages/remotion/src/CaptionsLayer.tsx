import React from "react";
import type { StyleBlueprint, CaptionWord } from "@lexic/schema";
import { interpolate, spring, useCurrentFrame, useVideoConfig } from "remotion";
import { chunkCaptionWords } from "./utils.js";

const FONT_STACK =
  "'Plus Jakarta Sans', 'Noto Sans Devanagari', 'Kohinoor Devanagari', 'Inter', system-ui, sans-serif";

const HAS_DEVANAGARI_RE = /[\u0900-\u097F]/;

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
          config: { damping: 14, stiffness: 300, mass: 0.45 },
        })
      : interpolate(chunkFrame, [0, 6], [0, 1], {
          extrapolateLeft: "clamp",
          extrapolateRight: "clamp",
        });

  const translateY =
    captions.animation === "fade-rise"
      ? interpolate(chunkEnter, [0, 1], [22, 0])
      : 0;
  const containerScale =
    captions.animation === "spring-pop"
      ? interpolate(chunkEnter, [0, 1], [0.92, 1])
      : 1;

  const isDevanagariChunk = activeChunk.words.some((w) =>
    HAS_DEVANAGARI_RE.test(w.text),
  );
  const isBoldViral = captions.presetId === "bold-viral";

  const baseShadow = captions.shadow
    ? isBoldViral
      ? `0 10px 28px rgba(0,0,0,0.72), 0 4px 0 ${captions.colors.outline}`
      : "0 8px 24px rgba(0,0,0,0.65)"
    : "none";

  return (
    <div
      style={{
        position: "absolute",
        left: "5%",
        right: "5%",
        top: `${captions.positionYPercent}%`,
        transform: `translateY(-50%) translateY(${translateY}px) scale(${containerScale})`,
        display: "flex",
        justifyContent: "center",
        pointerEvents: "none",
        zIndex: 22,
        opacity: Math.min(1, chunkEnter + 0.2),
      }}
    >
      <div
        style={{
          display: "flex",
          flexWrap: "wrap",
          justifyContent: "center",
          alignItems: "center",
          gap: isBoldViral ? "12px 20px" : "10px 14px",
          maxWidth: "94%",
          padding: captions.colors.pillBg
            ? isDevanagariChunk
              ? "18px 30px"
              : "14px 28px"
            : "8px 14px",
          borderRadius: captions.colors.pillBg ? 28 : 0,
          backgroundColor: captions.colors.pillBg ?? "transparent",
          backdropFilter: captions.colors.pillBg ? "blur(14px)" : undefined,
          border: captions.colors.pillBg
            ? "1.5px solid rgba(255,255,255,0.14)"
            : undefined,
          boxShadow: captions.colors.pillBg
            ? "0 18px 44px rgba(0,0,0,0.45)"
            : undefined,
          textAlign: "center",
          // Generous line-height for Devanagari matras so vowels never clip
          lineHeight: isDevanagariChunk ? 1.32 : 1.16,
          fontFamily: FONT_STACK,
          fontWeight: captions.fontWeight,
          fontSize: isDevanagariChunk
            ? Math.round(captions.fontSizePx * 1.04)
            : captions.fontSizePx,
          letterSpacing: isDevanagariChunk
            ? "0em"
            : isBoldViral
              ? "-0.025em"
              : "-0.012em",
        }}
      >
        {activeChunk.words.map((word, idx) => {
          const isCurrent =
            currentMs >= word.startMs - 40 && currentMs <= word.endMs + 90;
          const isHero = word.emphasis || isCurrent;
          const wordFrame = Math.max(
            0,
            ((currentMs - word.startMs) / 1000) * fps,
          );
          const popSpring = spring({
            frame: wordFrame,
            fps,
            config: { damping: 12, stiffness: 320, mass: 0.42 },
          });

          // Senior-editor hero word sizing: active / emphasis words pop decisively larger
          const popScale = isCurrent
            ? captions.animation === "spring-pop"
              ? interpolate(popSpring, [0, 1], [0.96, isBoldViral ? 1.24 : 1.12])
              : isBoldViral
                ? 1.16
                : 1.08
            : word.emphasis
              ? isBoldViral
                ? 1.08
                : 1.03
              : 1;

          const color = isCurrent
            ? captions.colors.active
            : word.emphasis
              ? captions.colors.emphasis
              : captions.colors.base;

          const displayText =
            captions.uppercase && !HAS_DEVANAGARI_RE.test(word.text)
              ? word.text.toUpperCase()
              : word.text;

          const showHighlightPill =
            isCurrent && (captions.animation === "highlight-slide" || (isBoldViral && word.emphasis));

          const activeGlow =
            isCurrent && !showHighlightPill
              ? `, 0 0 26px ${captions.colors.active}88`
              : "";

          return (
            <span
              key={`${word.startMs}-${idx}`}
              style={{
                display: "inline-block",
                color: showHighlightPill ? "#111022" : color,
                backgroundColor: showHighlightPill
                  ? captions.colors.active
                  : "transparent",
                padding: showHighlightPill
                  ? isDevanagariChunk
                    ? "6px 16px"
                    : "4px 14px"
                  : "0 3px",
                borderRadius: showHighlightPill ? 16 : 0,
                boxShadow: showHighlightPill
                  ? `0 10px 28px ${captions.colors.active}66`
                  : undefined,
                fontWeight: isHero ? 900 : captions.fontWeight,
                transform: `scale(${popScale})`,
                WebkitTextStroke:
                  captions.strokePx > 0 && !showHighlightPill
                    ? `${Math.max(captions.strokePx, isBoldViral ? 8 : captions.strokePx)}px ${captions.colors.outline}`
                    : undefined,
                paintOrder: "stroke fill",
                textShadow: showHighlightPill
                  ? "none"
                  : `${baseShadow}${activeGlow}`,
                transition: "color 75ms linear",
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
