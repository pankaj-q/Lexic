import fs from "node:fs/promises";
import path from "node:path";
import type { SfxEvent, SfxType, StyleBlueprint, ZoomEvent } from "@lexic/schema";
import { runProcess } from "./ffmpeg.js";

export function planSfxEvents(
  zoomEvents: ZoomEvent[],
  blueprint: StyleBlueprint,
): SfxEvent[] {
  if (!blueprint.audio.enableSfx) return [];
  const gainDb = blueprint.audio.sfxGainDb ?? -14;
  const events: SfxEvent[] = [];

  zoomEvents.slice(0, 5).forEach((z, idx) => {
    const type: SfxType = idx === 0 ? "whoosh" : idx % 2 === 1 ? "pop" : "chime";
    events.push({
      id: `sfx_${idx + 1}`,
      type,
      atMs: Math.max(0, z.startMs - (type === "whoosh" ? 80 : 0)),
      gainDb: type === "pop" ? Math.max(-28, gainDb - 2) : gainDb,
    });
  });

  return events;
}

/**
 * Generates crisp, royalty-free SFX WAV files locally using FFmpeg lavfi synthesis.
 * Zero external downloads or copyright risk.
 */
export async function ensureSfxAssets(sfxDir: string): Promise<Record<SfxType, string>> {
  await fs.mkdir(sfxDir, { recursive: true });
  const paths: Record<SfxType, string> = {
    whoosh: path.join(sfxDir, "whoosh.wav"),
    pop: path.join(sfxDir, "pop.wav"),
    chime: path.join(sfxDir, "chime.wav"),
  };

  const exists = async (p: string) =>
    fs
      .stat(p)
      .then((s) => s.size > 100)
      .catch(() => false);

  if (!(await exists(paths.whoosh))) {
    // Filtered soft noise sweep mimicking a subtle whoosh transition
    await runProcess("ffmpeg", [
      "-y",
      "-f",
      "lavfi",
      "-i",
      "anoisesrc=color=pink:amplitude=0.4:duration=0.28",
      "-af",
      "highpass=f=300,lowpass=f=2400,afade=t=in:st=0:d=0.14,afade=t=out:st=0.14:d=0.14",
      "-ar",
      "48000",
      "-ac",
      "2",
      paths.whoosh,
    ]);
  }

  if (!(await exists(paths.pop))) {
    // Crisp short sine pitch pop for emphasis zooms
    await runProcess("ffmpeg", [
      "-y",
      "-f",
      "lavfi",
      "-i",
      "sine=frequency=520:duration=0.09",
      "-af",
      "afade=t=in:st=0:d=0.008,afade=t=out:st=0.015:d=0.075,volume=0.45",
      "-ar",
      "48000",
      "-ac",
      "2",
      paths.pop,
    ]);
  }

  if (!(await exists(paths.chime))) {
    // Soft bell accent for key takeaways
    await runProcess("ffmpeg", [
      "-y",
      "-f",
      "lavfi",
      "-i",
      "sine=frequency=880:duration=0.22",
      "-af",
      "afade=t=in:st=0:d=0.01,afade=t=out:st=0.04:d=0.18,volume=0.28",
      "-ar",
      "48000",
      "-ac",
      "2",
      paths.chime,
    ]);
  }

  return paths;
}
