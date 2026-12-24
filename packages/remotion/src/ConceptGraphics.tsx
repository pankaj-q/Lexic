import React from "react";
import type { ConceptGraphicId } from "@lexic/schema";
import { interpolate, useCurrentFrame, useVideoConfig } from "remotion";

interface ConceptGraphicBadgeProps {
  graphic: ConceptGraphicId;
  accent: string;
  size?: number;
}

/**
 * Pure vector Remotion motion graphics for tech, brand, and editorial concepts
 * (cloud, AI/GPT/neural brain, search/Google, code, growth chart, rocket, shield,
 * video, speed bolt, globe, warning, idea) — zero external dependencies.
 */
export const ConceptGraphicBadge: React.FC<ConceptGraphicBadgeProps> = ({
  graphic,
  accent,
  size = 112,
}) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const t = frame / Math.max(1, fps);
  const floatY = Math.sin(t * 4.2) * 5;
  const pulse = 0.72 + Math.sin(t * 5.8) * 0.28;
  const spin = (t * 68) % 360;
  const barGrow = interpolate(frame, [0, 18], [0.2, 1], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });
  const dashOffset = interpolate(frame % 36, [0, 36], [36, 0]);

  return (
    <div
      style={{
        width: size,
        height: size,
        borderRadius: Math.round(size * 0.3),
        background: `radial-gradient(circle at 32% 28%, ${accent}38 0%, rgba(18, 16, 40, 0.92) 72%)`,
        border: `2px solid ${accent}88`,
        boxShadow: `0 16px 38px rgba(0,0,0,0.48), 0 0 32px ${accent}44`,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        flexShrink: 0,
        position: "relative",
        overflow: "hidden",
      }}
    >
      <svg
        width={Math.round(size * 0.66)}
        height={Math.round(size * 0.66)}
        viewBox="0 0 64 64"
        fill="none"
        style={{ transform: `translateY(${graphic === "rocket" ? floatY - 3 : floatY}px)` }}
      >
        {graphic === "cloud" && (
          <>
            <path
              d="M19 42h27a10 10 0 0 0 1.4-19.9A14 14 0 0 0 20.5 19a11 11 0 0 0-1.5 23Z"
              fill={`${accent}33`}
              stroke={accent}
              strokeWidth="3.2"
              strokeLinejoin="round"
            />
            <path
              d="M32 39V26m0 0-6 6m6-6 6 6"
              stroke="#FFFFFF"
              strokeWidth="3.2"
              strokeLinecap="round"
              strokeLinejoin="round"
              opacity={pulse}
            />
            <circle cx="20" cy="49" r="2.6" fill={accent} opacity={pulse} />
            <circle cx="32" cy="52" r="2.6" fill="#FFFFFF" opacity={0.9} />
            <circle cx="44" cy="49" r="2.6" fill={accent} opacity={pulse} />
          </>
        )}

        {graphic === "ai-brain" && (
          <>
            <circle
              cx="32"
              cy="32"
              r="21"
              stroke={`${accent}66`}
              strokeWidth="2.2"
              strokeDasharray="8 6"
              transform={`rotate(${spin} 32 32)`}
            />
            <circle cx="32" cy="32" r="9" fill={`${accent}44`} stroke={accent} strokeWidth="3" />
            <circle cx="32" cy="32" r="3.8" fill="#FFFFFF" opacity={pulse} />
            {[0, 60, 120, 180, 240, 300].map((deg) => {
              const rad = ((deg + spin * 0.6) * Math.PI) / 180;
              const x = 32 + Math.cos(rad) * 19;
              const y = 32 + Math.sin(rad) * 19;
              return (
                <g key={deg}>
                  <line
                    x1="32"
                    y1="32"
                    x2={x}
                    y2={y}
                    stroke={`${accent}88`}
                    strokeWidth="2"
                  />
                  <circle cx={x} cy={y} r="3.4" fill="#FFFFFF" />
                </g>
              );
            })}
          </>
        )}

        {graphic === "search" && (
          <>
            <circle
              cx="28"
              cy="28"
              r="14"
              fill={`${accent}28`}
              stroke={accent}
              strokeWidth="3.8"
            />
            <path
              d="M38.5 38.5 51 51"
              stroke="#FFFFFF"
              strokeWidth="4.4"
              strokeLinecap="round"
            />
            <circle
              cx="28"
              cy="28"
              r={8 + pulse * 4}
              stroke="#FFFFFF"
              strokeWidth="1.8"
              opacity={0.45 * pulse}
            />
            <path
              d="M22 24a8 8 0 0 1 8-4"
              stroke="#FFFFFF"
              strokeWidth="2.6"
              strokeLinecap="round"
            />
          </>
        )}

        {graphic === "code" && (
          <>
            <path
              d="M22 20 10 32l12 12"
              stroke={accent}
              strokeWidth="4"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            <path
              d="M42 20 54 32 42 44"
              stroke={accent}
              strokeWidth="4"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            <path
              d="M36 16 28 48"
              stroke="#FFFFFF"
              strokeWidth="3.6"
              strokeLinecap="round"
              opacity={pulse}
            />
          </>
        )}

        {graphic === "chart-up" && (
          <>
            <rect x="10" y={48 - 14 * barGrow} width="9" height={14 * barGrow} rx="3" fill={`${accent}77`} />
            <rect x="23" y={48 - 22 * barGrow} width="9" height={22 * barGrow} rx="3" fill={accent} />
            <rect x="36" y={48 - 30 * barGrow} width="9" height={30 * barGrow} rx="3" fill="#FFFFFF" />
            <path
              d="M11 33 27 22 37 25 52 12"
              stroke="#FFFFFF"
              strokeWidth="3.5"
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeDasharray="36"
              strokeDashoffset={dashOffset * 0.25}
            />
            <path d="M44 12h8v8" stroke={accent} strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round" />
          </>
        )}

        {graphic === "rocket" && (
          <>
            <path
              d="M32 9c8 8 11 19 11 27l-5 4H26l-5-4c0-8 3-19 11-27Z"
              fill={`${accent}44`}
              stroke="#FFFFFF"
              strokeWidth="3.2"
              strokeLinejoin="round"
            />
            <circle cx="32" cy="24" r="5" fill={accent} />
            <path d="M21 31l-7 7 7 2M43 31l7 7-7 2" stroke={accent} strokeWidth="3" strokeLinejoin="round" />
            <path
              d="M27 42c1.5 5 3.5 9 5 11 1.5-2 3.5-6 5-11"
              fill={accent}
              opacity={pulse}
              transform={`scale(1 ${0.85 + pulse * 0.25})`}
              style={{ transformOrigin: "32px 42px" }}
            />
          </>
        )}

        {graphic === "shield" && (
          <>
            <path
              d="M32 8 14 15v16c0 12 7.8 20.8 18 25 10.2-4.2 18-13 18-25V15L32 8Z"
              fill={`${accent}33`}
              stroke={accent}
              strokeWidth="3.4"
              strokeLinejoin="round"
            />
            <path
              d="m23 32 6 6 12-13"
              stroke="#FFFFFF"
              strokeWidth="3.8"
              strokeLinecap="round"
              strokeLinejoin="round"
              opacity={pulse}
            />
          </>
        )}

        {graphic === "video" && (
          <>
            <circle
              cx="32"
              cy="32"
              r={20 + pulse * 3}
              stroke={`${accent}55`}
              strokeWidth="2.4"
              opacity={pulse}
            />
            <circle cx="32" cy="32" r="17" fill={`${accent}33`} stroke={accent} strokeWidth="3.2" />
            <path d="M27 23l16 9-16 9V23Z" fill="#FFFFFF" />
          </>
        )}

        {graphic === "bolt" && (
          <path
            d="M36 7 15 35h16l-3 22 21-28H33L36 7Z"
            fill={accent}
            stroke="#FFFFFF"
            strokeWidth="2.6"
            strokeLinejoin="round"
            opacity={0.85 + pulse * 0.15}
          />
        )}

        {graphic === "globe" && (
          <>
            <circle cx="32" cy="32" r="20" fill={`${accent}26`} stroke={accent} strokeWidth="3.2" />
            <ellipse
              cx="32"
              cy="32"
              rx={8 + Math.abs(Math.sin(t * 2.2)) * 8}
              ry="20"
              stroke="#FFFFFF"
              strokeWidth="2.4"
              opacity="0.85"
            />
            <path d="M13 25h38M13 39h38M12 32h40" stroke={`${accent}aa`} strokeWidth="2.2" />
          </>
        )}

        {graphic === "warning" && (
          <>
            <path
              d="M32 10 8 50h48L32 10Z"
              fill={`${accent}33`}
              stroke={accent}
              strokeWidth="3.4"
              strokeLinejoin="round"
            />
            <path d="M32 24v13" stroke="#FFFFFF" strokeWidth="4.2" strokeLinecap="round" opacity={pulse} />
            <circle cx="32" cy="43.5" r="2.8" fill="#FFFFFF" opacity={pulse} />
          </>
        )}

        {graphic === "idea" && (
          <>
            <path
              d="M23 39c-4.5-3.2-7-7.8-7-13a16 16 0 1 1 32 0c0 5.2-2.5 9.8-7 13l-2 5H25l-2-5Z"
              fill={`${accent}3a`}
              stroke={accent}
              strokeWidth="3.2"
              strokeLinejoin="round"
            />
            <path d="M26 50h12M28 55h8" stroke="#FFFFFF" strokeWidth="3.2" strokeLinecap="round" />
            <circle cx="32" cy="25" r={6 + pulse * 2.5} fill="#FFFFFF" opacity={0.45 * pulse} />
          </>
        )}
      </svg>
    </div>
  );
};
