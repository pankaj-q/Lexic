import {
  type CaptionWord,
  type ClipEDL,
  type ConceptGraphicId,
  ConceptGraphicIdSchema,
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
        graphic: ConceptGraphicIdSchema.optional(),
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

const CONCEPT_KEYWORD_RULES: Array<{
  re: RegExp;
  graphic: ConceptGraphicId;
  label: string;
  stockQuery: string;
}> = [
  { re: /\b(cloud|aws|azure|gcp|serverless|storage|saas|hosting|क्लाउड)\b/i, graphic: "cloud", label: "Cloud", stockQuery: "cloud computing technology" },
  { re: /\b(gpt|jpt|chatgpt|chat\s*gpt|openai|claude|gemini|llm|copilot|ai|artificial\s*intelligence|neural|agent|एआई)\b/i, graphic: "ai-brain", label: "AI", stockQuery: "artificial intelligence futuristic" },
  { re: /\b(google|search|seo|ranking|algorithm|bing|browser|गूगल|सर्च)\b/i, graphic: "search", label: "Search", stockQuery: "google search laptop" },
  { re: /\b(code|coding|program|developer|python|javascript|typescript|react|nextjs|api|github|software|app|website|कोड|कोडिंग)\b/i, graphic: "code", label: "Code", stockQuery: "coding developer screen" },
  { re: /\b(growth|revenue|profit|sales|scale|million|billion|crore|lakh|money|paisa|income|business|investment|roi|ग्रोथ|मुनाफा|कमाई)\b/i, graphic: "chart-up", label: "Growth", stockQuery: "business growth chart" },
  { re: /\b(rocket|launch|viral|startup|explode|boom|skyrocket|लॉन्च|वायरल|स्टार्टअप)\b/i, graphic: "rocket", label: "Launch", stockQuery: "rocket launch startup" },
  { re: /\b(security|secure|privacy|hack|hacker|password|encrypt|safe|auth|firewall|सुरक्षा|हैक)\b/i, graphic: "shield", label: "Security", stockQuery: "cyber security shield" },
  { re: /\b(youtube|reels|instagram|shorts|tiktok|video|podcast|camera|edit|editing|creator|वीडियो|पॉडकास्ट)\b/i, graphic: "video", label: "Video", stockQuery: "video editing studio" },
  { re: /\b(fast|speed|instant|10x|boost|performance|quick|lightning|तेज|स्पीड)\b/i, graphic: "bolt", label: "Speed", stockQuery: "fast neon speed" },
  { re: /\b(global|world|internet|web|network|online|planet|दुनिया|इंटरनेट)\b/i, graphic: "globe", label: "Global", stockQuery: "global network earth" },
  { re: /\b(mistake|wrong|never|stop|fail|warning|danger|trap|avoid|galti|galat|ruko|गलती|खतरा)\b/i, graphic: "warning", label: "Watch Out", stockQuery: "warning alert minimal" },
  { re: /\b(secret|idea|hack|truth|tip|lesson|framework|mindset|strategy|raz|sach|सीक्रेट|आइडिया|सच)\b/i, graphic: "idea", label: "Key Insight", stockQuery: "lightbulb creative idea" },
];

export function detectConceptFromText(text: string): {
  graphic: ConceptGraphicId;
  label: string;
  stockQuery: string;
} | null {
  for (const rule of CONCEPT_KEYWORD_RULES) {
    if (rule.re.test(text)) {
      return { graphic: rule.graphic, label: rule.label, stockQuery: rule.stockQuery };
    }
  }
  return null;
}

/**
 * Automatically builds sleek stat cutaways (numbers/money) AND floating animated
 * tech/topic concept badges (GPT/JPT, Google, Cloud, Code, Growth, etc.).
 */
export function buildAutoVisualCues(
  captionWords: CaptionWord[],
  durationMs: number,
  blueprint: StyleBlueprint,
): VisualCue[] {
  const cues: VisualCue[] = [];
  const accent = blueprint.captions.colors.active;
  const usedGraphics = new Set<ConceptGraphicId>();
  let lastEndMs = 1800;
  const maxCues = durationMs >= 45_000 ? 4 : durationMs >= 20_000 ? 3 : 2;

  for (let i = 0; i < captionWords.length; i++) {
    if (cues.length >= maxCues) break;
    const w = captionWords[i]!;
    const windowText = captionWords
      .slice(i, Math.min(captionWords.length, i + 2))
      .map((x) => x.text)
      .join(" ");

    const startMs = Math.max(2000, Math.round(w.startMs - 80));
    const endMs = Math.min(durationMs - 1400, startMs + 2200);
    if (startMs < lastEndMs + 3400 || endMs - startMs < 1100) continue;

    // 1. Check numbers/money for fullscreen kinetic stat-card
    const statMatch = windowText.match(STAT_CUTAWAY_RE);
    if (statMatch?.[1]) {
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
        headline: statMatch[1].trim().slice(0, 22),
        sublabel: contextWords,
        accentColor: accent,
        layout: "fullscreen",
      });
      lastEndMs = endMs;
      continue;
    }

    // 2. Check tech/brand/topic words for animated floating concept badge (keeps speaker visible!)
    const concept = detectConceptFromText(w.text) ?? detectConceptFromText(windowText);
    if (concept && !usedGraphics.has(concept.graphic)) {
      const cleanWord = w.text.replace(/[.,!?।:;'"()]+$/g, "").trim();
      const headline = cleanWord.length >= 2 && cleanWord.length <= 20
        ? cleanWord.replace(/^jpt$/i, "GPT").replace(/^chatgpt$/i, "ChatGPT")
        : concept.label;
      const contextWords = captionWords
        .slice(Math.max(0, i - 1), Math.min(captionWords.length, i + 4))
        .map((x) => x.text)
        .join(" ")
        .slice(0, 56);

      cues.push({
        id: `vc_${cues.length + 1}`,
        type: "concept-card",
        startMs,
        endMs: Math.min(durationMs - 1200, startMs + 2400),
        headline,
        sublabel: contextWords,
        accentColor: accent,
        layout: "top-card",
        graphic: concept.graphic,
        stockQuery: concept.stockQuery,
      });
      usedGraphics.add(concept.graphic);
      lastEndMs = startMs + 2400;
    }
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

/**
 * Senior-editor restrained zoom planner:
 * - <25s clip: at most 1 purposeful instant snap zoom
 * - 25-48s clip: at most 2 purposeful snap zooms (hook + climax)
 * - 48-60s+ clip: at most 3 purposeful snap zooms
 * Never spams periodic zooms.
 */
function buildAutoZooms(durationMs: number, blueprint: StyleBlueprint): ZoomEvent[] {
  if (blueprint.camera.zoomsPerMin <= 0.1 || durationMs < 6000) {
    return [];
  }
  const maxAllowed = durationMs < 25_000 ? 1 : durationMs < 48_000 ? 2 : 3;
  const requested = Math.max(
    1,
    Math.min(maxAllowed, Math.round((durationMs / 60_000) * Math.min(3.5, blueprint.camera.zoomsPerMin))),
  );
  const events: ZoomEvent[] = [];
  const scale = Math.min(1.24, Math.max(1.12, blueprint.camera.punchInScale));

  if (requested >= 1) {
    const startMs = Math.min(Math.round(durationMs * 0.12), 2600);
    events.push({
      id: "z_1",
      startMs,
      endMs: Math.min(durationMs - 1000, startMs + 2200),
      scale,
      easing: "snap-punch",
      reason: "hook_emphasis",
    });
  }
  if (requested >= 2 && durationMs >= 22_000) {
    const startMs = Math.round(durationMs * 0.58);
    events.push({
      id: "z_2",
      startMs,
      endMs: Math.min(durationMs - 1200, startMs + 2200),
      scale: Number(Math.max(1.1, scale - 0.03).toFixed(2)),
      easing: "snap-punch",
      reason: "climax_punch",
    });
  }
  if (requested >= 3 && durationMs >= 46_000) {
    const startMs = Math.round(durationMs * 0.82);
    events.push({
      id: "z_3",
      startMs,
      endMs: Math.min(durationMs - 1000, startMs + 2000),
      scale,
      easing: "snap-punch",
      reason: "payoff_punch",
    });
  }

  return events;
}

function buildHeuristicClips(opts: {
  jobId: string;
  sourceVideoPath: string;
  sourceWidth?: number;
  sourceHeight?: number;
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
      sourceWidth: opts.sourceWidth,
      sourceHeight: opts.sourceHeight,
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
  sourceWidth?: number;
  sourceHeight?: number;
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
        { "type": "stat-card"|"quote-card"|"concept-card"|"image-cutaway", "offsetStartMs": number, "offsetEndMs": number, "headline": "e.g. $100B or ChatGPT or Cloud", "sublabel": "short 3-6 word context", "layout": "fullscreen"|"top-card", "graphic": "cloud|ai-brain|search|code|chart-up|rocket|shield|video|bolt|globe|warning|idea", "imageId": "only for image-cutaway using exact provided id", "stockQuery": "optional 2-4 word English visual search query for stock B-roll" }
      ],
      "zoomCuesMs": [
        { "offsetStartMs": number, "offsetEndMs": number, "scale": 1.12-1.24, "easing": "snap-punch"|"punch-in-out", "reason": "hook|climax|stat|punchline" }
      ]
    }
  ]
}
Rules:
- Respect video duration: 0 <= startMs < endMs <= ${opts.sourceDurationMs}.
- Clips must not heavily overlap.
- ZOOM RESTRAINT (CRITICAL): Use AT MOST **1 zoom** for clips < 25s, **2 zooms** for 25–48s clips, and **3 zooms** max for 48–60s clips! ONLY place a zoom on a genuine hook, big reveal, or punchline. Always prefer **"snap-punch"** (instant 1-frame jump bigger, crisp snap back out). Never spam periodic zooms.
- Whenever the speaker mentions ANY tech/brand/topic (e.g. GPT/JPT/ChatGPT, Google, Cloud, AI, Code, App, Growth, Money, Security, YouTube, Startup, Speed, Mistake, Secret), add a floating "concept-card" with layout "top-card" and the matching animated "graphic" icon!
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

      const maxZoomsForClip = dur < 25_000 ? 1 : dur < 48_000 ? 2 : 3;
      const zoomEvents = clampZoomEvents(rawZooms.slice(0, maxZoomsForClip), dur, {
        minCooldownMs: Math.max(bp.camera.minCooldownMs, 6000),
        maxEventsPerMin: dur < 25_000 ? 3 : 3.5,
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
                    layout: vc.layout ?? (vc.type === "concept-card" ? "top-card" : "fullscreen"),
                    ...(vc.graphic ? { graphic: vc.graphic } : {}),
                    stockQuery: vc.stockQuery?.trim().slice(0, 80) || undefined,
                  },
                ];
              })
          : buildAutoVisualCues(captionWords, dur, bp);

      const mergedBaseCues = [...baseVisualCues];
      // Ensure mentioned tech/concept words (GPT/JPT, Google, Cloud, etc.) still get animated badges if AI skipped them
      if (mergedBaseCues.length < 4) {
        const autoConcepts = buildAutoVisualCues(captionWords, dur, bp).filter(
          (ac) => ac.type === "concept-card" && ac.graphic,
        );
        for (const ac of autoConcepts) {
          if (mergedBaseCues.length >= 4) break;
          if (!overlapsExistingCue(mergedBaseCues, ac.startMs, ac.endMs, 1100)) {
            mergedBaseCues.push(ac);
          }
        }
      }

      const visualCues = attachUserImagesToVisualCues(
        mergedBaseCues,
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
        sourceWidth: opts.sourceWidth,
        sourceHeight: opts.sourceHeight,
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

function heuristicCommandPatch(command: string, clip?: ClipEDL): EDLPatch {
  const lower = command.toLowerCase();
  const patch: EDLPatch = { summary: `Applied command: "${command}"` };

  if (lower.includes("yellow")) patch.captions = { ...patch.captions, activeColor: "#FFD60A" };
  else if (lower.includes("green") || lower.includes("mint")) patch.captions = { ...patch.captions, activeColor: "#34D399" };
  else if (lower.includes("blue") || lower.includes("cyan")) patch.captions = { ...patch.captions, activeColor: "#38BDF8" };
  else if (lower.includes("purple") || lower.includes("violet")) patch.captions = { ...patch.captions, activeColor: "#7C6BF6" };
  else if (lower.includes("orange") || lower.includes("amber")) patch.captions = { ...patch.captions, activeColor: "#FB923C" };
  else if (lower.includes("pink")) patch.captions = { ...patch.captions, activeColor: "#F472B6" };
  else if (lower.includes("white")) patch.captions = { ...patch.captions, activeColor: "#FFFFFF" };
  else if (lower.includes("red") || lower.includes("coral")) patch.captions = { ...patch.captions, activeColor: "#FB7185" };

  if (lower.includes("bigger") || lower.includes("larger") || lower.includes("bada")) {
    patch.captions = { ...patch.captions, fontSizePx: 82 };
  } else if (lower.includes("smaller") || lower.includes("chhota")) {
    patch.captions = { ...patch.captions, fontSizePx: 48 };
  }
  if (lower.includes("caption top") || lower.includes("move caption up") || lower.includes("upar")) {
    patch.captions = { ...patch.captions, positionYPercent: 28 };
  } else if (lower.includes("caption middle") || lower.includes("caption center") || lower.includes("beech")) {
    patch.captions = { ...patch.captions, positionYPercent: 52 };
  } else if (lower.includes("caption bottom") || lower.includes("niche")) {
    patch.captions = { ...patch.captions, positionYPercent: 72 };
  }
  if (lower.includes("black box") || lower.includes("pill box") || lower.includes("add box") || lower.includes("background box")) {
    patch.captions = { ...patch.captions, pillBg: "rgba(12, 12, 24, 0.78)" };
  } else if (lower.includes("no box") || lower.includes("remove box") || lower.includes("no pill")) {
    patch.captions = { ...patch.captions, pillBg: null };
  }
  if (lower.includes("all caps") || lower.includes("uppercase")) {
    patch.captions = { ...patch.captions, uppercase: true };
  } else if (lower.includes("sentence case") || lower.includes("lowercase") || lower.includes("no caps")) {
    patch.captions = { ...patch.captions, uppercase: false };
  }

  if (lower.includes("hide caption") || lower.includes("no caption") || lower.includes("remove caption")) {
    patch.captions = { ...patch.captions, enabled: false };
  } else if (lower.includes("show caption")) {
    patch.captions = { ...patch.captions, enabled: true };
  }

  const atSecMatch = lower.match(/(?:zoom|card|animation|cloud|ai|gpt|jpt|google)\s*(?:at|pe|par)\s*(\d+(?:\.\d+)?)\s*(?:s|sec|second)?/);
  if (lower.includes("remove zoom") || lower.includes("no zoom") || lower.includes("zoom hatao") || lower.includes("sirf normal")) {
    patch.zoom = { mode: "remove_all" };
  } else if (lower.includes("only 1 zoom") || lower.includes("one zoom") || lower.includes("single zoom") || lower.includes("ek zoom")) {
    patch.zoom = { mode: "keep_hook_only", easing: "snap-punch" };
  } else if (lower.includes("zoom") && atSecMatch?.[1]) {
    patch.zoom = {
      mode: "add_at",
      atMs: Math.round(Number(atSecMatch[1]) * 1000),
      durationMs: 2200,
      easing: "snap-punch",
    };
  } else if (lower.includes("less zoom") || lower.includes("calm") || lower.includes("subtle zoom")) {
    patch.zoom = { mode: "calmer" };
  } else if (lower.includes("more zoom") || lower.includes("punchy") || lower.includes("direct bada") || lower.includes("snap zoom")) {
    patch.zoom = { mode: "punchier", easing: "snap-punch" };
  }

  if (lower.includes("brighter") || lower.includes("bright") || lower.includes("roshni")) {
    patch.color = { ...patch.color, brightness: 1.12 };
  } else if (lower.includes("darker") || lower.includes("moody") || lower.includes("cinematic")) {
    patch.color = { ...patch.color, brightness: 0.94, contrast: 1.16, vignette: 0.28 };
  }
  if (lower.includes("warm")) {
    patch.color = { ...patch.color, preset: "warm-podcast", warmth: 0.14, vignette: 0.24 };
  } else if (lower.includes("cool") || lower.includes("crisp")) {
    patch.color = { ...patch.color, preset: "cool-studio", warmth: -0.06, contrast: 1.1 };
  } else if (lower.includes("black and white") || lower.includes("b&w") || lower.includes("monochrome")) {
    patch.color = { ...patch.color, preset: "bw-punch", saturation: 0, contrast: 1.2 };
  }

  if (lower.includes("no zoom out click") || lower.includes("no click on zoom") || lower.includes("remove zoom click")) {
    patch.zoomOutClickEnabled = false;
  } else if (lower.includes("zoom out click") || lower.includes("zoom click") || lower.includes("click on zoom")) {
    patch.zoomOutClickEnabled = true;
    patch.sfxEnabled = true;
  }

  if (/add|show|laga|put|insert/.test(lower)) {
    const matchedConcept = detectConceptFromText(command);
    if (matchedConcept) {
      const startMs = atSecMatch?.[1]
        ? Math.round(Number(atSecMatch[1]) * 1000)
        : Math.round((clip?.durationMs ?? 15000) * 0.35);
      patch.addVisualCue = {
        type: "concept-card",
        startMs,
        endMs: startMs + 2400,
        headline: matchedConcept.label,
        sublabel: "",
        layout: "top-card",
        graphic: matchedConcept.graphic,
      };
    }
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
    return heuristicCommandPatch(command, clip);
  }

  const wordLines = clip.captionWords
    .slice(0, 90)
    .map((w) => `${(w.startMs / 1000).toFixed(1)}s:${w.text}`)
    .join(" ");
  const zoomSummary = clip.zoomEvents
    .map((z) => `${(z.startMs / 1000).toFixed(1)}–${(z.endMs / 1000).toFixed(1)}s (${z.scale}x ${z.easing})`)
    .join(", ") || "none";
  const visualSummary = (clip.visualCues ?? [])
    .map((vc) => `${(vc.startMs / 1000).toFixed(1)}–${(vc.endMs / 1000).toFixed(1)}s ${vc.type} "${vc.headline}"${vc.graphic ? ` [${vc.graphic}]` : ""}`)
    .join(", ") || "none";

  const system = `You are Lexic's universal natural-language Command-to-EDLPatch compiler.
The user can type OR speak ANY creative editing instruction in English, Hindi, or Hinglish — NOT just preset phrases!
Map their intent precisely into a STRICT JSON patch containing ONLY the fields they asked to change.
Schema:
{
  "summary": "1 crisp sentence explaining what you changed",
  "title": "optional new title",
  "shiftStartMs": -15000..15000 (negative = start earlier),
  "shiftEndMs": -15000..15000 (negative = end earlier/shorter),
  "targetLanguage": "auto"|"en"|"hi"|"hinglish",
  "presetId": "bold-viral"|"clean-studio"|"warm-podcast",
  "captions": {
    "enabled": boolean,
    "fontSizePx": 32..120,
    "fontWeight": 400..900,
    "uppercase": boolean,
    "wordsPerLine": 1..7,
    "positionYPercent": 20..78 (28=top, 52=center, 72=bottom),
    "strokePx": 0..12,
    "shadow": boolean,
    "activeColor": "#RRGGBB",
    "baseColor": "#RRGGBB",
    "emphasisColor": "#RRGGBB",
    "pillBg": "rgba(r,g,b,a)" | null,
    "animation": "spring-pop"|"fade-rise"|"highlight-slide"
  },
  "zoom": {
    "mode": "remove_all"|"keep_hook_only"|"add_at"|"calmer"|"punchier"|"keep",
    "punchInScale": 1.0..1.35,
    "atMs": number (for add_at),
    "durationMs": 600..10000 (for add_at, default 2200),
    "easing": "snap-punch"|"punch-in-out"|"spring"|"ease-in-out"|"ease-out"
  },
  "reframeMode": "center"|"active-speaker"|"podcast-split",
  "tightenSilence": boolean,
  "sfxEnabled": boolean,
  "wordSfxEnabled": boolean,
  "zoomOutClickEnabled": boolean (crisp clicky sound when snapping back out of a zoom),
  "sfxGainDb": -30..-8,
  "voiceCleanup": "off"|"light"|"strong",
  "bottomGradient": boolean,
  "filmGrain": boolean,
  "visualsEnabled": boolean,
  "addVisualCue": {
    "type": "stat-card"|"quote-card"|"concept-card",
    "startMs": number,
    "endMs": number,
    "headline": "short crisp label (e.g. Cloud, ChatGPT, 10x Growth)",
    "sublabel": "optional short context",
    "layout": "fullscreen"|"top-card",
    "graphic": "cloud"|"ai-brain"|"search"|"code"|"chart-up"|"rocket"|"shield"|"video"|"bolt"|"globe"|"warning"|"idea"
  },
  "removeVisualCueAtMs": number,
  "color": {
    "preset": "natural"|"crisp-contrast"|"warm-podcast"|"cool-studio"|"bw-punch",
    "brightness": 0.6..1.5,
    "contrast": 0.6..1.6,
    "saturation": 0..2,
    "warmth": -0.4..0.4,
    "vignette": 0..0.7
  },
  "progressBar": boolean
}
Guidelines:
- If the user says "when I say X, add a cloud/AI/etc animation", look up X's timestamp in the transcript below and emit addVisualCue at that exact startMs..startMs+2400!
- If the user wants fewer zooms / "only 1 zoom" / "sirf ek zoom", use mode "keep_hook_only" (or "remove_all").
- Prefer "snap-punch" when the user asks for instant/direct/punchy zoom.
- Return valid JSON only.`;

  const user = `Current clip state:
- preset: ${clip.blueprint.id}, durationMs: ${clip.durationMs} (${(clip.durationMs / 1000).toFixed(1)}s), language: ${clip.language}
- captions: enabled=${clip.blueprint.captions.enabled}, size=${clip.blueprint.captions.fontSizePx}px, weight=${clip.blueprint.captions.fontWeight}, posY=${clip.blueprint.captions.positionYPercent}%, active=${clip.blueprint.captions.colors.active}, pillBg=${clip.blueprint.captions.colors.pillBg ?? "none"}, uppercase=${clip.blueprint.captions.uppercase}, wordsPerLine=${clip.blueprint.captions.wordsPerLine}, anim=${clip.blueprint.captions.animation}
- zooms: ${zoomSummary}
- visuals: ${visualSummary}
- audio: voiceCleanup=${clip.blueprint.audio.voiceCleanup}, enableSfx=${clip.blueprint.audio.enableSfx}, wordSfx=${clip.blueprint.audio.enableWordSfx}, zoomOutClick=${clip.blueprint.audio.enableZoomOutClick}, sfxGainDb=${clip.blueprint.audio.sfxGainDb}
- color: preset=${clip.blueprint.color.preset}, brightness=${clip.blueprint.color.brightness}, contrast=${clip.blueprint.color.contrast}, saturation=${clip.blueprint.color.saturation}, warmth=${clip.blueprint.color.warmth}, vignette=${clip.blueprint.color.vignette}, bottomGradient=${clip.blueprint.color.bottomGradient}, filmGrain=${clip.blueprint.color.filmGrain}
- transcript timestamps: ${wordLines}

User command: "${command}"`;

  try {
    const raw = await llm.completeJson({ system, user, temperature: 0.1 });
    return EDLPatchSchema.parse(raw);
  } catch {
    return heuristicCommandPatch(command, clip);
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
