import path from "node:path";
import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  outputFileTracingRoot: path.join(__dirname, "..", ".."),
  transpilePackages: ["@lexic/schema", "@lexic/remotion"],
  serverExternalPackages: [
    "@lexic/core",
    "@remotion/renderer",
    "@remotion/bundler",
    "esbuild",
  ],
  experimental: {
    serverActions: {
      bodySizeLimit: "500mb",
    },
  },
};

export default nextConfig;
