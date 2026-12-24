import { z } from "zod";

export const LanguageModeSchema = z.enum(["auto", "en", "hi", "hinglish"]);
export type LanguageMode = z.infer<typeof LanguageModeSchema>;

export const PresetIdSchema = z.enum([
  "bold-viral",
  "clean-studio",
  "warm-podcast",
]);
export type PresetId = z.infer<typeof PresetIdSchema>;

export const CaptionAnimationSchema = z.enum([
  "spring-pop",
  "fade-rise",
  "highlight-slide",
]);
export type CaptionAnimation = z.infer<typeof CaptionAnimationSchema>;

export const ZoomEasingSchema = z.enum([
  "snap-punch",
  "punch-in-out",
  "spring",
  "ease-in-out",
  "ease-out",
]);
export type ZoomEasing = z.infer<typeof ZoomEasingSchema>;

export const VoiceCleanupSchema = z.enum(["off", "light", "strong"]);
export type VoiceCleanup = z.infer<typeof VoiceCleanupSchema>;

export const BackgroundModeSchema = z.enum(["original", "blur", "studio-dark"]);
export type BackgroundMode = z.infer<typeof BackgroundModeSchema>;

export const VisualCueTypeSchema = z.enum([
  "stat-card",
  "quote-card",
  "concept-card",
  "image-cutaway",
]);
export type VisualCueType = z.infer<typeof VisualCueTypeSchema>;

export const ConceptGraphicIdSchema = z.enum([
  "cloud",
  "ai-brain",
  "search",
  "code",
  "chart-up",
  "rocket",
  "shield",
  "video",
  "bolt",
  "globe",
  "warning",
  "idea",
]);
export type ConceptGraphicId = z.infer<typeof ConceptGraphicIdSchema>;

export const VisualCueSchema = z.object({
  id: z.string().min(1),
  type: VisualCueTypeSchema,
  startMs: z.number().min(0),
  endMs: z.number().positive(),
  headline: z.string().min(1).max(60),
  sublabel: z.string().max(120).optional().default(""),
  accentColor: z.string().optional(),
  layout: z.enum(["fullscreen", "top-card"]).default("fullscreen"),
  graphic: ConceptGraphicIdSchema.optional(),
  imageId: z.string().optional(),
  imageUrl: z.string().optional(),
  stockQuery: z.string().max(80).optional(),
  attribution: z.string().max(120).optional(),
});
export type VisualCue = z.infer<typeof VisualCueSchema>;

export const ColorPresetSchema = z.enum([
  "natural",
  "crisp-contrast",
  "warm-podcast",
  "cool-studio",
  "bw-punch",
]);
export type ColorPreset = z.infer<typeof ColorPresetSchema>;

export const ReframeModeSchema = z.enum([
  "center",
  "active-speaker",
  "podcast-split",
]);
export type ReframeMode = z.infer<typeof ReframeModeSchema>;

export const SfxTypeSchema = z.enum([
  // Transitions / Whooshes (6)
  "whoosh",
  "whip_whoosh",
  "air_swipe",
  "low_pass",
  "reverse_swell",
  "shutter",
  // Clicks / Ticks / Tactile UI (6)
  "click",
  "tick",
  "typewriter",
  "snap",
  "ping",
  "glitch_blip",
  // Impacts / Hooks (5)
  "impact_soft",
  "sub_drop",
  "boom_tight",
  "clap_hit",
  "punch_kick",
  // Money / Stats / Numbers (5)
  "coin_ding",
  "cash_chime",
  "counter_tick",
  "chart_pop",
  "sparkle",
  // Tension / Risers (5)
  "riser_short",
  "riser_air",
  "glass_shimmer",
  "pulse_hit",
  "vinyl_stop",
  // Editorial Emphasis (5)
  "pop",
  "chime",
  "blip",
  "bell_soft",
  "thud_soft",
]);
export type SfxType = z.infer<typeof SfxTypeSchema>;

export const ReframeKeyframeSchema = z.object({
  timelineMs: z.number().min(0),
  cx: z.number().min(0.1).max(0.9),
  cy: z.number().min(0.1).max(0.9),
});
export type ReframeKeyframe = z.infer<typeof ReframeKeyframeSchema>;

export const SfxEventSchema = z.object({
  id: z.string().min(1),
  type: SfxTypeSchema,
  atMs: z.number().min(0),
  gainDb: z.number().min(-36).max(0).default(-14),
});
export type SfxEvent = z.infer<typeof SfxEventSchema>;

export const StyleBlueprintSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  tagline: z.string().min(1),
  source: z.object({
    type: z.enum(["preset", "intent", "reference_video"]),
    refPath: z.string().nullable().default(null),
  }),
  aspectRatio: z.literal("9:16").default("9:16"),
  resolution: z.object({
    width: z.number().int().min(360).max(2160).default(1080),
    height: z.number().int().min(640).max(3840).default(1920),
    fps: z.number().int().min(24).max(60).default(30),
  }),
  targetDurationSec: z.object({
    min: z.number().min(10).max(90).default(30),
    max: z.number().min(15).max(120).default(60),
  }),
  pacing: z.object({
    maxSilenceGapMs: z.number().int().min(120).max(2000).default(420),
    cutPaddingBeforeMs: z.number().int().min(0).max(400).default(80),
    cutPaddingAfterMs: z.number().int().min(0).max(500).default(140),
  }),
  captions: z.object({
    enabled: z.boolean().default(true),
    presetId: PresetIdSchema.default("bold-viral"),
    fontFamily: z.string().min(1).default("Plus Jakarta Sans"),
    fontWeight: z.number().int().min(400).max(900).default(800),
    fontSizePx: z.number().int().min(32).max(120).default(64),
    uppercase: z.boolean().default(true),
    wordsPerLine: z.number().int().min(1).max(7).default(3),
    positionYPercent: z.number().min(20).max(78).default(70),
    colors: z.object({
      base: z.string().default("#FFFFFF"),
      active: z.string().default("#FFD60A"),
      emphasis: z.string().default("#34D399"),
      outline: z.string().default("#000000"),
      pillBg: z.string().nullable().default(null),
    }),
    strokePx: z.number().min(0).max(12).default(5),
    shadow: z.boolean().default(true),
    animation: CaptionAnimationSchema.default("spring-pop"),
  }),
  camera: z.object({
    reframeMode: ReframeModeSchema.default("active-speaker"),
    bgMode: BackgroundModeSchema.default("original"),
    zoomsPerMin: z.number().min(0).max(12).default(4),
    punchInScale: z.number().min(1.0).max(1.35).default(1.16),
    slowZoomScale: z.number().min(1.0).max(1.25).default(1.08),
    minCooldownMs: z.number().int().min(1500).max(15000).default(3500),
  }),
  color: z.object({
    preset: ColorPresetSchema.default("natural"),
    brightness: z.number().min(0.6).max(1.5).default(1.02),
    contrast: z.number().min(0.6).max(1.6).default(1.08),
    saturation: z.number().min(0).max(2).default(1.08),
    warmth: z.number().min(-0.4).max(0.4).default(0),
    vignette: z.number().min(0).max(0.7).default(0.16),
    bottomGradient: z.boolean().default(true),
    filmGrain: z.boolean().default(false),
  }),
  audio: z.object({
    targetLufs: z.number().min(-24).max(-9).default(-14),
    normalize: z.boolean().default(true),
    voiceCleanup: VoiceCleanupSchema.default("light"),
    enableSfx: z.boolean().default(true),
    enableWordSfx: z.boolean().default(true),
    enableZoomOutClick: z.boolean().default(true),
    sfxGainDb: z.number().min(-30).max(-4).default(-14),
  }),
});
export type StyleBlueprint = z.infer<typeof StyleBlueprintSchema>;

export const CaptionWordSchema = z.object({
  text: z.string().min(1),
  startMs: z.number().min(0),
  endMs: z.number().min(0),
  emphasis: z.boolean().optional().default(false),
});
export type CaptionWord = z.infer<typeof CaptionWordSchema>;

export const ClipSegmentSchema = z.object({
  id: z.string().min(1),
  sourceStartMs: z.number().min(0),
  sourceEndMs: z.number().min(0),
  reason: z.string().optional().default("main"),
});
export type ClipSegment = z.infer<typeof ClipSegmentSchema>;

export const ZoomEventSchema = z.object({
  id: z.string().min(1),
  startMs: z.number().min(0),
  endMs: z.number().min(0),
  scale: z.number().min(1.0).max(1.35),
  easing: ZoomEasingSchema.default("spring"),
  reason: z.string().optional().default("emphasis"),
});
export type ZoomEvent = z.infer<typeof ZoomEventSchema>;

export const ClipStatusSchema = z.enum([
  "needs_review",
  "approved",
  "discarded",
  "rendering",
  "rendered",
  "failed",
]);
export type ClipStatus = z.infer<typeof ClipStatusSchema>;

export const ClipScoresSchema = z.object({
  hook: z.number().min(0).max(10),
  clarity: z.number().min(0).max(10),
  retention: z.number().min(0).max(10),
  intentMatch: z.number().min(0).max(10),
});
export type ClipScores = z.infer<typeof ClipScoresSchema>;

export const ClipEDLSchema = z.object({
  clipId: z.string().min(1),
  jobId: z.string().min(1),
  status: ClipStatusSchema.default("needs_review"),
  title: z.string().min(1),
  hookReason: z.string().min(1),
  language: LanguageModeSchema.default("auto"),
  scores: ClipScoresSchema,
  blueprint: StyleBlueprintSchema,
  durationMs: z.number().positive(),
  sourceVideoPath: z.string().min(1),
  sourceWidth: z.number().int().positive().optional(),
  sourceHeight: z.number().int().positive().optional(),
  previewVideoUrl: z.string().optional(),
  renderedVideoPath: z.string().optional(),
  renderedVideoUrl: z.string().optional(),
  instagramMediaId: z.string().optional(),
  instagramPermalink: z.string().optional(),
  publishedAt: z.string().optional(),
  segments: z.array(ClipSegmentSchema).min(1),
  reframeTrack: z.array(ReframeKeyframeSchema).default([]),
  zoomEvents: z.array(ZoomEventSchema).default([]),
  sfxEvents: z.array(SfxEventSchema).default([]),
  visualCues: z.array(VisualCueSchema).default([]),
  captionWords: z.array(CaptionWordSchema).default([]),
  silenceTightened: z.boolean().default(false),
  progressBar: z.boolean().default(true),
  lastCommand: z.string().optional(),
  commandHistory: z.array(z.string()).default([]),
  version: z.number().int().min(1).default(1),
});
export type ClipEDL = z.infer<typeof ClipEDLSchema>;

export const TranscriptWordSchema = z.object({
  text: z.string().min(1),
  startMs: z.number().min(0),
  endMs: z.number().min(0),
  speaker: z.string().optional(),
});
export type TranscriptWord = z.infer<typeof TranscriptWordSchema>;

export const TranscriptResultSchema = z.object({
  language: z.string().default("en"),
  durationMs: z.number().min(0),
  text: z.string(),
  words: z.array(TranscriptWordSchema),
  provider: z.string(),
});
export type TranscriptResult = z.infer<typeof TranscriptResultSchema>;

const SafeCssColorSchema = z
  .string()
  .regex(
    /^(#[0-9a-fA-F]{3,8}|rgba?\(\s*\d{1,3}\s*,\s*\d{1,3}\s*,\s*\d{1,3}(?:\s*,\s*(?:0|1|0?\.\d+))?\s*\))$/,
    "Invalid CSS color value",
  );

export const EDLPatchSchema = z.object({
  summary: z.string().min(1).max(300),
  title: z.string().min(1).max(120).optional(),
  shiftStartMs: z.number().min(-15000).max(15000).optional(),
  shiftEndMs: z.number().min(-15000).max(15000).optional(),
  targetLanguage: LanguageModeSchema.optional(),
  presetId: PresetIdSchema.optional(),
  captions: z
    .object({
      enabled: z.boolean().optional(),
      fontSizePx: z.number().int().min(32).max(120).optional(),
      fontWeight: z.number().int().min(400).max(900).optional(),
      uppercase: z.boolean().optional(),
      wordsPerLine: z.number().int().min(1).max(7).optional(),
      positionYPercent: z.number().min(20).max(78).optional(),
      strokePx: z.number().min(0).max(12).optional(),
      shadow: z.boolean().optional(),
      activeColor: SafeCssColorSchema.optional(),
      baseColor: SafeCssColorSchema.optional(),
      emphasisColor: SafeCssColorSchema.optional(),
      pillBg: SafeCssColorSchema.nullable().optional(),
      animation: CaptionAnimationSchema.optional(),
    })
    .optional(),
  zoom: z
    .object({
      mode: z
        .enum(["remove_all", "keep_hook_only", "add_at", "calmer", "punchier", "keep"])
        .optional(),
      punchInScale: z.number().min(1.0).max(1.35).optional(),
      atMs: z.number().min(0).optional(),
      durationMs: z.number().min(600).max(10000).optional(),
      easing: ZoomEasingSchema.optional(),
    })
    .optional(),
  reframeMode: ReframeModeSchema.optional(),
  tightenSilence: z.boolean().optional(),
  sfxEnabled: z.boolean().optional(),
  wordSfxEnabled: z.boolean().optional(),
  zoomOutClickEnabled: z.boolean().optional(),
  sfxGainDb: z.number().min(-30).max(-8).optional(),
  voiceCleanup: VoiceCleanupSchema.optional(),
  bottomGradient: z.boolean().optional(),
  filmGrain: z.boolean().optional(),
  visualsEnabled: z.boolean().optional(),
  addVisualCue: z
    .object({
      type: VisualCueTypeSchema.default("concept-card"),
      startMs: z.number().min(0),
      endMs: z.number().positive(),
      headline: z.string().min(1).max(48),
      sublabel: z.string().max(100).optional(),
      layout: z.enum(["fullscreen", "top-card"]).optional(),
      graphic: ConceptGraphicIdSchema.optional(),
    })
    .optional(),
  removeVisualCueAtMs: z.number().min(0).optional(),
  bgMode: BackgroundModeSchema.optional(),
  color: z
    .object({
      preset: ColorPresetSchema.optional(),
      brightness: z.number().min(0.6).max(1.5).optional(),
      contrast: z.number().min(0.6).max(1.6).optional(),
      saturation: z.number().min(0).max(2).optional(),
      warmth: z.number().min(-0.4).max(0.4).optional(),
      vignette: z.number().min(0).max(0.7).optional(),
    })
    .optional(),
  progressBar: z.boolean().optional(),
});
export type EDLPatch = z.infer<typeof EDLPatchSchema>;

export const JobStageSchema = z.enum([
  "queued",
  "ingesting",
  "transcribing",
  "directing",
  "guardrails",
  "ready",
  "rendering",
  "failed",
]);
export type JobStage = z.infer<typeof JobStageSchema>;

export const JobRecordSchema = z.object({
  id: z.string().min(1),
  ownerId: z.string().optional(),
  createdAt: z.string(),
  updatedAt: z.string(),
  stage: JobStageSchema,
  progress: z.number().min(0).max(100),
  message: z.string(),
  sourceFileName: z.string(),
  sourceVideoPath: z.string(),
  sourceDurationMs: z.number().min(0).default(0),
  prompt: z.string().default(""),
  presetId: PresetIdSchema.default("bold-viral"),
  styleId: z.string().optional(),
  styleName: z.string().optional(),
  referenceFileName: z.string().optional(),
  language: LanguageModeSchema.default("auto"),
  clipCountTarget: z.number().int().min(1).max(8).default(3),
  llmProvider: z.string().optional(),
  asrProvider: z.string().optional(),
  error: z.string().optional(),
  clips: z.array(ClipEDLSchema).default([]),
});
export type JobRecord = z.infer<typeof JobRecordSchema>;

export const PublishTargetSchema = z.enum([
  "local-download",
  "instagram-reels",
]);
export type PublishTarget = z.infer<typeof PublishTargetSchema>;
