"use client";

export type UiSoundKind =
  | "click"
  | "toggle"
  | "upload"
  | "submit"
  | "approve"
  | "discard"
  | "ready"
  | "micStart"
  | "micStop"
  | "error";

const STORAGE_KEY = "lexic_ui_sound_enabled";
// Subtle hardware-like tactile volume: 13% master gain (10–15% range)
const MASTER_VOLUME = 0.13;

let audioCtx: AudioContext | null = null;
let noiseBuffer: AudioBuffer | null = null;
let unlockBound = false;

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
  if (!noiseBuffer) {
    const len = Math.floor(audioCtx.sampleRate * 0.04);
    const buffer = audioCtx.createBuffer(1, len, audioCtx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < len; i++) {
      data[i] = (Math.random() * 2 - 1) * (1 - i / len);
    }
    noiseBuffer = buffer;
  }
  if (audioCtx.state === "suspended") {
    void audioCtx.resume().catch(() => undefined);
  }
  return audioCtx;
}

/**
 * Unlocks Web Audio on the very first user gesture so every action sound plays cleanly.
 */
export function ensureAudioUnlocked(): void {
  if (typeof window === "undefined" || unlockBound) return;
  unlockBound = true;
  const unlock = () => {
    getContext();
    window.removeEventListener("pointerdown", unlock);
    window.removeEventListener("keydown", unlock);
  };
  window.addEventListener("pointerdown", unlock, { passive: true, once: true });
  window.addEventListener("keydown", unlock, { passive: true, once: true });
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
    // ignore storage errors
  }
}

function playCeramicTap(ctx: AudioContext, freq = 900, gainAmt = 0.7): void {
  if (!noiseBuffer) return;
  const now = ctx.currentTime;
  const src = ctx.createBufferSource();
  src.buffer = noiseBuffer;

  const filter = ctx.createBiquadFilter();
  filter.type = "bandpass";
  filter.frequency.setValueAtTime(freq, now);
  filter.Q.setValueAtTime(2.6, now);

  const gain = ctx.createGain();
  gain.gain.setValueAtTime(MASTER_VOLUME * gainAmt, now);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.028);

  src.connect(filter);
  filter.connect(gain);
  gain.connect(ctx.destination);
  src.start(now);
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
      Math.max(50, opts.freqEnd),
      startAt + opts.durationSec,
    );
  }

  gain.gain.setValueAtTime(0.0001, startAt);
  gain.gain.linearRampToValueAtTime(peak, startAt + 0.007);
  gain.gain.exponentialRampToValueAtTime(0.0001, startAt + opts.durationSec);

  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(startAt);
  osc.stop(startAt + opts.durationSec + 0.02);
}

/**
 * Plays a subtle, hardware-inspired tactile sound (~13% volume, zero network assets).
 */
export function playUiSound(kind: UiSoundKind): void {
  if (!isSoundEnabled()) return;
  const ctx = getContext();
  if (!ctx) return;

  switch (kind) {
    case "click":
      playCeramicTap(ctx, 1100, 0.85);
      playTone(ctx, { freqStart: 360, freqEnd: 240, durationSec: 0.042, gain: 0.45 });
      break;
    case "toggle":
      playCeramicTap(ctx, 1350, 0.7);
      playTone(ctx, { freqStart: 420, freqEnd: 560, durationSec: 0.055, gain: 0.55 });
      break;
    case "upload":
      playTone(ctx, { freqStart: 392, durationSec: 0.085, gain: 0.6 });
      playTone(ctx, { freqStart: 587.33, durationSec: 0.14, delaySec: 0.06, gain: 0.72 });
      break;
    case "submit":
      playCeramicTap(ctx, 980, 0.7);
      playTone(ctx, { freqStart: 349.23, durationSec: 0.08, gain: 0.6 });
      playTone(ctx, { freqStart: 523.25, durationSec: 0.14, delaySec: 0.055, gain: 0.72 });
      break;
    case "approve":
      playTone(ctx, { freqStart: 523.25, durationSec: 0.11, gain: 0.68 });
      playTone(ctx, { freqStart: 659.25, durationSec: 0.18, delaySec: 0.07, gain: 0.78 });
      break;
    case "ready":
      playTone(ctx, { freqStart: 392, durationSec: 0.12, gain: 0.6 });
      playTone(ctx, { freqStart: 493.88, durationSec: 0.13, delaySec: 0.08, gain: 0.65 });
      playTone(ctx, { freqStart: 587.33, durationSec: 0.22, delaySec: 0.16, gain: 0.78 });
      break;
    case "discard":
      playCeramicTap(ctx, 620, 0.65);
      playTone(ctx, { freqStart: 280, freqEnd: 185, durationSec: 0.085, type: "triangle", gain: 0.55 });
      break;
    case "micStart":
      playTone(ctx, { freqStart: 520, freqEnd: 740, durationSec: 0.07, gain: 0.65 });
      break;
    case "micStop":
      playTone(ctx, { freqStart: 680, freqEnd: 460, durationSec: 0.07, gain: 0.6 });
      break;
    case "error":
      playTone(ctx, { freqStart: 210, freqEnd: 160, durationSec: 0.13, type: "triangle", gain: 0.65 });
      break;
  }
}
