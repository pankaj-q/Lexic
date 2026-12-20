import type { Config } from "tailwindcss";

const config: Config = {
  content: ["./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      fontFamily: {
        sans: [
          "var(--font-jakarta)",
          "var(--font-devanagari)",
          "system-ui",
          "sans-serif",
        ],
      },
      colors: {
        clay: {
          bg: "#eff1f7",
          surface: "#f8f9fd",
          accent: "#6f5ef6",
          accentDark: "#5846e8",
          mint: "#34d399",
          coral: "#fb7185",
          amber: "#fbbf24",
          ink: "#1f2338",
          muted: "#6b7290",
        },
      },
    },
  },
  plugins: [],
};

export default config;
