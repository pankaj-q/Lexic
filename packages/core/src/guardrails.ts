import {
  type CaptionWord,
  type ClipEDL,
  type EDLPatch,
  type TranscriptWord,
  type ZoomEvent,
  getPreset,
} from "@lexic/schema";
import { planSfxEvents } from "./sfx.js";
import { tightenClipTiming } from "./silence.js";

export function snapRangeToWords(
  startMs: number,
  endMs: number,
  words: TranscriptWord[],
  totalDurationMs: number,
  padBeforeMs = 80,
  padAfterMs = 140,
): { startMs: number; endMs: number } {
  const safeTotal = Math.max(1000, totalDurationMs);
  let clampedStart = Math.max(0, Math.min(startMs, safeTotal - 1000));
  let clampedEnd = Math.max(clampedStart + 1000, Math.min(endMs, safeTotal));

  if (words.length > 0) {
    const startWord = words.find((w) => w.endMs >= clampedStart);
    if (startWord) {
      clampedStart = Math.max(0, startWord.startMs - padBeforeMs);
    }
    const endCandidates = words.filter((w) => w.startMs <= clampedEnd);
    const endWord = endCandidates[endCandidates.length - 1];
    if (endWord) {
      clampedEnd = Math.min(safeTotal, Math.max(clampedStart + 1000, endWord.endMs + padAfterMs));
    }
  }

  return {
    startMs: Math.round(clampedStart),
    endMs: Math.round(clampedEnd),
  };
}

export function extractClipCaptionWords(
  words: TranscriptWord[],
  clipStartMs: number,
  clipEndMs: number,
  emphasisTerms: string[] = [],
): CaptionWord[] {
  const emphasisSet = new Set(
    emphasisTerms.map((t) => t.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "")).filter(Boolean),
  );

  return words
    .filter((w) => w.endMs > clipStartMs && w.startMs < clipEndMs)
    .map((w) => {
      const startMs = Math.max(0, Math.round(w.startMs - clipStartMs));
      const endMs = Math.max(startMs + 80, Math.round(Math.min(w.endMs, clipEndMs) - clipStartMs));
      const normalized = w.text.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
      const emphasis = emphasisSet.has(normalized) || /\d/.test(w.text);
      return {
        text: w.text,
        startMs,
        endMs,
        emphasis,
      };
    });
}

export function clampZoomEvents(
  events: ZoomEvent[],
  durationMs: number,
  opts: {
    maxScale?: number;
    minCooldownMs?: number;
    maxEventsPerMin?: number;
  } = {},
): ZoomEvent[] {
  const maxScale = Math.min(1.35, opts.maxScale ?? 1.25);
  const minCooldownMs = opts.minCooldownMs ?? 3200;
  const maxCount = Math.max(
    1,
    Math.ceil((durationMs / 60000) * (opts.maxEventsPerMin ?? 6)),
  );

  const sorted = [...events]
    .filter((ev) => ev.endMs > ev.startMs)
    .sort((a, b) => a.startMs - b.startMs);

  const out: ZoomEvent[] = [];
  let lastEnd = -minCooldownMs;

  for (const ev of sorted) {
    if (out.length >= maxCount) break;
    const startMs = Math.max(0, Math.round(ev.startMs));
    const endMs = Math.min(durationMs, Math.round(ev.endMs));
    if (endMs - startMs < 700) continue;
    if (startMs - lastEnd < minCooldownMs * 0.5 && out.length > 0) continue;

    out.push({
      id: ev.id,
      startMs,
      endMs,
      scale: Math.min(maxScale, Math.max(1.0, Number(ev.scale.toFixed(3)))),
      easing: ev.easing ?? "spring",
      reason: ev.reason ?? "emphasis",
    });
    lastEnd = endMs;
  }

  return out;
}

export function deduplicateRanges<T extends { startMs: number; endMs: number }>(
  ranges: T[],
  minOverlapRatio = 0.4,
): T[] {
  const kept: T[] = [];
  for (const candidate of ranges) {
    const candDur = Math.max(1, candidate.endMs - candidate.startMs);
    const overlaps = kept.some((existing) => {
      const overlap = Math.max(
        0,
        Math.min(candidate.endMs, existing.endMs) -
          Math.max(candidate.startMs, existing.startMs),
      );
      const exDur = Math.max(1, existing.endMs - existing.startMs);
      return overlap / Math.min(candDur, exDur) >= minOverlapRatio;
    });
    if (!overlaps) kept.push(candidate);
  }
  return kept;
}

export function clampSafePositionY(value: number): number {
  return Math.min(78, Math.max(20, value));
}

export function applyEDLPatch(
  clip: ClipEDL,
  patch: EDLPatch,
  commandText: string,
  allTranscriptWords: TranscriptWord[],
  sourceDurationMs: number,
): ClipEDL {
  const next: ClipEDL = structuredClone(clip);
  next.version = clip.version + 1;
  next.lastCommand = commandText;
  next.commandHistory = [...clip.commandHistory, commandText];

  if (patch.title) next.title = patch.title;
  if (patch.targetLanguage) next.language = patch.targetLanguage;
  if (patch.progressBar !== undefined) next.progressBar = patch.progressBar;
  if (patch.reframeMode) next.blueprint.camera.reframeMode = patch.reframeMode;

  if (typeof patch.sfxEnabled === "boolean") {
    next.blueprint.audio.enableSfx = patch.sfxEnabled;
  }
  if (typeof patch.wordSfxEnabled === "boolean") {
    next.blueprint.audio.enableWordSfx = patch.wordSfxEnabled;
    if (patch.wordSfxEnabled) next.blueprint.audio.enableSfx = true;
  }
  if (typeof patch.sfxGainDb === "number") {
    next.blueprint.audio.sfxGainDb = Math.max(-30, Math.min(-8, patch.sfxGainDb));
  }
  if (patch.voiceCleanup) {
    next.blueprint.audio.voiceCleanup = patch.voiceCleanup;
  }
  if (typeof patch.bottomGradient === "boolean") {
    next.blueprint.color.bottomGradient = patch.bottomGradient;
  }
  if (typeof patch.filmGrain === "boolean") {
    next.blueprint.color.filmGrain = patch.filmGrain;
  }
  if (patch.bgMode) {
    next.blueprint.camera.bgMode = patch.bgMode;
  }
  if (patch.visualsEnabled === false) {
    next.visualCues = [];
  }
  if (
    typeof patch.sfxEnabled === "boolean" ||
    typeof patch.wordSfxEnabled === "boolean" ||
    typeof patch.sfxGainDb === "number"
  ) {
    next.sfxEvents = next.blueprint.audio.enableSfx
      ? planSfxEvents(next.zoomEvents, next.blueprint, next.captionWords)
      : [];
  }

  if (patch.tightenSilence && next.segments[0]) {
    const tightened = tightenClipTiming({
      sourceStartMs: next.segments[0].sourceStartMs,
      sourceEndMs: next.segments[next.segments.length - 1]!.sourceEndMs,
      words: next.captionWords,
      maxGapMs: next.blueprint.pacing.maxSilenceGapMs,
    });
    next.segments = tightened.segments;
    next.captionWords = tightened.captionWords;
    next.durationMs = tightened.durationMs;
    next.silenceTightened = true;
    next.zoomEvents = clampZoomEvents(next.zoomEvents, next.durationMs, {
      maxScale: 1.3,
      minCooldownMs: next.blueprint.camera.minCooldownMs,
    });
    next.visualCues = (next.visualCues ?? [])
      .filter((vc) => vc.startMs < next.durationMs - 600)
      .map((vc) => ({
        ...vc,
        endMs: Math.min(next.durationMs - 200, vc.endMs),
      }))
      .filter((vc) => vc.endMs - vc.startMs >= 700);
    next.sfxEvents = next.blueprint.audio.enableSfx
      ? planSfxEvents(next.zoomEvents, next.blueprint, next.captionWords)
      : [];
  }

  if (patch.presetId) {
    const newPreset = getPreset(patch.presetId);
    next.blueprint = {
      ...newPreset,
      resolution: next.blueprint.resolution,
      targetDurationSec: next.blueprint.targetDurationSec,
    };
    next.sfxEvents = next.blueprint.audio.enableSfx
      ? planSfxEvents(next.zoomEvents, next.blueprint, next.captionWords)
      : [];
  }

  if (patch.captions) {
    const c = patch.captions;
    if (typeof c.enabled === "boolean") next.blueprint.captions.enabled = c.enabled;
    if (typeof c.fontSizePx === "number") {
      next.blueprint.captions.fontSizePx = Math.min(120, Math.max(32, c.fontSizePx));
    }
    if (typeof c.uppercase === "boolean") next.blueprint.captions.uppercase = c.uppercase;
    if (typeof c.wordsPerLine === "number") {
      next.blueprint.captions.wordsPerLine = Math.min(7, Math.max(1, c.wordsPerLine));
    }
    if (typeof c.positionYPercent === "number") {
      next.blueprint.captions.positionYPercent = clampSafePositionY(c.positionYPercent);
    }
    if (c.activeColor) next.blueprint.captions.colors.active = c.activeColor;
    if (c.baseColor) next.blueprint.captions.colors.base = c.baseColor;
    if (c.emphasisColor) next.blueprint.captions.colors.emphasis = c.emphasisColor;
    if (c.pillBg !== undefined) next.blueprint.captions.colors.pillBg = c.pillBg;
    if (c.animation) next.blueprint.captions.animation = c.animation;
  }

  if (patch.color) {
    const col = patch.color;
    if (col.preset) next.blueprint.color.preset = col.preset;
    if (typeof col.brightness === "number") next.blueprint.color.brightness = col.brightness;
    if (typeof col.contrast === "number") next.blueprint.color.contrast = col.contrast;
    if (typeof col.saturation === "number") next.blueprint.color.saturation = col.saturation;
    if (typeof col.warmth === "number") next.blueprint.color.warmth = col.warmth;
    if (typeof col.vignette === "number") next.blueprint.color.vignette = col.vignette;
  }

  if (patch.zoom) {
    if (patch.zoom.mode === "remove_all") {
      next.zoomEvents = [];
    } else if (patch.zoom.mode === "calmer") {
      next.zoomEvents = next.zoomEvents.map((z) => ({
        ...z,
        scale: Math.max(1.04, Number((1 + (z.scale - 1) * 0.55).toFixed(3))),
        easing: "ease-in-out",
      }));
    } else if (patch.zoom.mode === "punchier") {
      next.zoomEvents = next.zoomEvents.map((z) => ({
        ...z,
        scale: Math.min(1.28, Number((1 + (z.scale - 1) * 1.35).toFixed(3))),
        easing: "snap-punch",
      }));
    }
    if (typeof patch.zoom.punchInScale === "number") {
      const clamped = Math.min(1.35, Math.max(1.0, patch.zoom.punchInScale));
      next.blueprint.camera.punchInScale = clamped;
      next.zoomEvents = next.zoomEvents.map((z) => ({ ...z, scale: clamped }));
    }
  }

  const shiftStart = patch.shiftStartMs ?? 0;
  const shiftEnd = patch.shiftEndMs ?? 0;
  if (shiftStart !== 0 || shiftEnd !== 0) {
    const seg = next.segments[0];
    if (seg) {
      const desiredStart = seg.sourceStartMs + shiftStart;
      const desiredEnd = seg.sourceEndMs + shiftEnd;
      const totalMs = sourceDurationMs > 0 ? sourceDurationMs : Math.max(desiredEnd, seg.sourceEndMs);
      const snapped = snapRangeToWords(
        desiredStart,
        desiredEnd,
        allTranscriptWords,
        totalMs,
        next.blueprint.pacing.cutPaddingBeforeMs,
        next.blueprint.pacing.cutPaddingAfterMs,
      );
      seg.sourceStartMs = snapped.startMs;
      seg.sourceEndMs = snapped.endMs;
      next.durationMs = Math.max(1000, snapped.endMs - snapped.startMs);
      if (allTranscriptWords.length > 0) {
        const emphasisWords = next.captionWords
          .filter((w) => w.emphasis)
          .map((w) => w.text);
        next.captionWords = extractClipCaptionWords(
          allTranscriptWords,
          snapped.startMs,
          snapped.endMs,
          emphasisWords,
        );
      }
      next.zoomEvents = clampZoomEvents(next.zoomEvents, next.durationMs, {
        maxScale: 1.3,
        minCooldownMs: next.blueprint.camera.minCooldownMs,
      });
      next.visualCues = (next.visualCues ?? [])
        .filter((vc) => vc.startMs < next.durationMs - 600)
        .map((vc) => ({
          ...vc,
          endMs: Math.min(next.durationMs - 200, vc.endMs),
        }))
        .filter((vc) => vc.endMs - vc.startMs >= 700);
      next.sfxEvents = next.blueprint.audio.enableSfx
        ? planSfxEvents(next.zoomEvents, next.blueprint, next.captionWords)
        : [];
    }
  }

  if (next.status === "rendered") {
    next.status = "approved";
    next.renderedVideoPath = undefined;
    next.renderedVideoUrl = undefined;
  }

  return next;
}
