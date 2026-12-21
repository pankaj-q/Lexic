import type { CaptionWord, ClipSegment } from "@lexic/schema";

const FILLER_TOKENS = new Set([
  "um",
  "uh",
  "umm",
  "uhh",
  "er",
  "erm",
  "hmm",
  "hmmm",
]);

export interface TightenResult {
  segments: ClipSegment[];
  captionWords: CaptionWord[];
  durationMs: number;
  removedMs: number;
}

/**
 * Tightens long pauses (> maxGapMs) and isolated filler words ("um", "uh", etc.)
 * inside a clip by building contiguous source segments and shifting caption word timings.
 */
export function tightenClipTiming(opts: {
  sourceStartMs: number;
  sourceEndMs: number;
  words: CaptionWord[];
  maxGapMs?: number;
  padBeforeMs?: number;
  padAfterMs?: number;
}): TightenResult {
  const originalDur = Math.max(1000, opts.sourceEndMs - opts.sourceStartMs);
  const maxGapMs = Math.max(220, opts.maxGapMs ?? 480);
  const padBefore = Math.max(40, opts.padBeforeMs ?? 70);
  const padAfter = Math.max(60, opts.padAfterMs ?? 110);

  const cleaned = opts.words.filter((w) => {
    const norm = w.text.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
    return !FILLER_TOKENS.has(norm);
  });

  if (cleaned.length < 2) {
    return {
      segments: [
        {
          id: "seg_1",
          sourceStartMs: opts.sourceStartMs,
          sourceEndMs: opts.sourceEndMs,
          reason: "main",
        },
      ],
      captionWords: cleaned,
      durationMs: originalDur,
      removedMs: 0,
    };
  }

  // Group words into contiguous speech islands separated by gaps > maxGapMs
  const islands: Array<{ words: CaptionWord[]; startLocal: number; endLocal: number }> = [];
  let curWords: CaptionWord[] = [cleaned[0]!];
  let islandStart = Math.max(0, cleaned[0]!.startMs - padBefore);
  let islandEnd = Math.min(originalDur, cleaned[0]!.endMs + padAfter);

  for (let i = 1; i < cleaned.length; i++) {
    const w = cleaned[i]!;
    const gap = w.startMs - cleaned[i - 1]!.endMs;
    if (gap > maxGapMs) {
      islands.push({ words: curWords, startLocal: islandStart, endLocal: islandEnd });
      curWords = [w];
      islandStart = Math.max(0, w.startMs - padBefore);
      islandEnd = Math.min(originalDur, w.endMs + padAfter);
    } else {
      curWords.push(w);
      islandEnd = Math.min(originalDur, Math.max(islandEnd, w.endMs + padAfter));
    }
  }
  islands.push({ words: curWords, startLocal: islandStart, endLocal: islandEnd });

  // Merge tiny slivers back if two islands ended up overlapping after padding
  const merged: typeof islands = [];
  for (const isl of islands) {
    const prev = merged[merged.length - 1];
    if (prev && isl.startLocal <= prev.endLocal + 40) {
      prev.endLocal = Math.max(prev.endLocal, isl.endLocal);
      prev.words.push(...isl.words);
    } else {
      merged.push({ ...isl, words: [...isl.words] });
    }
  }

  const segments: ClipSegment[] = [];
  const shiftedWords: CaptionWord[] = [];
  let cursor = 0;

  for (let i = 0; i < merged.length; i++) {
    const isl = merged[i]!;
    const segDur = Math.max(120, Math.round(isl.endLocal - isl.startLocal));
    segments.push({
      id: `seg_${i + 1}`,
      sourceStartMs: Math.round(opts.sourceStartMs + isl.startLocal),
      sourceEndMs: Math.round(opts.sourceStartMs + isl.startLocal + segDur),
      reason: i === 0 ? "hook" : "tightened",
    });

    for (const w of isl.words) {
      const startMs = Math.max(cursor, Math.round(cursor + (w.startMs - isl.startLocal)));
      const endMs = Math.max(startMs + 60, Math.round(cursor + (w.endMs - isl.startLocal)));
      shiftedWords.push({ ...w, startMs, endMs });
    }

    cursor += segDur;
  }

  const newDuration = Math.max(1000, cursor);
  const removedMs = Math.max(0, Math.round(originalDur - newDuration));

  return {
    segments,
    captionWords: shiftedWords,
    durationMs: newDuration,
    removedMs,
  };
}
