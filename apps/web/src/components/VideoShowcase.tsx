"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { AnimatePresence, motion } from "framer-motion";
import { Player } from "@remotion/player";
import {
  getPreset,
  type ClipEDL,
  type JobRecord,
  type LanguageMode,
  type PresetId,
} from "@lexic/schema";
import { ShortClip } from "@lexic/remotion";
import { ArrowRight, Check, Play, Trash2 } from "lucide-react";
import { playUiSound } from "@/lib/sounds";
import { CLAY_SPRING, ClayReveal } from "./ClayMotion";

interface ShowcaseItem {
  id: PresetId;
  badge: string;
  badgeClass: string;
  orbClass: string;
  btnClass: string;
  lang: LanguageMode;
  title: string;
  subtitle: string;
  hookScore: number;
  words: Array<{ text: string; startMs: number; endMs: number; emphasis?: boolean }>;
}

const SHOWCASE_ITEMS: ShowcaseItem[] = [
  {
    id: "bold-viral",
    badge: "Viral",
    badgeClass: "clay-mint",
    orbClass: "clay-orb-mint",
    btnClass: "clay-mint",
    lang: "hinglish",
    title: "Bold Viral",
    subtitle: "Punchy Hinglish captions + spring zoom",
    hookScore: 9.4,
    words: [
      { text: "90%", startMs: 100, endMs: 520, emphasis: true },
      { text: "creators", startMs: 540, endMs: 1020 },
      { text: "yahi", startMs: 1040, endMs: 1420 },
      { text: "galti", startMs: 1440, endMs: 1850, emphasis: true },
      { text: "karte", startMs: 1870, endMs: 2280 },
      { text: "hain.", startMs: 2300, endMs: 2800 },
      { text: "Hook", startMs: 2950, endMs: 3380, emphasis: true },
      { text: "strong", startMs: 3400, endMs: 3860 },
      { text: "rakho", startMs: 3880, endMs: 4320 },
      { text: "aur", startMs: 4340, endMs: 4620 },
      { text: "story", startMs: 4640, endMs: 5120, emphasis: true },
      { text: "fast!", startMs: 5140, endMs: 5750, emphasis: true },
    ],
  },
  {
    id: "clean-studio",
    badge: "Clean",
    badgeClass: "clay-sky",
    orbClass: "clay-orb-lavender",
    btnClass: "clay-sky",
    lang: "en",
    title: "Clean Studio",
    subtitle: "Minimal pill captions + smooth framing",
    hookScore: 9.1,
    words: [
      { text: "Stop", startMs: 100, endMs: 460, emphasis: true },
      { text: "burying", startMs: 480, endMs: 920 },
      { text: "your", startMs: 940, endMs: 1180 },
      { text: "best", startMs: 1200, endMs: 1580, emphasis: true },
      { text: "insight", startMs: 1600, endMs: 2150 },
      { text: "five", startMs: 2250, endMs: 2620 },
      { text: "minutes", startMs: 2640, endMs: 3120 },
      { text: "into", startMs: 3140, endMs: 3460 },
      { text: "the", startMs: 3480, endMs: 3720 },
      { text: "podcast.", startMs: 3740, endMs: 4400, emphasis: true },
      { text: "Lead", startMs: 4550, endMs: 4920, emphasis: true },
      { text: "with", startMs: 4940, endMs: 5220 },
      { text: "value.", startMs: 5240, endMs: 5800 },
    ],
  },
  {
    id: "warm-podcast",
    badge: "Hindi",
    badgeClass: "clay-butter",
    orbClass: "clay-orb-butter",
    btnClass: "clay-lavender",
    lang: "hi",
    title: "Warm Podcast",
    subtitle: "Editorial Devanagari captions + warm tint",
    hookScore: 9.0,
    words: [
      { text: "सच", startMs: 100, endMs: 480, emphasis: true },
      { text: "बताऊँ", startMs: 500, endMs: 950 },
      { text: "तो", startMs: 970, endMs: 1220 },
      { text: "अच्छी", startMs: 1240, endMs: 1680, emphasis: true },
      { text: "कहानी", startMs: 1700, endMs: 2220, emphasis: true },
      { text: "हमेशा", startMs: 2300, endMs: 2780 },
      { text: "पहले", startMs: 2800, endMs: 3250 },
      { text: "तीन", startMs: 3270, endMs: 3680, emphasis: true },
      { text: "सेकंड", startMs: 3700, endMs: 4250 },
      { text: "में", startMs: 4270, endMs: 4520 },
      { text: "जीतती", startMs: 4540, endMs: 5150, emphasis: true },
      { text: "है।", startMs: 5170, endMs: 5750 },
    ],
  },
];

function buildDemoClip(item: ShowcaseItem): ClipEDL {
  const blueprint = getPreset(item.id);
  return {
    clipId: `demo_${item.id}`,
    jobId: "showcase",
    status: "needs_review",
    title: item.title,
    hookReason: item.subtitle,
    language: item.lang,
    scores: {
      hook: item.hookScore,
      clarity: 9,
      retention: 9,
      intentMatch: 9,
    },
    blueprint,
    durationMs: 6000,
    sourceVideoPath: "",
    segments: [{ id: "s1", sourceStartMs: 0, sourceEndMs: 6000, reason: "hook" }],
    reframeTrack: [{ timelineMs: 0, cx: 0.5, cy: 0.36 }],
    zoomEvents: [
      { id: "z1", startMs: 800, endMs: 2600, scale: 1.14, easing: "spring", reason: "hook" },
      { id: "z2", startMs: 3600, endMs: 5400, scale: 1.09, easing: "ease-in-out", reason: "push" },
    ],
    sfxEvents: [],
    visualCues: [],
    captionWords: item.words.map((w) => ({ ...w, emphasis: Boolean(w.emphasis) })),
    silenceTightened: false,
    progressBar: true,
    commandHistory: [],
    version: 1,
  };
}

export function VideoShowcase({
  selectedPreset,
  onUseStyle,
}: {
  selectedPreset: PresetId;
  onUseStyle: (presetId: PresetId, lang: LanguageMode) => void;
}) {
  const [recentJobs, setRecentJobs] = useState<JobRecord[]>([]);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const demoClips = useMemo(
    () =>
      SHOWCASE_ITEMS.map((item) => ({
        item,
        clip: buildDemoClip(item),
      })),
    [],
  );

  useEffect(() => {
    void fetch("/api/jobs")
      .then((r) => r.json())
      .then((d: { jobs?: JobRecord[] }) => {
        if (Array.isArray(d.jobs)) setRecentJobs(d.jobs.slice(0, 3));
      })
      .catch(() => undefined);
  }, []);

  async function handleDeleteJob(jobId: string) {
    playUiSound("discard");
    setDeletingId(jobId);
    try {
      const res = await fetch(`/api/jobs/${jobId}`, { method: "DELETE" });
      if (!res.ok) throw new Error("Delete failed");
      setRecentJobs((prev) => prev.filter((j) => j.id !== jobId));
    } catch {
      playUiSound("error");
    } finally {
      setDeletingId(null);
    }
  }

  async function handleClearAllRecent() {
    playUiSound("discard");
    setDeletingId("all");
    try {
      await Promise.all(
        recentJobs.map((j) => fetch(`/api/jobs/${j.id}`, { method: "DELETE" })),
      );
      setRecentJobs([]);
    } catch {
      playUiSound("error");
    } finally {
      setDeletingId(null);
    }
  }

  return (
    <section id="showcase" className="scroll-mt-10 space-y-8">
      <AnimatePresence>
        {recentJobs.length > 0 && (
          <motion.div
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            transition={CLAY_SPRING}
            className="space-y-3"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 px-1">
              <h2 className="text-lg font-extrabold tracking-[-0.02em] text-[#25234a]">
                Recent Shorts
              </h2>
              <div className="flex items-center gap-2">
                <span className="clay-mint inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[11px] font-extrabold">
                  <span className="clay-orb-mint h-2.5 w-2.5 rounded-full" />
                  {recentJobs.length} Saved
                </span>
                <motion.button
                  type="button"
                  whileTap={{ scale: 0.94 }}
                  disabled={deletingId !== null}
                  onClick={handleClearAllRecent}
                  className="clay-pink inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[11px] font-extrabold disabled:opacity-50"
                >
                  <Trash2 className="h-3 w-3" />
                  Clear all
                </motion.button>
              </div>
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <AnimatePresence>
                {recentJobs.map((job) => (
                  <motion.div
                    key={job.id}
                    layout
                    initial={{ opacity: 0, scale: 0.96 }}
                    animate={{ opacity: 1, scale: 1 }}
                    exit={{ opacity: 0, scale: 0.9 }}
                    transition={CLAY_SPRING}
                    className="clay-white flex items-center justify-between gap-2 rounded-[22px] p-3.5"
                  >
                    <Link
                      href={`/jobs/${job.id}`}
                      onClick={() => playUiSound("click")}
                      className="flex min-w-0 flex-1 items-center gap-2.5"
                    >
                      <span className="clay-butter flex h-9 w-9 shrink-0 items-center justify-center rounded-[12px]">
                        <Play className="h-3.5 w-3.5 fill-current" />
                      </span>
                      <div className="min-w-0">
                        <p className="truncate text-sm font-extrabold text-[#25234a]">
                          {job.sourceFileName}
                        </p>
                        <p className="mt-0.5 text-[11px] font-semibold text-[#68668a]">
                          {job.clips.length} clip{job.clips.length === 1 ? "" : "s"} · {job.stage}
                        </p>
                      </div>
                    </Link>

                    <motion.button
                      type="button"
                      whileTap={{ scale: 0.9 }}
                      disabled={deletingId !== null}
                      onClick={() => handleDeleteJob(job.id)}
                      className="clay-pink flex h-9 w-9 shrink-0 items-center justify-center rounded-[12px] disabled:opacity-50"
                      title={`Delete ${job.sourceFileName}`}
                      aria-label={`Delete ${job.sourceFileName}`}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </motion.button>
                  </motion.div>
                ))}
              </AnimatePresence>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      <div className="flex flex-wrap items-end justify-between gap-3 px-1">
        <div>
          <h2 className="text-2xl font-extrabold tracking-[-0.03em] text-[#25234a]">
            Video Showcase
          </h2>
          <p className="mt-1 text-sm font-medium text-[#68668a]">
            Live animated 9:16 previews in Hinglish, English & Hindi — pick any style to start.
          </p>
        </div>

        {/* Status Pills matching the reference image (Active / Pending / Archived style) */}
        <div className="flex flex-wrap items-center gap-2">
          <span className="clay-mint inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-extrabold">
            <span className="clay-orb-mint h-2.5 w-2.5 rounded-full" />
            Live
          </span>
          <span className="clay-butter inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-extrabold">
            <span className="clay-orb-butter h-2.5 w-2.5 rounded-full" />
            9:16 HD
          </span>
          <span className="clay-lavender inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-extrabold">
            <span className="clay-orb-lavender h-2.5 w-2.5 rounded-full" />
            Auto Zoom
          </span>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
        {demoClips.map(({ item, clip }, idx) => {
          const isSelected = selectedPreset === item.id;
          return (
            <ClayReveal key={item.id} delay={0.08 + idx * 0.06}>
              <motion.article
                whileHover={{ y: -4 }}
                transition={CLAY_SPRING}
                className="clay-white flex h-full flex-col gap-4 rounded-[30px] p-4 sm:p-5"
              >
                <div className="flex items-center justify-between gap-2">
                  <span
                    className={`${item.badgeClass} inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[11px] font-extrabold`}
                  >
                    <span className={`${item.orbClass} h-2 w-2 rounded-full`} />
                    {item.badge}
                  </span>
                  <span className="clay-butter rounded-full px-2.5 py-1 font-mono text-[11px] font-extrabold">
                    {item.hookScore.toFixed(1)}
                  </span>
                </div>

                <div
                  onClick={() => playUiSound("click")}
                  className="relative overflow-hidden rounded-[22px] bg-[#1e1d36] shadow-[inset_0_4px_12px_rgba(0,0,0,0.28)]"
                  style={{ aspectRatio: "9 / 16" }}
                >
                  <Player
                    component={ShortClip as unknown as React.FC<Record<string, unknown>>}
                    inputProps={{
                      clip,
                      videoSrc: "",
                      useOffthread: false,
                      startFromFrame: 0,
                    }}
                    durationInFrames={180}
                    compositionWidth={1080}
                    compositionHeight={1920}
                    fps={30}
                    initialFrame={15}
                    autoPlay
                    initiallyMuted
                    loop
                    controls
                    acknowledgeRemotionLicense
                    style={{ width: "100%", height: "100%" }}
                  />
                </div>

                <div className="flex flex-1 flex-col justify-between gap-3">
                  <div>
                    <h3 className="text-base font-extrabold text-[#25234a]">
                      {item.title}
                    </h3>
                    <p className="mt-0.5 text-xs font-medium text-[#68668a]">
                      {item.subtitle}
                    </p>
                  </div>

                  <motion.button
                    type="button"
                    whileHover={{ y: -1 }}
                    whileTap={{ scale: 0.96 }}
                    onClick={() => {
                      playUiSound("approve");
                      onUseStyle(item.id, item.lang);
                    }}
                    className={`${
                      isSelected ? "clay-coral" : item.btnClass
                    } inline-flex h-11 w-full items-center justify-center gap-2 rounded-full text-xs font-extrabold`}
                  >
                    {isSelected ? (
                      <>
                        <Check className="h-4 w-4" />
                        Selected Style
                      </>
                    ) : (
                      <>
                        Use This Style
                        <ArrowRight className="h-3.5 w-3.5" />
                      </>
                    )}
                  </motion.button>
                </div>
              </motion.article>
            </ClayReveal>
          );
        })}
      </div>
    </section>
  );
}
