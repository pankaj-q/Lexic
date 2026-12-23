import React from "react";
import type { StyleBlueprint, VisualCue } from "@lexic/schema";
import {
  AbsoluteFill,
  Img,
  interpolate,
  spring,
  useCurrentFrame,
  useVideoConfig,
} from "remotion";

const FONT_STACK =
  "'Plus Jakarta Sans', 'Noto Sans Devanagari', 'Kohinoor Devanagari', 'Inter', system-ui, sans-serif";

interface VisualCutawayLayerProps {
  cues: VisualCue[] | undefined;
  blueprint: StyleBlueprint;
}

/**
 * Renders animated fullscreen or top-card visual cutaways (stat cards, quote cards,
 * concept cards, or B-roll images) — hides the speaker during key moments, presents
 * the visual result with smooth kinetic polish, and cleanly snaps back to the speaker.
 */
export const VisualCutawayLayer: React.FC<VisualCutawayLayerProps> = ({
  cues,
  blueprint,
}) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  if (!cues || cues.length === 0) return null;
  const currentMs = (frame / fps) * 1000;
  const active = cues.find((c) => currentMs >= c.startMs && currentMs <= c.endMs);
  if (!active) return null;

  const durationMs = Math.max(400, active.endMs - active.startMs);
  const localMs = currentMs - active.startMs;
  const tailMs = active.endMs - currentMs;
  const localFrame = Math.max(0, (localMs / 1000) * fps);

  const fadeIn = interpolate(localMs, [0, 140], [0, 1], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });
  const fadeOut = interpolate(tailMs, [0, 160], [0, 1], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });
  const opacity = Math.min(fadeIn, fadeOut);
  const accent = active.accentColor || blueprint.captions.colors.active || "#FFD60A";

  const pop = spring({
    frame: localFrame,
    fps,
    config: { damping: 12, stiffness: 240, mass: 0.55 },
  });

  // Top floating concept card (keeps speaker visible underneath!)
  if (active.layout === "top-card" || active.type === "concept-card") {
    return (
      <div
        style={{
          position: "absolute",
          top: "12%",
          left: "7%",
          right: "7%",
          zIndex: 18,
          opacity,
          transform: `translateY(${interpolate(pop, [0, 1], [-40, 0])}px) scale(${0.92 + 0.08 * pop})`,
          pointerEvents: "none",
          display: "flex",
          justifyContent: "center",
        }}
      >
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: 24,
            padding: "28px 42px",
            borderRadius: 34,
            background: "rgba(14, 12, 32, 0.84)",
            border: `2px solid ${accent}66`,
            boxShadow: `0 24px 60px rgba(0,0,0,0.48), 0 0 40px ${accent}22`,
            backdropFilter: "blur(18px)",
            fontFamily: FONT_STACK,
            maxWidth: "100%",
          }}
        >
          <span
            style={{
              width: 22,
              height: 22,
              borderRadius: 99,
              flexShrink: 0,
              backgroundColor: accent,
              boxShadow: `0 0 22px ${accent}`,
            }}
          />
          <div>
            <div
              style={{
                fontSize: 54,
                fontWeight: 900,
                color: "#FFFFFF",
                letterSpacing: "-0.03em",
                lineHeight: 1.08,
              }}
            >
              {active.headline}
            </div>
            {active.sublabel && (
              <div
                style={{
                  fontSize: 30,
                  fontWeight: 600,
                  color: "rgba(232,230,255,0.82)",
                  marginTop: 6,
                }}
              >
                {active.sublabel}
              </div>
            )}
          </div>
        </div>
      </div>
    );
  }

  // Fullscreen image cutaway (ready for Pexels/Unsplash stock B-roll!)
  if (active.type === "image-cutaway" && active.imageUrl) {
    const kenBurns = interpolate(localMs, [0, durationMs], [1.0, 1.1], {
      extrapolateLeft: "clamp",
      extrapolateRight: "clamp",
    });
    return (
      <AbsoluteFill style={{ opacity, zIndex: 18, backgroundColor: "#090817" }}>
        <Img
          src={active.imageUrl}
          style={{
            width: "100%",
            height: "100%",
            objectFit: "cover",
            transform: `scale(${kenBurns})`,
          }}
        />
        <AbsoluteFill
          style={{
            background:
              "linear-gradient(to top, rgba(6,7,16,0.86) 0%, rgba(6,7,16,0.28) 45%, rgba(6,7,16,0.45) 100%)",
          }}
        />
        <div
          style={{
            position: "absolute",
            top: "14%",
            left: "8%",
            right: "8%",
            textAlign: "center",
            fontFamily: FONT_STACK,
            transform: `scale(${0.92 + 0.08 * pop})`,
          }}
        >
          <span
            style={{
              display: "inline-block",
              padding: "14px 34px",
              borderRadius: 999,
              background: "rgba(10, 10, 22, 0.72)",
              border: `1.5px solid ${accent}88`,
              color: "#FFFFFF",
              fontSize: 44,
              fontWeight: 900,
              letterSpacing: "-0.02em",
              backdropFilter: "blur(12px)",
            }}
          >
            {active.headline}
          </span>
        </div>
      </AbsoluteFill>
    );
  }

  // Fullscreen animated stat-card or quote-card (hides speaker cleanly -> pops result -> snaps back!)
  const ringScale = interpolate(localMs, [0, 750], [0.3, 2.2], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });
  const ringOpacity = interpolate(localMs, [0, 140, 750], [0, 0.6, 0], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });
  const isQuote = active.type === "quote-card";

  return (
    <AbsoluteFill
      style={{
        opacity,
        zIndex: 18,
        background:
          "radial-gradient(ellipse at 50% 42%, #241C55 0%, #0E0B24 58%, #070512 100%)",
        fontFamily: FONT_STACK,
        justifyContent: "center",
        alignItems: "center",
        padding: "0 8% 18%",
        pointerEvents: "none",
      }}
    >
      {/* Subtle architectural grid */}
      <AbsoluteFill
        style={{
          backgroundImage:
            "linear-gradient(rgba(255,255,255,0.04) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,0.04) 1px, transparent 1px)",
          backgroundSize: "64px 64px",
        }}
      />

      {/* Luminous expanding shockwave ring */}
      <div
        style={{
          position: "absolute",
          width: 440,
          height: 440,
          borderRadius: 999,
          border: `4px solid ${accent}`,
          boxShadow: `0 0 60px ${accent}88`,
          transform: `scale(${ringScale})`,
          opacity: ringOpacity,
        }}
      />

      <div
        style={{
          position: "relative",
          zIndex: 2,
          textAlign: "center",
          transform: `scale(${0.86 + 0.14 * pop}) translateY(${interpolate(pop, [0, 1], [36, 0])}px)`,
          filter: `blur(${interpolate(localFrame, [0, 5], [12, 0], { extrapolateRight: "clamp" })}px)`,
        }}
      >
        {isQuote ? (
          <div
            style={{
              padding: "48px 52px",
              borderRadius: 42,
              background: "rgba(255,255,255,0.08)",
              border: `2px solid ${accent}66`,
              boxShadow: "0 30px 80px rgba(0,0,0,0.5)",
              backdropFilter: "blur(16px)",
            }}
          >
            <div
              style={{
                width: 80,
                height: 8,
                borderRadius: 99,
                backgroundColor: accent,
                margin: "0 auto 28px",
                boxShadow: `0 0 24px ${accent}`,
              }}
            />
            <div
              style={{
                fontSize: 78,
                fontWeight: 900,
                color: "#FFFFFF",
                lineHeight: 1.18,
                letterSpacing: "-0.025em",
              }}
            >
              “{active.headline}”
            </div>
            {active.sublabel && (
              <div
                style={{
                  fontSize: 34,
                  fontWeight: 700,
                  color: accent,
                  marginTop: 24,
                }}
              >
                {active.sublabel}
              </div>
            )}
          </div>
        ) : (
          <>
            <div
              style={{
                fontSize: active.headline.length <= 6 ? 196 : 138,
                fontWeight: 900,
                lineHeight: 0.96,
                letterSpacing: "-0.05em",
                background: `linear-gradient(180deg, #FFFFFF 0%, ${accent} 100%)`,
                WebkitBackgroundClip: "text",
                WebkitTextFillColor: "transparent",
                filter: `drop-shadow(0 24px 60px ${accent}55)`,
              }}
            >
              {active.headline}
            </div>
            {active.sublabel && (
              <div
                style={{
                  marginTop: 34,
                  display: "inline-block",
                  padding: "18px 36px",
                  borderRadius: 999,
                  background: "rgba(255,255,255,0.1)",
                  border: "1.5px solid rgba(255,255,255,0.22)",
                  color: "#E8E6FF",
                  fontSize: 36,
                  fontWeight: 700,
                  lineHeight: 1.25,
                  backdropFilter: "blur(12px)",
                }}
              >
                {active.sublabel}
              </div>
            )}
          </>
        )}
      </div>
    </AbsoluteFill>
  );
};
