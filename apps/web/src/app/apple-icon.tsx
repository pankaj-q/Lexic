import { ImageResponse } from "next/og";

export const size = { width: 180, height: 180 };
export const contentType = "image/png";

export default function AppleIcon() {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          background: "linear-gradient(145deg, #8B7BFF 0%, #6C5CE7 55%, #4F3CD6 100%)",
          borderRadius: 42,
          position: "relative",
        }}
      >
        {/* 9:16 short-video frame */}
        <div
          style={{
            width: 74,
            height: 108,
            borderRadius: 20,
            background: "rgba(255,255,255,0.96)",
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            justifyContent: "center",
            gap: 10,
            boxShadow: "0 12px 28px rgba(34, 21, 110, 0.35)",
          }}
        >
          {/* Play triangle */}
          <div
            style={{
              width: 0,
              height: 0,
              borderTop: "16px solid transparent",
              borderBottom: "16px solid transparent",
              borderLeft: "26px solid #5C4AE7",
              marginLeft: 6,
              marginBottom: 4,
            }}
          />
          {/* Caption bars */}
          <div
            style={{
              width: 44,
              height: 8,
              borderRadius: 4,
              background: "#FFD60A",
            }}
          />
          <div
            style={{
              width: 30,
              height: 6,
              borderRadius: 3,
              background: "rgba(92,74,231,0.32)",
            }}
          />
        </div>
        {/* AI hook spark dot */}
        <div
          style={{
            position: "absolute",
            top: 26,
            right: 26,
            width: 24,
            height: 24,
            borderRadius: 999,
            background: "#FFD60A",
            boxShadow: "0 0 18px rgba(255,214,10,0.8)",
          }}
        />
      </div>
    ),
    { ...size },
  );
}
