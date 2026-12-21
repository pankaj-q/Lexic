"use client";

export type UiSoundKind =
  | "click"
  | "toggle"
  | "upload"
  | "submit"
  | "approve"
  | "discard"
  | "micStart"
  | "micStop"
  | "error";

const STORAGE_KEY = "lexic_ui_sound_enabled";
// Quiet, refined studio feedback: ~12% master volume (10–15% range)
const MASTER_VOLUME = 0.12;

let audioCtx: AudioContext | null = null;

function getContext(): AudioContext | null {
  if (typeof window === "undefined") return null;
  const Ctx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext })
      .webkitAudioContext;
  if (!Ctx) return null;
  if (!audioCtx) {
    audioCtx = new Ctx();
  }
  if (audioCtx.state === "suspended") {
    void audioCtx.resume().catch(() => undefined);
  }
  return audioCtx;
}

export function isSoundEnabled(): boolean {
  if (typeof window === "undefined") return true;
  try {
    const saved = window.localStorage.getItem(STORAGE_KEY);
    return saved === null ? true : saved === "true";
  } catch {
    return true;
  }
}

export function setSoundEnabled(enabled: boolean): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(STORAGE_KEY, String(enabled));
  } catch {
    // ignore storage errors in restricted browsing modes
  }
}

function playTone(
  ctx: AudioContext,
  opts: {
    freqStart: number;
    freqEnd?: number;
    durationSec: number;
    delaySec?: number;
    type?: OscillatorType;
    gain?: number;
  },
): void {
  const startAt = ctx.currentTime + (opts.delaySec ?? 0);
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  const peak = (opts.gain ?? 1) * MASTER_VOLUME;

  osc.type = opts.type ?? "sine";
  osc.frequency.setValueAtTime(opts.freqStart, startAt);
  if (opts.freqEnd !== undefined) {
    osc.frequency.exponentialRampToValueAtTime(
      Math.max(40, opts.freqEnd),
      startAt + opts.durationSec,
    );
  }

  gain.gain.setValueAtTime(0.0001, startAt);
  gain.gain.linearRampToValueAtTime(peak, startAt + 0.009);
  gain.gain.exponentialRampToValueAtTime(0.0001, startAt + opts.durationSec);

  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(startAt);
  osc.stop(startAt + opts.durationSec + 0.02);
}

/**
 * Plays a subtle procedural Web Audio micro-sound (10–15% volume, zero network assets).
 */
export function playUiSound(kind: UiSoundKind): void {
  if (!isSoundEnabled()) return;
  const ctx = getContext();
  if (!ctx) return;

  switch (kind) {
    case "click":
      playTone(ctx, { freqStart: 520, freqEnd: 380, durationSec: 0.055, gain: 0.85 });
      break;
    case "toggle":
      playTone(ctx, { freqStart: 480, freqEnd: 620, durationSec: 0.065, gain: 0.85 });
      break;
    case "upload":
      playTone(ctx, { freqStart: 440, durationSec: 0.09, gain: 0.8 });
      playTone(ctx, { freqStart: 660, durationSec: 0.14, delaySec: 0.065, gain: 0.9 });
      break;
    case "submit":
      playTone(ctx, { freqStart: 392, durationSec: 0.08, gain: 0.85 });
      playTone(ctx, { freqStart: 523.25, durationSec: 0.11, delaySec: 0.055, gain: 0.95 });
      playTone(ctx, { freqStart: 659.25, durationSec: 0.16, delaySec: 0.11, gain: 0.9 });
      break;
    case "approve":
      playTone(ctx, { freqStart: 523.25, durationSec: 0.12, gain: 0.9 });
      playTone(ctx, { freqStart: 659.25, durationSec: 0.18, delaySec: 0.075, gain: 1.0 });
      break;
    case "discard":
      playTone(ctx, { freqStart: 340, freqEnd: 230, durationSec: 0.09, type: "triangle", gain: 0.75 });
      break;
    case "micStart":
      playTone(ctx, { freqStart: 580, freqEnd: 760, durationSec: 0.07, gain: 0.85 });
      break;
    case "micStop":
      playTone(ctx, { freqStart: 700, freqEnd: 500, durationSec: 0.07, gain: 0.8 });
      break;
    case "error":
      playTone(ctx, { freqStart: 240, freqEnd: 180, durationSec: 0.14, type: "triangle", gain: 0.8 });
      break;
  }
}
