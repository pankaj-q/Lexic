import {
  type CaptionWord,
  type ClipEDL,
  type EDLPatch,
  EDLPatchSchema,
  type LanguageMode,
  type PresetId,
  type StyleBlueprint,
  type TranscriptResult,
  type VisualCue,
  type ZoomEvent,
  getPreset,
} from "@lexic/schema";
import { z } from "zod";
import {
  clampZoomEvents,
  deduplicateRanges,
  extractClipCaptionWords,
  snapRangeToWords,
} from "./guardrails.js";
import type { LLMClient } from "./providers/llm.js";
import { planSfxEvents } from "./sfx.js";

export interface BrollImageInput {
  id: string;
  name: string;
  url: string;
}

const DirectorClipSuggestionSchema = z.object({
  title: z.string().min(1),
  hookReason: z.string().min(1),
  startMs: z.number().min(0),
  endMs: z.number().positive(),
  scores: z.object({
    hook: z.number().min(0).max(10),
    clarity: z.number().min(0).max(10),
    retention: z.number().min(0).max(10),
    intentMatch: z.number().min(0).max(10),
  }),
  emphasisWords: z.array(z.string()).default([]),
  visualCues: z
    .array(
      z.object({
        type: z
          .enum(["stat-card", "quote-card", "concept-card", "image-cutaway"])
          .default("stat-card"),
        offsetStartMs: z.number().min(0),
        offsetEndMs: z.number().positive(),
        headline: z.string().min(1).max(48),
        sublabel: z.string().max(100).optional(),
        layout: z.enum(["fullscreen", "top-card"]).optional(),
        imageId: z.string().optional(),
        stockQuery: z.string().max(80).optional(),
      }),
    )
    .default([]),
  zoomCuesMs: z
    .array(
      z.object({
        offsetStartMs: z.number().min(0),
        offsetEndMs: z.number().positive(),
        scale: z.number().min(1.0).max(1.35).optional(),
        easing: z.enum(["snap-punch", "punch-in-out", "spring", "ease-in-out", "ease-out"]).optional(),
        reason: z.string().optional(),
      }),
    )
    .default([]),
});

const DirectorResponseSchema = z.object({
  clips: z.array(DirectorClipSuggestionSchema).min(1),
});

function formatTranscriptForPrompt(transcript: TranscriptResult): string {
  if (transcript.words.length === 0) return "";
  const lines: string[] = [];
  let bucket: string[] = [];
  let bucketStart = transcript.words[0]?.startMs ?? 0;

  for (const w of transcript.words) {
    bucket.push(w.text);
    if (w.endMs - bucketStart >= 5000 || /[.!?।]$/.test(w.text)) {
      lines.push(`[${(bucketStart / 1000).toFixed(1)}s - ${(w.endMs / 1000).toFixed(1)}s] ${bucket.join(" ")}`);
      bucket = [];
      bucketStart = w.endMs;
    }
  }
  if (bucket.length > 0) {
    const last = transcript.words[transcript.words.length - 1];
    lines.push(`[${(bucketStart / 1000).toFixed(1)}s - ${((last?.endMs ?? bucketStart) / 1000).toFixed(1)}s] ${bucket.join(" ")}`);
  }
  return lines.join("\n").slice(0, 32000);
}

const STAT_CUTAWAY_RE =
  /([\$₹€£]\s*\d[\d,.]*[kmbKMB]?|\d[\d,.]*\s*(?:%|x|X|billion|million|trillion|crore|lakh|lakhs|sec|seconds|min|minutes|hours|days|years|गुना|करोड़|लाख|प्रतिशत))/i;

/**
 * Automatically builds sleek fullscreen stat/concept cutaway cards when the speaker
 * mentions numbers, money, or key punchlines (works with zero external API keys).
 */
export function buildAutoVisualCues(
  captionWords: CaptionWord[],
  durationMs: number,
  blueprint: StyleBlueprint,
): VisualCue[] {
  const cues: VisualCue[] = [];
  const accent = blueprint.captions.colors.active;
  let lastEndMs = 2000;
  const maxCues = durationMs >= 45_000 ? 4 : durationMs >= 22_000 ? 3 : 2;

  for (let i = 0; i < captionWords.length; i++) {
    if (cues.length >= maxCues) break;
    const w = captionWords[i]!;
    const windowText = captionWords
      .slice(i, Math.min(captionWords.length, i + 2))
      .map((x) => x.text)
      .join(" ");
    const match = windowText.match(STAT_CUTAWAY_RE);
    if (!match?.[1]) continue;

    const startMs = Math.max(2200, Math.round(w.startMs - 80));
    const endMs = Math.min(durationMs - 1400, startMs + 2100);
    if (startMs < lastEndMs + 3800 || endMs - startMs < 1100) continue;

    const contextWords = captionWords
      .slice(Math.max(0, i - 1), Math.min(captionWords.length, i + 5))
      .map((x) => x.text)
      .join(" ")
      .slice(0, 64);

    cues.push({
      id: `vc_${cues.length + 1}`,
      type: "stat-card",
      startMs,
      endMs,
      headline: match[1].trim().slice(0, 22),
      sublabel: contextWords,
      accentColor: accent,
      layout: "fullscreen",
    });
    lastEndMs = endMs;
  }

  return cues;
}

const IMAGE_STOP_WORDS = new Set([
  "the",
  "and",
  "for",
  "with",
  "img",
  "image",
  "photo",
  "pic",
  "picture",
  "screenshot",
  "screen",
  "shot",
  "snap",
  "file",
  "copy",
  "final",
  "edited",
  "new",
]);

function imageLabelTokens(name: string): string[] {
  return name
    .toLowerCase()
    .replace(/\.[^.]+$/, "")
    .split(/[^a-z0-9\p{L}\p{N}]+/u)
    .map((t) => t.trim())
    .filter((t) => t.length >= 3 && !IMAGE_STOP_WORDS.has(t));
}

function overlapsExistingCue(
  cues: VisualCue[],
  startMs: number,
  endMs: number,
  bufferMs = 900,
): boolean {
  return cues.some(
    (c) => startMs < c.endMs + bufferMs && endMs > c.startMs - bufferMs,
  );
}

/**
 * Ensures every user-uploaded B-roll photo is tastefully integrated into the clip
 * (keyword-matched to speech first, then evenly placed on strong emphasis beats).
 */
export function attachUserImagesToVisualCues(
  existingCues: VisualCue[],
  brollImages: BrollImageInput[] | undefined,
  captionWords: CaptionWord[],
  durationMs: number,
  blueprint: StyleBlueprint,
): VisualCue[] {
  if (!brollImages || brollImages.length === 0 || durationMs < 4500) {
    return existingCues;
  }

  const cues = [...existingCues];
  const usedIds = new Set(cues.map((c) => c.imageId).filter(Boolean));
  const pending = brollImages.filter((img) => !usedIds.has(img.id));
  if (pending.length === 0) return cues;

  const accent = blueprint.captions.colors.active;
  const minStart = 2000;
  const maxEnd = Math.max(minStart + 1600, durationMs - 1400);
  const usableSpan = Math.max(1800, maxEnd - minStart);
  const idealDur = Math.min(2700, Math.max(1800, Math.round(usableSpan / (pending.length + 1))));

  pending.forEach((img, idx) => {
    const cleanLabel = img.name.trim().slice(0, 40) || "Key Visual";
    const tokens = imageLabelTokens(img.name);
    let chosenStart: number | null = null;
    let sublabel = "";

    // 1. Try matching filename keywords directly to spoken words
    if (tokens.length > 0 && captionWords.length > 0) {
      for (let wi = 0; wi < captionWords.length; wi++) {
        const w = captionWords[wi]!;
        if (w.startMs < minStart || w.startMs + 1600 > maxEnd) continue;
        const norm = w.text.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
        if (norm.length < 3) continue;
        if (tokens.some((tok) => norm.includes(tok) || tok.includes(norm))) {
          const s = Math.max(minStart, Math.round(w.startMs - 120));
          const e = Math.min(maxEnd, s + idealDur);
          if (!overlapsExistingCue(cues, s, e, 1000)) {
            chosenStart = s;
            sublabel = captionWords
              .slice(Math.max(0, wi - 1), Math.min(captionWords.length, wi + 4))
              .map((x) => x.text)
              .join(" ")
              .slice(0, 68);
            break;
          }
        }
      }
    }

    // 2. Fallback: evenly space across open beats of the clip (preferring emphasis words)
    if (chosenStart === null) {
      const targetMs = Math.round(
        minStart + ((idx + 1) / (pending.length + 1)) * Math.max(0, usableSpan - idealDur),
      );
      const emphasisNear = captionWords.find(
        (w) =>
          w.emphasis &&
          w.startMs >= minStart &&
          w.startMs + idealDur <= maxEnd &&
          Math.abs(w.startMs - targetMs) <= 2800 &&
          !overlapsExistingCue(cues, w.startMs - 80, w.startMs + idealDur, 900),
      );
      if (emphasisNear) {
        chosenStart = Math.round(Math.max(minStart, emphasisNear.startMs - 80));
      } else {
        const candidates = [0, 2600, -2600, 5000, -5000, 7500, -7500];
        for (const offset of candidates) {
          const s = Math.round(Math.min(maxEnd - idealDur, Math.max(minStart, targetMs + offset)));
          if (!overlapsExistingCue(cues, s, s + idealDur, 900)) {
            chosenStart = s;
            break;
          }
        }
      }
      if (chosenStart === null) {
        // Still show user photo by replacing nearest non-image cue if clip is packed
        const replaceableIdx = cues.findIndex((c) => c.type !== "image-cutaway");
        if (replaceableIdx >= 0) {
          const old = cues[replaceableIdx]!;
          cues[replaceableIdx] = {
            ...old,
            type: "image-cutaway",
            headline: cleanLabel,
            sublabel: old.sublabel || "",
            layout: "fullscreen",
            imageId: img.id,
            imageUrl: img.url,
          };
          return;
        }
        chosenStart = Math.round(Math.min(maxEnd - 1500, Math.max(minStart, targetMs)));
      }
    }

    const endMs = Math.min(maxEnd, chosenStart + idealDur);
    if (endMs - chosenStart >= 1100) {
      cues.push({
        id: `vc_img_${img.id.slice(-6)}`,
        type: "image-cutaway",
        startMs: chosenStart,
        endMs,
        headline: cleanLabel,
        sublabel,
        accentColor: accent,
        layout: "fullscreen",
        imageId: img.id,
        imageUrl: img.url,
      });
    }
  });

  return cues.sort((a, b) => a.startMs - b.startMs);
}

function buildAutoZooms(durationMs: number, blueprint: StyleBlueprint): ZoomEvent[] {
  const events: ZoomEvent[] = [];
  const stepMs = Math.max(5800, Math.round(60000 / Math.max(1, blueprint.camera.zoomsPerMin)));
  const isCalm = blueprint.id === "clean-studio";
  let idx = 1;
  for (let t = 1200; t + 2400 < durationMs; t += stepMs) {
    events.push({
      id: `z_${idx}`,
      startMs: t,
      endMs: Math.min(durationMs - 400, t + (idx % 2 === 1 ? 2600 : 2200)),
      scale: idx % 2 === 1 ? blueprint.camera.punchInScale : blueprint.camera.slowZoomScale,
      easing: isCalm ? "ease-out" : idx % 2 === 1 ? "snap-punch" : "punch-in-out",
      reason: idx === 1 ? "hook_emphasis" : "retention_push",
    });
    idx += 1;
  }
  return events;
}

function buildHeuristicClips(opts: {
  jobId: string;
  sourceVideoPath: string;
  sourceDurationMs: number;
  transcript: TranscriptResult;
  presetId: PresetId;
  blueprint?: StyleBlueprint;
  language: LanguageMode;
  clipCountTarget: number;
  brollImages?: BrollImageInput[];
}): ClipEDL[] {
  const totalMs = Math.max(5000, opts.sourceDurationMs);
  const targetLenMs = totalMs < 45000 ? totalMs : Math.min(45000, Math.max(30000, totalMs / opts.clipCountTarget));
  const count = totalMs < 50000 ? 1 : Math.min(opts.clipCountTarget, Math.floor(totalMs / 25000) || 1);

  const clips: ClipEDL[] = [];
  for (let i = 0; i < count; i++) {
    const rawStart = Math.round((totalMs - targetLenMs) * (count === 1 ? 0 : i / Math.max(1, count - 1)));
    const snapped = snapRangeToWords(rawStart, rawStart + targetLenMs, opts.transcript.words, totalMs);
    const dur = Math.max(1000, snapped.endMs - snapped.startMs);
    const blueprint = opts.blueprint ? structuredClone(opts.blueprint) : getPreset(opts.presetId);
    const captionWords = extractClipCaptionWords(opts.transcript.words, snapped.startMs, snapped.endMs);
    const firstFew = captionWords.slice(0, 6).map((w) => w.text).join(" ");

    const zoomEvents = clampZoomEvents(buildAutoZooms(dur, blueprint), dur, {
      minCooldownMs: blueprint.camera.minCooldownMs,
    });
    const visualCues = attachUserImagesToVisualCues(
      buildAutoVisualCues(captionWords, dur, blueprint),
      opts.brollImages,
      captionWords,
      dur,
      blueprint,
    );

    clips.push({
      clipId: `clip_${String(i + 1).padStart(2, "0")}`,
      jobId: opts.jobId,
      status: "needs_review",
      title: firstFew ? `${firstFew.replace(/[.,!?।]+$/, "")}…` : `Highlight Clip ${i + 1}`,
      hookReason:
        opts.transcript.provider === "mock"
          ? "Generated in offline demo mode (connect a free Gemini/Groq/Ollama key for AI hook ranking)."
          : "Selected from strongest contiguous talking-head segment (set an AI key for semantic hook scoring).",
      language: opts.language,
      scores: { hook: 8.1, clarity: 8.3, retention: 8.0, intentMatch: 8.2 },
      blueprint,
      durationMs: dur,
      sourceVideoPath: opts.sourceVideoPath,
      segments: [{ id: "seg_1", sourceStartMs: snapped.startMs, sourceEndMs: snapped.endMs, reason: "hook" }],
      reframeTrack: [{ timelineMs: 0, cx: 0.5, cy: 0.36 }],
      zoomEvents,
      sfxEvents: planSfxEvents(zoomEvents, blueprint, captionWords),
      visualCues,
      captionWords,
      silenceTightened: false,
      progressBar: true,
      commandHistory: [],
      version: 1,
    });
  }
  return clips;
}

export async function selectClipsAndDirect(opts: {
  jobId: string;
  sourceVideoPath: string;
  sourceDurationMs: number;
  transcript: TranscriptResult;
  prompt: string;
  presetId: PresetId;
  blueprint?: StyleBlueprint;
  language: LanguageMode;
  clipCountTarget: number;
  brollImages?: BrollImageInput[];
  llm: LLMClient | null;
}): Promise<ClipEDL[]> {
  if (!opts.llm || opts.transcript.words.length < 5) {
    return buildHeuristicClips(opts);
  }

  const blueprint = opts.blueprint ? structuredClone(opts.blueprint) : getPreset(opts.presetId);
  const formattedTranscript = formatTranscriptForPrompt(opts.transcript);
  const brollImages = opts.brollImages ?? [];
  const imageById = new Map(brollImages.map((img) => [img.id, img]));
  const imageGuide =
    brollImages.length > 0
      ? `\nUser-uploaded B-roll photos available (embed as "type": "image-cutaway" with matching "imageId" when the speaker talks about related topics — hide speaker for 2–3s to show the framed photo):\n${brollImages
          .map((img) => `- id="${img.id}" label="${img.name}"`)
          .join("\n")}`
      : "";

  const system = `You are Lexic's AI Short-Video Director specialized ONLY in talking-head, podcast, interview, and tutorial videos.
Your job: find the sharpest, most engaging standalone clips (${blueprint.targetDurationSec.min}–${blueprint.targetDurationSec.max}s, or shorter if source video < 30s) matching the user's command.
Return STRICT JSON with schema:
{
  "clips": [
    {
      "title": "short punchy title (<= 8 words)",
      "hookReason": "1 crisp sentence explaining why this hook works",
      "startMs": number,
      "endMs": number,
      "scores": { "hook": 0-10, "clarity": 0-10, "retention": 0-10, "intentMatch": 0-10 },
      "emphasisWords": ["up to 8 high-impact words from this clip"],
      "visualCues": [
        { "type": "stat-card"|"quote-card"|"concept-card"|"image-cutaway", "offsetStartMs": number, "offsetEndMs": number, "headline": "e.g. $100B or Photo Label", "sublabel": "short 3-6 word context", "layout": "fullscreen"|"top-card", "imageId": "only for image-cutaway using exact provided id", "stockQuery": "optional 2-4 word English visual search query for stock B-roll" }
      ],
      "zoomCuesMs": [
        { "offsetStartMs": number, "offsetEndMs": number, "scale": 1.12-1.26, "easing": "snap-punch"|"punch-in-out"|"spring"|"ease-in-out"|"ease-out", "reason": "hook|stat|punchline" }
      ]
    }
  ]
}
Rules:
- Respect video duration: 0 <= startMs < endMs <= ${opts.sourceDurationMs}.
- Clips must not heavily overlap.
- Use 3 to 6 crisp zoom cues per clip anchored to key hooks/stats/punchlines. Prefer "snap-punch" (instant 1-2 frame jump-zoom) and "punch-in-out" over slow gradual ramps for talking-head energy.
- Only use "image-cutaway" with exact imageId values from the provided list; never invent URLs.
- Handle English, Hindi, and Hinglish naturally.`;

  const user = `User intent command: "${opts.prompt || "Pick the strongest standalone podcast hooks with crisp pacing."}"
Preset style: ${blueprint.name} (${blueprint.tagline})
Target clip count: ${opts.clipCountTarget}
Total video duration: ${opts.sourceDurationMs} ms (${(opts.sourceDurationMs / 1000).toFixed(1)}s)${imageGuide}
Transcript with timestamps:
${formattedTranscript}`;

  try {
    const raw = await opts.llm.completeJson({ system, user, temperature: 0.25 });
    const parsed = DirectorResponseSchema.parse(raw);

    const deduped = deduplicateRanges(parsed.clips.slice(0, opts.clipCountTarget));
    const clips: ClipEDL[] = deduped.map((c, idx) => {
      const snapped = snapRangeToWords(
        c.startMs,
        c.endMs,
        opts.transcript.words,
        opts.sourceDurationMs,
        blueprint.pacing.cutPaddingBeforeMs,
        blueprint.pacing.cutPaddingAfterMs,
      );
      const dur = Math.max(1000, snapped.endMs - snapped.startMs);
      const bp = opts.blueprint ? structuredClone(opts.blueprint) : getPreset(opts.presetId);
      const rawZooms: ZoomEvent[] =
        c.zoomCuesMs.length > 0
          ? c.zoomCuesMs.map((z, zi) => ({
              id: `z_${zi + 1}`,
              startMs: z.offsetStartMs,
              endMs: z.offsetEndMs,
              scale: z.scale ?? bp.camera.punchInScale,
              easing: z.easing ?? "snap-punch",
              reason: z.reason ?? "emphasis",
            }))
          : buildAutoZooms(dur, bp);

      const zoomEvents = clampZoomEvents(rawZooms, dur, {
        minCooldownMs: bp.camera.minCooldownMs,
        maxEventsPerMin: Math.max(4, bp.camera.zoomsPerMin + 1),
      });

      const captionWords = extractClipCaptionWords(
        opts.transcript.words,
        snapped.startMs,
        snapped.endMs,
        c.emphasisWords,
      );
      const baseVisualCues: VisualCue[] =
        c.visualCues.length > 0
          ? c.visualCues
              .filter((vc) => vc.offsetEndMs > vc.offsetStartMs + 700 && vc.offsetEndMs <= dur)
              .slice(0, 6)
              .flatMap((vc, vi): VisualCue[] => {
                if (vc.type === "image-cutaway") {
                  const matched = vc.imageId ? imageById.get(vc.imageId) : undefined;
                  if (!matched) return [];
                  return [
                    {
                      id: `vc_${vi + 1}`,
                      type: "image-cutaway",
                      startMs: Math.round(vc.offsetStartMs),
                      endMs: Math.round(Math.min(dur - 400, vc.offsetEndMs)),
                      headline: vc.headline.slice(0, 48),
                      sublabel: (vc.sublabel ?? "").slice(0, 100),
                      accentColor: bp.captions.colors.active,
                      layout: "fullscreen",
                      imageId: matched.id,
                      imageUrl: matched.url,
                    },
                  ];
                }
                return [
                  {
                    id: `vc_${vi + 1}`,
                    type: vc.type,
                    startMs: Math.round(vc.offsetStartMs),
                    endMs: Math.round(Math.min(dur - 400, vc.offsetEndMs)),
                    headline: vc.headline.slice(0, 48),
                    sublabel: (vc.sublabel ?? "").slice(0, 100),
                    accentColor: bp.captions.colors.active,
                    layout: vc.layout ?? "fullscreen",
                    stockQuery: vc.stockQuery?.trim().slice(0, 80) || undefined,
                  },
                ];
              })
          : buildAutoVisualCues(captionWords, dur, bp);

      const visualCues = attachUserImagesToVisualCues(
        baseVisualCues,
        brollImages,
        captionWords,
        dur,
        bp,
      );

      return {
        clipId: `clip_${String(idx + 1).padStart(2, "0")}`,
        jobId: opts.jobId,
        status: "needs_review",
        title: c.title,
        hookReason: c.hookReason,
        language: opts.language,
        scores: c.scores,
        blueprint: bp,
        durationMs: dur,
        sourceVideoPath: opts.sourceVideoPath,
        segments: [{ id: "seg_1", sourceStartMs: snapped.startMs, sourceEndMs: snapped.endMs, reason: "hook" }],
        reframeTrack: [{ timelineMs: 0, cx: 0.5, cy: 0.36 }],
        zoomEvents,
        sfxEvents: planSfxEvents(zoomEvents, bp, captionWords),
        visualCues,
        captionWords,
        silenceTightened: false,
        progressBar: true,
        commandHistory: opts.prompt ? [opts.prompt] : [],
        version: 1,
      };
    });

    if (clips.length > 0) return clips;
  } catch (err) {
    console.warn("AI Director fallback to heuristic clips:", err instanceof Error ? err.message : err);
  }

  return buildHeuristicClips(opts);
}

function heuristicCommandPatch(command: string): EDLPatch {
  const lower = command.toLowerCase();
  const patch: EDLPatch = { summary: `Applied command: "${command}"` };

  if (lower.includes("yellow")) patch.captions = { ...patch.captions, activeColor: "#FFD60A" };
  else if (lower.includes("green") || lower.includes("mint")) patch.captions = { ...patch.captions, activeColor: "#34D399" };
  else if (lower.includes("blue") || lower.includes("cyan")) patch.captions = { ...patch.captions, activeColor: "#38BDF8" };
  else if (lower.includes("purple") || lower.includes("violet")) patch.captions = { ...patch.captions, activeColor: "#7C6BF6" };
  else if (lower.includes("white")) patch.captions = { ...patch.captions, activeColor: "#FFFFFF" };
  else if (lower.includes("red") || lower.includes("coral")) patch.captions = { ...patch.captions, activeColor: "#FB7185" };

  if (lower.includes("bigger") || lower.includes("larger") || lower.includes("bada")) {
    patch.captions = { ...patch.captions, fontSizePx: 80 };
  } else if (lower.includes("smaller") || lower.includes("chhota")) {
    patch.captions = { ...patch.captions, fontSizePx: 48 };
  }

  if (lower.includes("hide caption") || lower.includes("no caption") || lower.includes("remove caption")) {
    patch.captions = { ...patch.captions, enabled: false };
  } else if (lower.includes("show caption")) {
    patch.captions = { ...patch.captions, enabled: true };
  }

  if (lower.includes("remove zoom") || lower.includes("no zoom") || lower.includes("zoom hatao")) {
    patch.zoom = { mode: "remove_all" };
  } else if (lower.includes("less zoom") || lower.includes("calm") || lower.includes("subtle zoom")) {
    patch.zoom = { mode: "calmer" };
  } else if (lower.includes("more zoom") || lower.includes("punchy")) {
    patch.zoom = { mode: "punchier" };
  }

  if (lower.includes("warm")) {
    patch.color = { preset: "warm-podcast", warmth: 0.14, vignette: 0.24 };
  } else if (lower.includes("cool") || lower.includes("crisp")) {
    patch.color = { preset: "cool-studio", warmth: -0.06, contrast: 1.1 };
  } else if (lower.includes("black and white") || lower.includes("b&w") || lower.includes("monochrome")) {
    patch.color = { preset: "bw-punch", saturation: 0, contrast: 1.2 };
  }

  if (lower.includes("bold viral")) patch.presetId = "bold-viral";
  else if (lower.includes("clean studio")) patch.presetId = "clean-studio";
  else if (lower.includes("warm podcast")) patch.presetId = "warm-podcast";

  if (lower.includes("hinglish")) patch.targetLanguage = "hinglish";
  else if (lower.includes("hindi") || lower.includes("devanagari")) patch.targetLanguage = "hi";
  else if (lower.includes("english")) patch.targetLanguage = "en";

  const secMatch = lower.match(/(\d+(?:\.\d+)?)\s*(?:s|sec|second)/);
  const deltaMs = secMatch ? Math.round(Number(secMatch[1]) * 1000) : 2000;
  if (lower.includes("earlier") || lower.includes("pehle")) {
    patch.shiftStartMs = -Math.min(10000, deltaMs);
  } else if (lower.includes("trim start") || lower.includes("start later")) {
    patch.shiftStartMs = Math.min(10000, deltaMs);
  }
  if (lower.includes("shorter") || lower.includes("trim end") || lower.includes("end earlier")) {
    patch.shiftEndMs = -Math.min(10000, deltaMs);
  } else if (lower.includes("longer") || lower.includes("extend") || lower.includes("end later")) {
    patch.shiftEndMs = Math.min(10000, deltaMs);
  }

  if (lower.includes("hide progress") || lower.includes("no progress")) patch.progressBar = false;
  if (lower.includes("show progress")) patch.progressBar = true;

  if (lower.includes("split screen") || lower.includes("two speaker") || lower.includes("podcast split")) {
    patch.reframeMode = "podcast-split";
  } else if (lower.includes("center crop") || lower.includes("static crop")) {
    patch.reframeMode = "center";
  } else if (lower.includes("track face") || lower.includes("active speaker") || lower.includes("follow face")) {
    patch.reframeMode = "active-speaker";
  }

  if (
    lower.includes("no word sound") ||
    lower.includes("mute word sound") ||
    lower.includes("remove click sound") ||
    lower.includes("no click")
  ) {
    patch.wordSfxEnabled = false;
  } else if (
    lower.includes("click sound") ||
    lower.includes("word sound") ||
    lower.includes("tick sound") ||
    lower.includes("important word sound")
  ) {
    patch.wordSfxEnabled = true;
    patch.sfxEnabled = true;
  } else if (lower.includes("mute sfx") || lower.includes("no sfx") || lower.includes("remove sound effect")) {
    patch.sfxEnabled = false;
  } else if (lower.includes("add sfx") || lower.includes("enable sfx") || lower.includes("sound effect")) {
    patch.sfxEnabled = true;
  }

  if (lower.includes("quieter sfx") || lower.includes("softer sound") || lower.includes("minimal sound") || lower.includes("low sound")) {
    patch.sfxGainDb = -20;
  } else if (lower.includes("louder sfx") || lower.includes("more sound")) {
    patch.sfxGainDb = -11;
  }

  if (lower.includes("remove silence") || lower.includes("tighten") || lower.includes("cut pause") || lower.includes("jump cut")) {
    patch.tightenSilence = true;
  }

  if (
    lower.includes("strong noise") ||
    lower.includes("heavy noise") ||
    lower.includes("remove background noise") ||
    lower.includes("remove noise") ||
    lower.includes("clean voice")
  ) {
    patch.voiceCleanup = "strong";
  } else if (lower.includes("studio voice") || lower.includes("light cleanup") || lower.includes("voice improve")) {
    patch.voiceCleanup = "light";
  } else if (lower.includes("raw audio") || lower.includes("no noise removal") || lower.includes("original voice")) {
    patch.voiceCleanup = "off";
  }

  if (lower.includes("no gradient") || lower.includes("remove gradient")) {
    patch.bottomGradient = false;
  } else if (lower.includes("bottom gradient") || lower.includes("add gradient")) {
    patch.bottomGradient = true;
  }

  if (lower.includes("no grain") || lower.includes("remove grain")) {
    patch.filmGrain = false;
  } else if (lower.includes("film grain") || lower.includes("add grain")) {
    patch.filmGrain = true;
  }

  if (lower.includes("no cutaway") || lower.includes("no card") || lower.includes("keep speaker visible") || lower.includes("remove visual")) {
    patch.visualsEnabled = false;
  } else if (lower.includes("add card") || lower.includes("stat card") || lower.includes("add cutaway")) {
    patch.visualsEnabled = true;
  }

  if (lower.includes("blur background") || lower.includes("bokeh")) {
    patch.bgMode = "blur";
  } else if (lower.includes("remove background") || lower.includes("dark background") || lower.includes("studio background")) {
    patch.bgMode = "studio-dark";
  } else if (lower.includes("original background") || lower.includes("normal background")) {
    patch.bgMode = "original";
  }

  return EDLPatchSchema.parse(patch);
}

export async function interpretCommand(
  clip: ClipEDL,
  command: string,
  llm: LLMClient | null,
): Promise<EDLPatch> {
  if (!llm) {
    return heuristicCommandPatch(command);
  }

  const system = `You are Lexic's Command-to-EDLPatch compiler.
Translate the user's editing instruction (English, Hindi, or Hinglish) into a STRICT JSON patch.
Only include fields the user asked to change. Schema:
{
  "summary": "1 short sentence explaining what changed",
  "title": "optional new title",
  "shiftStartMs": -15000..15000 (negative = start earlier),
  "shiftEndMs": -15000..15000 (negative = end earlier/shorter),
  "targetLanguage": "auto"|"en"|"hi"|"hinglish",
  "presetId": "bold-viral"|"clean-studio"|"warm-podcast",
  "captions": {
    "enabled": boolean,
    "fontSizePx": 32..120,
    "uppercase": boolean,
    "wordsPerLine": 1..7,
    "positionYPercent": 20..78,
    "activeColor": "#RRGGBB",
    "baseColor": "#RRGGBB",
    "emphasisColor": "#RRGGBB",
    "pillBg": "rgba(...)" | null,
    "animation": "spring-pop"|"fade-rise"|"highlight-slide"
  },
  "zoom": {
    "mode": "remove_all"|"calmer"|"punchier"|"keep",
    "punchInScale": 1.0..1.35
  },
  "reframeMode": "center"|"active-speaker"|"podcast-split",
  "tightenSilence": boolean,
  "sfxEnabled": boolean,
  "wordSfxEnabled": boolean (subtle click/tick/blip/pop sounds on important emphasized words),
  "sfxGainDb": -30..-8 (subtle default -14, softer/minimal -20),
  "voiceCleanup": "off"|"light"|"strong" (podcast background noise removal & vocal EQ),
  "bottomGradient": boolean (dark gradient scrim under captions for readability),
  "filmGrain": boolean,
  "visualsEnabled": boolean (show/hide animated stat & concept cutaway cards),
  "bgMode": "original"|"blur"|"studio-dark" (background blur/studio cutout mode),
  "color": {
    "preset": "natural"|"crisp-contrast"|"warm-podcast"|"cool-studio"|"bw-punch",
    "brightness": 0.6..1.5,
    "contrast": 0.6..1.6,
    "saturation": 0..2,
    "warmth": -0.4..0.4,
    "vignette": 0..0.7
  },
  "progressBar": boolean
}`;

  const user = `Current clip settings:
- preset: ${clip.blueprint.id}
- durationMs: ${clip.durationMs}
- language: ${clip.language}
- captions: enabled=${clip.blueprint.captions.enabled}, fontSizePx=${clip.blueprint.captions.fontSizePx}, activeColor=${clip.blueprint.captions.colors.active}, uppercase=${clip.blueprint.captions.uppercase}, wordsPerLine=${clip.blueprint.captions.wordsPerLine}, positionYPercent=${clip.blueprint.captions.positionYPercent}
- zoom count: ${clip.zoomEvents.length}, punchInScale=${clip.blueprint.camera.punchInScale}
- color: preset=${clip.blueprint.color.preset}, brightness=${clip.blueprint.color.brightness}, contrast=${clip.blueprint.color.contrast}, saturation=${clip.blueprint.color.saturation}, warmth=${clip.blueprint.color.warmth}
- progressBar: ${clip.progressBar}

User command: "${command}"`;

  try {
    const raw = await llm.completeJson({ system, user, temperature: 0.1 });
    return EDLPatchSchema.parse(raw);
  } catch {
    return heuristicCommandPatch(command);
  }
}

export async function proofreadCaptionWords(
  words: CaptionWord[],
  targetLanguage: LanguageMode,
  llm: LLMClient | null,
): Promise<CaptionWord[]> {
  if (!llm || words.length === 0) {
    return words;
  }

  const langRule =
    targetLanguage === "hinglish"
      ? "Convert/clean every token into natural Romanized Hinglish (Latin letters). Fix any Urdu/Arabic script or garbled Hindi ASR errors. Keep English words in clean English."
      : targetLanguage === "hi"
        ? "Clean every token into natural Hindi in pure Devanagari script (fix any Urdu/Arabic script hallucinations or misheard syllables). Keep numbers and brand names crisp and readable."
        : "Fix misheard speech-to-text words, proper nouns, punctuation, and numeric formatting (e.g., 'billion', '90%') while keeping the spoken meaning identical.";

  const system = `You are a senior short-video caption proofreader.
${langRule}
Return STRICT JSON: { "words": ["..."] } with EXACTLY ${words.length} entries in the exact same order (1-to-1 token alignment so timing stays synced).`;

  try {
    const raw = await llm.completeJson({
      system,
      user: JSON.stringify({ words: words.map((w) => w.text) }),
      temperature: 0.05,
    });
    const parsed = z.object({ words: z.array(z.string()) }).parse(raw);
    if (parsed.words.length !== words.length) return words;
    return words.map((w, i) => ({
      ...w,
      text: parsed.words[i]?.trim() || w.text,
    }));
  } catch {
    return words;
  }
}

export async function transliterateCaptionWords(
  words: CaptionWord[],
  targetLanguage: LanguageMode,
  llm: LLMClient | null,
): Promise<CaptionWord[]> {
  if (targetLanguage !== "hinglish" && targetLanguage !== "hi") {
    return words;
  }
  return proofreadCaptionWords(words, targetLanguage, llm);
}
