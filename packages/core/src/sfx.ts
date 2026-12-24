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

const WORD_SFX_MIN_GAP_MS = 1800;
const WORD_SFX_ZOOM_BUFFER_MS = 950;

const MONEY_RE =
  /[\$₹€£]|\b(billion|million|trillion|thousand|crore|lakh|lakhs|rupee|rupees|dollar|dollars|paisa|money|revenue|profit|income|salary|earn|earned|rich|wealth|price|cost|fund|funding|valuation|sales|cash)\b|करोड़|लाख|रुपए|रुपये|पैसा|पैसे|कमाई|मुनाफा|अमीर/i;

const STAT_RE =
  /\d|%|\b(percent|percentage|double|triple|10x|5x|2x|ratio|average|score|stat|stats|data|growth|rate)\b|प्रतिशत|गुना/i;

const STOP_CONTRAST_RE =
  /\b(stop|never|mistake|wrong|fail|failed|truth|secret|reality|warning|avoid|trap|problem|shock|actually|literally|galti|sach|ruko|kabhi|nahi|galat)\b|गलती|सच|रुको|कभी|खतरा|समस्या|राज/i;

const MONEY_PALETTE: SfxType[] = ["coin_ding", "cash_chime", "sparkle"];
const STAT_PALETTE: SfxType[] = ["counter_tick", "chart_pop", "tick"];
const CONTRAST_PALETTE: SfxType[] = ["snap", "impact_soft", "thud_soft"];
const PUNCHLINE_PALETTE: SfxType[] = ["bell_soft", "chime", "glass_shimmer"];
const KEYWORD_PALETTE: SfxType[] = ["click", "pop", "blip", "typewriter", "ping"];

const ZOOM_OPEN_PALETTE: SfxType[] = ["whoosh", "air_swipe", "whip_whoosh", "low_pass"];
const ZOOM_ACCENT_PALETTE: SfxType[] = ["impact_soft", "sub_drop", "punch_kick", "pop", "chime"];
const ZOOM_OUT_CLICK_PALETTE: SfxType[] = ["click", "tick", "shutter"];

function pickNonRepeating(palette: SfxType[], prev: SfxType | null, idx: number): SfxType {
  const picked = palette[idx % palette.length]!;
  if (picked !== prev || palette.length === 1) return picked;
  return palette[(idx + 1) % palette.length]!;
}

/**
 * Selects a distinct, smooth studio SFX matching the spoken word's meaning & mood
 * (English, Hindi & Hinglish), never repeating the same sound back-to-back.
 */
export function pickWordSfxType(
  rawText: string,
  prevType: SfxType | null,
  seqIndex: number,
): SfxType {
  const word = rawText.trim();
  if (MONEY_RE.test(word)) {
    return pickNonRepeating(MONEY_PALETTE, prevType, seqIndex);
  }
  if (STAT_RE.test(word)) {
    return pickNonRepeating(STAT_PALETTE, prevType, seqIndex);
  }
  if (STOP_CONTRAST_RE.test(word)) {
    return pickNonRepeating(CONTRAST_PALETTE, prevType, seqIndex);
  }
  if (/[!?।]$/.test(word)) {
    return pickNonRepeating(PUNCHLINE_PALETTE, prevType, seqIndex);
  }
  return pickNonRepeating(KEYWORD_PALETTE, prevType, seqIndex);
}

function getWordSfxBudget(clipDurationMs: number, zoomSfxCount: number): number {
  const sec = Math.max(10, clipDurationMs / 1000);
  // Pro editorial rule: roughly 5–10 total subtle cues per 30–60s short
  const totalBudget = Math.min(12, Math.max(5, Math.round(sec / 5.5)));
  return Math.max(2, totalBudget - zoomSfxCount);
}

/**
 * Schedules smooth, contextual word-level SFX on emphasized words with cooldowns
 * and gentle volume (-19 to -23 dB default) so speech always stays crisp & upfront.
 */
export function planWordSfxEvents(
  captionWords: CaptionWord[],
  blueprint: StyleBlueprint,
  existingEvents: SfxEvent[] = [],
): SfxEvent[] {
  if (!blueprint.audio.enableSfx || blueprint.audio.enableWordSfx === false) {
    return [];
  }

  const lastWordEnd = captionWords[captionWords.length - 1]?.endMs ?? 30_000;
  const maxWordSfx = getWordSfxBudget(lastWordEnd, existingEvents.length);
  const baseGainDb = blueprint.audio.sfxGainDb ?? -14;
  // Keep word-level accents noticeably softer & smoother than transition whooshes
  const wordGainBase = Math.max(-30, Math.min(-18, baseGainDb - 6));
  const usedTimes = existingEvents.map((e) => e.atMs);
  const wordEvents: SfxEvent[] = [];
  let lastWordMs = -Infinity;
  let prevType: SfxType | null = null;

  for (const w of captionWords) {
    if (wordEvents.length >= maxWordSfx) break;
    const forceContextual = MONEY_RE.test(w.text) || STAT_RE.test(w.text);
    if (!w.emphasis && !forceContextual) continue;

    const atMs = Math.max(0, Math.round(w.startMs));
    if (atMs - lastWordMs < WORD_SFX_MIN_GAP_MS) continue;
    if (usedTimes.some((t) => Math.abs(t - atMs) < WORD_SFX_ZOOM_BUFFER_MS)) continue;

    const type = pickWordSfxType(w.text, prevType, wordEvents.length);
    const isDelicate =
      type === "tick" ||
      type === "click" ||
      type === "typewriter" ||
      type === "counter_tick" ||
      type === "sparkle";
    const gainDb = isDelicate
      ? Math.max(-32, wordGainBase - 1)
      : type === "impact_soft" || type === "thud_soft"
        ? Math.max(-30, wordGainBase + 1)
        : type === "chime" || type === "bell_soft" || type === "glass_shimmer"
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
  let prevZoomType: SfxType | null = null;
  const allowZoomOutClick = blueprint.audio.enableZoomOutClick !== false;
  const clickGainDb = Math.max(-28, Math.min(-18, gainDb - 5));

  zoomEvents.slice(0, 4).forEach((z, idx) => {
    const isSnap = z.easing === "snap-punch" || z.easing === "punch-in-out";
    let type: SfxType;
    if (idx === 0) {
      type = isSnap ? "impact_soft" : "whoosh";
    } else if (isSnap) {
      type = pickNonRepeating(ZOOM_ACCENT_PALETTE, prevZoomType, idx);
    } else {
      type = pickNonRepeating(ZOOM_OPEN_PALETTE, prevZoomType, idx);
    }

    const isWhooshFamily =
      type === "whoosh" ||
      type === "whip_whoosh" ||
      type === "air_swipe" ||
      type === "low_pass" ||
      type === "reverse_swell";

    zoomSfx.push({
      id: `sfx_${idx + 1}`,
      type,
      atMs: Math.max(0, z.startMs - (isWhooshFamily ? 85 : 0)),
      gainDb:
        type === "pop" || type === "sub_drop"
          ? Math.max(-28, gainDb - 2)
          : gainDb,
    });
    prevZoomType = type;

    // Crisp, subtle clicky sound when snapping back OUT from a zoom!
    if (allowZoomOutClick && z.endMs > z.startMs + 600) {
      const clickType = ZOOM_OUT_CLICK_PALETTE[idx % ZOOM_OUT_CLICK_PALETTE.length]!;
      zoomSfx.push({
        id: `sfx_out_${idx + 1}`,
        type: clickType,
        atMs: Math.max(0, Math.round(z.endMs - 20)),
        gainDb: clickType === "shutter" ? clickGainDb - 2 : clickGainDb,
      });
    }
  });

  const wordSfx = captionWords?.length
    ? planWordSfxEvents(captionWords, blueprint, zoomSfx)
    : [];

  return [...zoomSfx, ...wordSfx].sort((a, b) => a.atMs - b.atMs);
}

interface SfxRecipe {
  input: string;
  filter: string;
}

// 32 warm, studio-sculpted royalty-free FFmpeg lavfi recipes (smooth fades, zero harsh clipping)
const SFX_RECIPES: Record<SfxType, SfxRecipe> = {
  // --- Transitions / Whooshes (6) ---
  whoosh: {
    input: "anoisesrc=color=pink:amplitude=0.38:duration=0.30",
    filter: "highpass=f=240,lowpass=f=2600,afade=t=in:st=0:d=0.14:curve=qsin,afade=t=out:st=0.14:d=0.16:curve=qsin",
  },
  whip_whoosh: {
    input: "anoisesrc=color=pink:amplitude=0.45:duration=0.19",
    filter: "highpass=f=500,lowpass=f=4200,afade=t=in:st=0:d=0.05:curve=qsin,afade=t=out:st=0.05:d=0.14:curve=exp",
  },
  air_swipe: {
    input: "anoisesrc=color=white:amplitude=0.26:duration=0.24",
    filter: "highpass=f=1100,lowpass=f=5400,afade=t=in:st=0:d=0.09:curve=qsin,afade=t=out:st=0.09:d=0.15:curve=qsin",
  },
  low_pass: {
    input: "anoisesrc=color=brown:amplitude=0.52:duration=0.36",
    filter: "highpass=f=60,lowpass=f=900,afade=t=in:st=0:d=0.16:curve=qsin,afade=t=out:st=0.16:d=0.20:curve=qsin",
  },
  reverse_swell: {
    input: "anoisesrc=color=pink:amplitude=0.40:duration=0.45",
    filter: "highpass=f=200,lowpass=f=3200,afade=t=in:st=0:d=0.41:curve=exp,afade=t=out:st=0.41:d=0.04",
  },
  shutter: {
    input: "anoisesrc=color=white:amplitude=0.42:duration=0.055",
    filter: "highpass=f=1800,lowpass=f=7500,afade=t=in:st=0:d=0.004,afade=t=out:st=0.008:d=0.047:curve=exp",
  },

  // --- Clicks / Ticks / Tactile UI (6) ---
  click: {
    input: "sine=frequency=1420:duration=0.038",
    filter: "highpass=f=700,afade=t=in:st=0:d=0.003,afade=t=out:st=0.006:d=0.032:curve=exp,volume=0.38",
  },
  tick: {
    input: "sine=frequency=2240:duration=0.026",
    filter: "highpass=f=1200,afade=t=in:st=0:d=0.002,afade=t=out:st=0.005:d=0.021:curve=exp,volume=0.32",
  },
  typewriter: {
    input: "anoisesrc=color=white:amplitude=0.34:duration=0.028",
    filter: "bandpass=f=2800:width_type=q:w=2.0,afade=t=in:st=0:d=0.002,afade=t=out:st=0.005:d=0.023:curve=exp",
  },
  snap: {
    input: "anoisesrc=color=pink:amplitude=0.50:duration=0.048",
    filter: "bandpass=f=1900:width_type=q:w=1.8,afade=t=in:st=0:d=0.003,afade=t=out:st=0.007:d=0.041:curve=exp",
  },
  ping: {
    input: "sine=frequency=1568:duration=0.14",
    filter: "afade=t=in:st=0:d=0.004,afade=t=out:st=0.015:d=0.125:curve=exp,volume=0.28",
  },
  glitch_blip: {
    input: "sine=frequency=980:duration=0.055",
    filter: "tremolo=f=48:d=0.65,highpass=f=450,lowpass=f=3600,afade=t=in:st=0:d=0.003,afade=t=out:st=0.008:d=0.047:curve=exp,volume=0.34",
  },

  // --- Impacts / Hooks (5) ---
  impact_soft: {
    input: "sine=frequency=95:duration=0.28",
    filter: "lowpass=f=280,afade=t=in:st=0:d=0.006,afade=t=out:st=0.025:d=0.255:curve=exp,volume=0.65",
  },
  sub_drop: {
    input: "sine=frequency=64:duration=0.52",
    filter: "lowpass=f=160,afade=t=in:st=0:d=0.015,afade=t=out:st=0.06:d=0.46:curve=exp,volume=0.72",
  },
  boom_tight: {
    input: "sine=frequency=80:duration=0.34",
    filter: "lowpass=f=220,aecho=0.6:0.3:40:0.15,afade=t=in:st=0:d=0.008,afade=t=out:st=0.04:d=0.30:curve=exp,volume=0.60",
  },
  clap_hit: {
    input: "anoisesrc=color=pink:amplitude=0.48:duration=0.11",
    filter: "bandpass=f=1450:width_type=q:w=1.2,afade=t=in:st=0:d=0.003,afade=t=out:st=0.012:d=0.098:curve=exp",
  },
  punch_kick: {
    input: "sine=frequency=118:duration=0.18",
    filter: "lowpass=f=320,afade=t=in:st=0:d=0.004,afade=t=out:st=0.015:d=0.165:curve=exp,volume=0.62",
  },

  // --- Money / Stats / Numbers (5) ---
  coin_ding: {
    input: "sine=frequency=1975:duration=0.24",
    filter: "aecho=0.7:0.45:55:0.25,afade=t=in:st=0:d=0.003,afade=t=out:st=0.02:d=0.22:curve=exp,volume=0.28",
  },
  cash_chime: {
    input: "sine=frequency=1318:duration=0.28",
    filter: "aecho=0.8:0.5:48:0.32,afade=t=in:st=0:d=0.004,afade=t=out:st=0.03:d=0.25:curve=exp,volume=0.26",
  },
  counter_tick: {
    input: "sine=frequency=2680:duration=0.022",
    filter: "highpass=f=1400,afade=t=in:st=0:d=0.002,afade=t=out:st=0.004:d=0.018:curve=exp,volume=0.26",
  },
  chart_pop: {
    input: "sine=frequency=698:duration=0.085",
    filter: "afade=t=in:st=0:d=0.005,afade=t=out:st=0.014:d=0.071:curve=exp,volume=0.38",
  },
  sparkle: {
    input: "sine=frequency=2349:duration=0.30",
    filter: "tremolo=f=18:d=0.4,afade=t=in:st=0:d=0.015,afade=t=out:st=0.04:d=0.26:curve=exp,volume=0.20",
  },

  // --- Tension / Risers (5) ---
  riser_short: {
    input: "anoisesrc=color=pink:amplitude=0.36:duration=0.65",
    filter: "highpass=f=320,lowpass=f=3800,afade=t=in:st=0:d=0.58:curve=exp,afade=t=out:st=0.58:d=0.07",
  },
  riser_air: {
    input: "anoisesrc=color=white:amplitude=0.22:duration=0.75",
    filter: "highpass=f=1400,lowpass=f=6800,afade=t=in:st=0:d=0.66:curve=exp,afade=t=out:st=0.66:d=0.09",
  },
  glass_shimmer: {
    input: "sine=frequency=1760:duration=0.32",
    filter: "aecho=0.8:0.55:75:0.30,afade=t=in:st=0:d=0.012,afade=t=out:st=0.04:d=0.28:curve=exp,volume=0.22",
  },
  pulse_hit: {
    input: "sine=frequency=130:duration=0.22",
    filter: "lowpass=f=360,afade=t=in:st=0:d=0.008,afade=t=out:st=0.025:d=0.195:curve=exp,volume=0.50",
  },
  vinyl_stop: {
    input: "sine=frequency=340:duration=0.22",
    filter: "vibrato=f=6:d=0.45,afade=t=in:st=0:d=0.005,afade=t=out:st=0.02:d=0.20:curve=exp,volume=0.32",
  },

  // --- Editorial Emphasis (5) ---
  pop: {
    input: "sine=frequency=520:duration=0.09",
    filter: "afade=t=in:st=0:d=0.008,afade=t=out:st=0.015:d=0.075:curve=exp,volume=0.42",
  },
  chime: {
    input: "sine=frequency=880:duration=0.22",
    filter: "afade=t=in:st=0:d=0.01,afade=t=out:st=0.04:d=0.18:curve=exp,volume=0.28",
  },
  blip: {
    input: "sine=frequency=660:duration=0.065",
    filter: "afade=t=in:st=0:d=0.006,afade=t=out:st=0.012:d=0.053:curve=exp,volume=0.34",
  },
  bell_soft: {
    input: "sine=frequency=1046:duration=0.30",
    filter: "aecho=0.75:0.45:60:0.22,afade=t=in:st=0:d=0.008,afade=t=out:st=0.04:d=0.26:curve=exp,volume=0.24",
  },
  thud_soft: {
    input: "sine=frequency=110:duration=0.16",
    filter: "lowpass=f=260,afade=t=in:st=0:d=0.005,afade=t=out:st=0.02:d=0.14:curve=exp,volume=0.48",
  },
};

export const SFX_LIBRARY_NAMES: SfxType[] = Object.keys(SFX_RECIPES) as SfxType[];

/**
 * Generates only the requested (or all 32) royalty-free SFX WAV assets locally via FFmpeg lavfi.
 * Cached by filename so repeated renders stay instant & lightweight.
 */
export async function ensureSfxAssets(
  sfxDir: string,
  onlyTypes?: SfxType[],
): Promise<Record<SfxType, string>> {
  await fs.mkdir(sfxDir, { recursive: true });
  const paths = {} as Record<SfxType, string>;
  const targets = onlyTypes ? [...new Set(onlyTypes)] : SFX_LIBRARY_NAMES;

  for (const name of SFX_LIBRARY_NAMES) {
    paths[name] = path.join(sfxDir, `${name}.wav`);
  }

  const exists = async (p: string) =>
    fs
      .stat(p)
      .then((s) => s.size > 100)
      .catch(() => false);

  for (const name of targets) {
    const outPath = paths[name];
    if (await exists(outPath)) continue;
    const recipe = SFX_RECIPES[name];
    await runProcess("ffmpeg", [
      "-y",
      "-f",
      "lavfi",
      "-i",
      recipe.input,
      "-af",
      recipe.filter,
      "-ar",
      "48000",
      "-ac",
      "2",
      outPath,
    ]);
  }

  return paths;
}
