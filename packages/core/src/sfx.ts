import fs from "node:fs/promises";
import path from "node:path";
import type {
  CaptionWord,
  SfxEvent,
  SfxType,
  StyleBlueprint,
  ZoomEvent,
} from "@lexic/schema";
import { runProcess } from "./ffmpeg.js";

const WORD_SFX_MIN_GAP_MS = 1600;
const WORD_SFX_ZOOM_BUFFER_MS = 900;
const MAX_WORD_SFX_PER_CLIP = 8;

/**
 * Selects a distinct, minimal SFX type based on the emphasized word's character,
 * avoiding back-to-back repetition so word accents feel crisp and intentional.
 */
export function pickWordSfxType(
  rawText: string,
  prevType: SfxType | null,
  seqIndex: number,
): SfxType {
  const word = rawText.trim();
  if (/[\d%$₹€£]/.test(word)) {
    return prevType === "tick" ? "click" : "tick";
  }
  if (/[!?।]$/.test(word)) {
    return prevType === "chime" ? "blip" : "chime";
  }
  const palette: SfxType[] = ["click", "pop", "blip"];
  const picked = palette[seqIndex % palette.length]!;
  return picked === prevType ? palette[(seqIndex + 1) % palette.length]! : picked;
}

/**
 * Schedules subtle word-level SFX on emphasized caption words with cooldowns
 * and gentle volume (-20 to -22 dB default) so speech stays crystal clear.
 */
export function planWordSfxEvents(
  captionWords: CaptionWord[],
  blueprint: StyleBlueprint,
  existingEvents: SfxEvent[] = [],
): SfxEvent[] {
  if (!blueprint.audio.enableSfx || blueprint.audio.enableWordSfx === false) {
    return [];
  }

  const baseGainDb = blueprint.audio.sfxGainDb ?? -14;
  // Keep word clicks noticeably softer than zoom accents so they feel minimal & clean
  const wordGainBase = Math.max(-30, Math.min(-18, baseGainDb - 6));
  const usedTimes = existingEvents.map((e) => e.atMs);
  const wordEvents: SfxEvent[] = [];
  let lastWordMs = -Infinity;
  let prevType: SfxType | null = null;

  for (const w of captionWords) {
    if (wordEvents.length >= MAX_WORD_SFX_PER_CLIP) break;
    if (!w.emphasis) continue;

    const atMs = Math.max(0, Math.round(w.startMs));
    if (atMs - lastWordMs < WORD_SFX_MIN_GAP_MS) continue;
    if (usedTimes.some((t) => Math.abs(t - atMs) < WORD_SFX_ZOOM_BUFFER_MS)) continue;

    const type = pickWordSfxType(w.text, prevType, wordEvents.length);
    const gainDb =
      type === "tick" || type === "click"
        ? Math.max(-32, wordGainBase - 1)
        : type === "chime"
          ? Math.max(-32, wordGainBase - 2)
          : wordGainBase;

    wordEvents.push({
      id: `wsfx_${wordEvents.length + 1}`,
      type,
      atMs,
      gainDb,
    });
    lastWordMs = atMs;
    prevType = type;
  }

  return wordEvents;
}

export function planSfxEvents(
  zoomEvents: ZoomEvent[],
  blueprint: StyleBlueprint,
  captionWords?: CaptionWord[],
): SfxEvent[] {
  if (!blueprint.audio.enableSfx) return [];
  const gainDb = blueprint.audio.sfxGainDb ?? -14;
  const zoomSfx: SfxEvent[] = [];

  zoomEvents.slice(0, 5).forEach((z, idx) => {
    const type: SfxType = idx === 0 ? "whoosh" : idx % 2 === 1 ? "pop" : "chime";
    zoomSfx.push({
      id: `sfx_${idx + 1}`,
      type,
      atMs: Math.max(0, z.startMs - (type === "whoosh" ? 80 : 0)),
      gainDb: type === "pop" ? Math.max(-28, gainDb - 2) : gainDb,
    });
  });

  const wordSfx = captionWords?.length
    ? planWordSfxEvents(captionWords, blueprint, zoomSfx)
    : [];

  return [...zoomSfx, ...wordSfx].sort((a, b) => a.atMs - b.atMs);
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
    click: path.join(sfxDir, "click.wav"),
    tick: path.join(sfxDir, "tick.wav"),
    blip: path.join(sfxDir, "blip.wav"),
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
    // Crisp short sine pitch pop for emphasis zooms / words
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

  if (!(await exists(paths.click))) {
    // Minimal tactile soft click for key spoken words
    await runProcess("ffmpeg", [
      "-y",
      "-f",
      "lavfi",
      "-i",
      "sine=frequency=1420:duration=0.038",
      "-af",
      "highpass=f=700,afade=t=in:st=0:d=0.003,afade=t=out:st=0.006:d=0.032,volume=0.38",
      "-ar",
      "48000",
      "-ac",
      "2",
      paths.click,
    ]);
  }

  if (!(await exists(paths.tick))) {
    // Delicate high tick for numbers, percentages, and stats
    await runProcess("ffmpeg", [
      "-y",
      "-f",
      "lavfi",
      "-i",
      "sine=frequency=2240:duration=0.026",
      "-af",
      "highpass=f=1200,afade=t=in:st=0:d=0.002,afade=t=out:st=0.005:d=0.021,volume=0.32",
      "-ar",
      "48000",
      "-ac",
      "2",
      paths.tick,
    ]);
  }

  if (!(await exists(paths.blip))) {
    // Soft rounded mid-tone blip for alternating emphasis words
    await runProcess("ffmpeg", [
      "-y",
      "-f",
      "lavfi",
      "-i",
      "sine=frequency=660:duration=0.065",
      "-af",
      "afade=t=in:st=0:d=0.006,afade=t=out:st=0.012:d=0.053,volume=0.34",
      "-ar",
      "48000",
      "-ac",
      "2",
      paths.blip,
    ]);
  }

  return paths;
}
