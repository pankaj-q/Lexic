import path from "node:path";
import { Lexic } from "@lexic/core";

let singleton: Lexic | null = null;

export function getLexic(): Lexic {
  if (!singleton) {
    const repoRoot = path.resolve(process.cwd(), "..", "..");
    const dataDir =
      process.env.LEXIC_DATA_DIR
        ? path.resolve(process.env.LEXIC_DATA_DIR)
        : path.join(repoRoot, ".lexic-data");
    singleton = new Lexic({ dataDir });
  }
  return singleton;
}

export function getRemotionEntryPath(): string {
  return path.resolve(process.cwd(), "..", "..", "packages", "remotion", "src", "Root.tsx");
}
