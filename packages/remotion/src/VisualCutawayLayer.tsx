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
import { ConceptGraphicBadge } from "./ConceptGraphics.js";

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
  if (active.layout === "top-card") {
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
          {active.graphic ? (
            <ConceptGraphicBadge graphic={active.graphic} accent={accent} size={96} />
          ) : (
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
          )}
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

  // Fullscreen framed image cutaway (user-uploaded B-roll photos or stock stills)
  // Hides the speaker cleanly -> displays blurred ambient backdrop + glowing floating frame + Ken Burns + filters -> snaps back to speaker.
  if (active.type === "image-cutaway" && active.imageUrl) {
    const kenBurnsScale = interpolate(localMs, [0, durationMs], [1.02, 1.12], {
      extrapolateLeft: "clamp",
      extrapolateRight: "clamp",
    });
    const kenBurnsPanX = interpolate(localMs, [0, durationMs], [-10, 10], {
      extrapolateLeft: "clamp",
      extrapolateRight: "clamp",
    });
    const frameScale = interpolate(pop, [0, 1], [0.88, 1]);
    const frameLiftY = interpolate(pop, [0, 1], [48, 0]);
    const frameTilt = interpolate(pop, [0, 1], [-1.8, 0]);
    const glintX = interpolate(localMs, [120, Math.min(durationMs, 1150)], [-130, 175], {
      extrapolateLeft: "clamp",
      extrapolateRight: "clamp",
    });
    const blurIn = interpolate(localFrame, [0, 6], [10, 0], {
      extrapolateLeft: "clamp",
      extrapolateRight: "clamp",
    });

    return (
      <AbsoluteFill
        style={{
          opacity,
          zIndex: 18,
          backgroundColor: "#070614",
          fontFamily: FONT_STACK,
          overflow: "hidden",
          pointerEvents: "none",
        }}
      >
        {/* 1. Blurred ambient backdrop copy (zero black bars for landscape/square photos!) */}
        <Img
          src={active.imageUrl}
          style={{
            position: "absolute",
            inset: "-10%",
            width: "120%",
            height: "120%",
            objectFit: "cover",
            filter: "blur(38px) brightness(0.42) saturate(1.28)",
            transform: `scale(${kenBurnsScale * 1.04})`,
          }}
        />

        {/* 2. Subtle dark radial vignette + accent glow aura */}
        <AbsoluteFill
          style={{
            background: `radial-gradient(ellipse at 50% 40%, ${accent}22 0%, rgba(8,7,20,0.52) 48%, rgba(5,4,14,0.88) 100%)`,
          }}
        />

        {/* 3. Subtle architectural grid texture */}
        <AbsoluteFill
          style={{
            backgroundImage:
              "linear-gradient(rgba(255,255,255,0.035) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,0.035) 1px, transparent 1px)",
            backgroundSize: "64px 64px",
          }}
        />

        {/* 4. Top rounded pill headline */}
        {active.headline && (
          <div
            style={{
              position: "absolute",
              top: "10.5%",
              left: "8%",
              right: "8%",
              textAlign: "center",
              zIndex: 4,
              transform: `translateY(${interpolate(pop, [0, 1], [-22, 0])}px) scale(${0.92 + 0.08 * pop})`,
            }}
          >
            <span
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: 14,
                padding: "14px 34px",
                borderRadius: 999,
                background: "rgba(12, 11, 28, 0.78)",
                border: `1.5px solid ${accent}88`,
                boxShadow: `0 18px 46px rgba(0,0,0,0.45), 0 0 28px ${accent}28`,
                color: "#FFFFFF",
                fontSize: 40,
                fontWeight: 900,
                letterSpacing: "-0.02em",
                backdropFilter: "blur(14px)",
              }}
            >
              <span
                style={{
                  width: 14,
                  height: 14,
                  borderRadius: 99,
                  backgroundColor: accent,
                  boxShadow: `0 0 16px ${accent}`,
                  flexShrink: 0,
                }}
              />
              {active.headline}
            </span>
          </div>
        )}

        {/* 5. Floating rounded showcase frame with Ken Burns + premium color filter + shimmer */}
        <div
          style={{
            position: "absolute",
            top: "19.5%",
            left: "8%",
            right: "8%",
            height: "41%",
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            justifyContent: "center",
            zIndex: 3,
            transform: `translateY(${frameLiftY}px) scale(${frameScale}) rotate(${frameTilt}deg)`,
            filter: `blur(${blurIn}px)`,
          }}
        >
          <div
            style={{
              position: "relative",
              width: "100%",
              height: "100%",
              borderRadius: 40,
              overflow: "hidden",
              backgroundColor: "#0E0C22",
              border: `2.5px solid ${accent}77`,
              boxShadow: `0 40px 100px rgba(0,0,0,0.72), 0 0 0 8px rgba(255,255,255,0.06), 0 0 60px ${accent}33`,
            }}
          >
            <Img
              src={active.imageUrl}
              style={{
                width: "100%",
                height: "100%",
                objectFit: "cover",
                filter: "contrast(1.1) saturate(1.14) brightness(1.03)",
                transform: `scale(${kenBurnsScale}) translateX(${kenBurnsPanX}px)`,
              }}
            />

            {/* Soft inner cinematic rim vignette */}
            <div
              style={{
                position: "absolute",
                inset: 0,
                background:
                  "linear-gradient(180deg, rgba(255,255,255,0.08) 0%, transparent 24%, transparent 72%, rgba(6,6,18,0.42) 100%)",
              }}
            />

            {/* Diagonal light shimmer glint on entry */}
            <div
              style={{
                position: "absolute",
                top: "-30%",
                bottom: "-30%",
                left: `${glintX}%`,
                width: "34%",
                background:
                  "linear-gradient(90deg, transparent 0%, rgba(255,255,255,0.28) 50%, transparent 100%)",
                transform: "skewX(-22deg)",
                mixBlendMode: "screen",
              }}
            />

            {/* Subtle editorial film grain inside frame */}
            <div
              style={{
                position: "absolute",
                inset: 0,
                opacity: 0.06,
                mixBlendMode: "overlay",
                backgroundImage:
                  "url(\"data:image/svg+xml,%3Csvg viewBox='0 0 180 180' xmlns='http://www.w3.org/2000/svg'%3E%3Cfilter id='g'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.88' numOctaves='2' stitchTiles='stitch'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23g)'/%3E%3C/svg%3E\")",
              }}
            />

            {/* Minimal photographer attribution pill when sourced from Unsplash */}
            {active.attribution && (
              <div
                style={{
                  position: "absolute",
                  right: 18,
                  bottom: 16,
                  padding: "6px 14px",
                  borderRadius: 999,
                  background: "rgba(8, 8, 18, 0.58)",
                  border: "1px solid rgba(255,255,255,0.14)",
                  color: "rgba(255,255,255,0.78)",
                  fontSize: 18,
                  fontWeight: 600,
                  backdropFilter: "blur(8px)",
                }}
              >
                {active.attribution}
              </div>
            )}
          </div>

          {active.sublabel && (
            <div
              style={{
                marginTop: 22,
                padding: "10px 26px",
                borderRadius: 999,
                background: "rgba(10, 10, 24, 0.72)",
                border: "1px solid rgba(255,255,255,0.18)",
                color: "rgba(235, 233, 255, 0.92)",
                fontSize: 28,
                fontWeight: 700,
                letterSpacing: "-0.01em",
                backdropFilter: "blur(10px)",
                maxWidth: "96%",
                textAlign: "center",
              }}
            >
              {active.sublabel}
            </div>
          )}
        </div>

        {/* 6. Soft bottom scrim keeping captions crystal clear underneath */}
        <AbsoluteFill
          style={{
            background:
              "linear-gradient(to top, rgba(6,7,16,0.92) 0%, rgba(6,7,16,0.52) 22%, transparent 44%)",
            zIndex: 2,
          }}
        />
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
            {active.graphic && (
              <div style={{ display: "flex", justifyContent: "center", marginBottom: 30 }}>
                <ConceptGraphicBadge graphic={active.graphic} accent={accent} size={172} />
              </div>
            )}
            <div
              style={{
                fontSize: active.graphic
                  ? 104
                  : active.headline.length <= 6
                    ? 196
                    : 138,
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
