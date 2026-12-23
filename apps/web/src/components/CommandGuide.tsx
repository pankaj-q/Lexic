"use client";

import { motion } from "framer-motion";
import {
  Camera,
  Check,
  Mic,
  Scissors,
  Sparkles,
  Upload,
  Volume2,
} from "lucide-react";
import { useState } from "react";
import { playUiSound } from "@/lib/sounds";
import { CLAY_SPRING, ClayReveal } from "./ClayMotion";

interface CommandGroup {
  id: string;
  title: string;
  badge: string;
  badgeClass: string;
  orbClass: string;
  icon: typeof Volume2;
  commands: Array<{ text: string; hint: string }>;
}

const STEPS = [
  {
    step: "1",
    title: "Upload video",
    desc: "Drop a talking-head, podcast, or interview (auto-deleted after 24h).",
    icon: Upload,
    className: "clay-mint",
  },
  {
    step: "2",
    title: "Type or speak",
    desc: "Give a short command — no timelines, sliders, or manual cutting.",
    icon: Mic,
    className: "clay-peach",
  },
  {
    step: "3",
    title: "Approve & export",
    desc: "Preview live 9:16 shorts, tweak by command, then download MP4.",
    icon: Check,
    className: "clay-sky",
  },
] as const;

const COMMAND_GROUPS: CommandGroup[] = [
  {
    id: "sfx",
    title: "Sound Effects",
    badge: "SFX",
    badgeClass: "clay-mint",
    orbClass: "clay-orb-mint",
    icon: Volume2,
    commands: [
      { text: "add click sounds on important words", hint: "32 smooth contextual SFX" },
      { text: "remove background noise", hint: "Studio podcast voice cleanup" },
      { text: "no word sounds", hint: "Keep zoom SFX only" },
      { text: "quieter sfx", hint: "Minimal soft volume (-20 dB)" },
    ],
  },
  {
    id: "captions",
    title: "Captions & Style",
    badge: "Text",
    badgeClass: "clay-butter",
    orbClass: "clay-orb-butter",
    icon: Sparkles,
    commands: [
      { text: "bold yellow captions", hint: "High-energy viral look" },
      { text: "Hindi Devanagari captions", hint: "Switch script & language" },
      { text: "clean studio look", hint: "Minimal pill captions" },
      { text: "bigger captions", hint: "Increase caption size" },
    ],
  },
  {
    id: "timing",
    title: "Hooks & Pacing",
    badge: "Cut",
    badgeClass: "clay-sky",
    orbClass: "clay-orb-lavender",
    icon: Scissors,
    commands: [
      { text: "3 sharpest 40s hooks", hint: "Pick punchiest moments" },
      { text: "tighten silence", hint: "Jump-cut dead pauses" },
      { text: "start 2s earlier", hint: "Shift clip start window" },
      { text: "make it shorter", hint: "Trim the ending tighter" },
    ],
  },
  {
    id: "camera",
    title: "Zoom & Framing",
    badge: "Cam",
    badgeClass: "clay-lavender",
    orbClass: "clay-orb-lavender",
    icon: Camera,
    commands: [
      { text: "punchier zoom", hint: "Fast 1-2 frame snap zooms" },
      { text: "podcast split screen", hint: "Two-speaker vertical layout" },
      { text: "blur background", hint: "Optional bokeh background cutout" },
      { text: "add stat cards", hint: "Animated number cutaways" },
    ],
  },
];

export function CommandGuide({
  onTryCommand,
}: {
  onTryCommand: (command: string) => void;
}) {
  const [applied, setApplied] = useState<string | null>(null);

  function handleSelect(text: string) {
    playUiSound("approve");
    setApplied(text);
    onTryCommand(text);
    setTimeout(() => setApplied((prev) => (prev === text ? null : prev)), 1400);
  }

  return (
    <section id="guide" className="scroll-mt-10 space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3 px-1">
        <div>
          <h2 className="text-2xl font-extrabold tracking-[-0.03em] text-[#25234a]">
            How to Use & Commands
          </h2>
          <p className="mt-1 text-sm font-medium text-[#68668a]">
            Tap any command below to drop it straight into the studio — or speak it with the mic.
          </p>
        </div>
        <span className="clay-butter inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-extrabold">
          <span className="clay-orb-butter h-2.5 w-2.5 rounded-full" />
          Voice & Text Ready
        </span>
      </div>

      {/* 3-Step Flow */}
      <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-3">
        {STEPS.map((item, idx) => {
          const Icon = item.icon;
          return (
            <ClayReveal key={item.step} delay={0.04 + idx * 0.05}>
              <div className="clay-white flex h-full items-start gap-3 rounded-[26px] p-4">
                <span
                  className={`${item.className} flex h-10 w-10 shrink-0 items-center justify-center rounded-[14px]`}
                >
                  <Icon className="h-4 w-4" />
                </span>
                <div className="min-w-0">
                  <p className="text-sm font-extrabold text-[#25234a]">
                    {item.step}. {item.title}
                  </p>
                  <p className="mt-0.5 text-xs font-medium leading-relaxed text-[#68668a]">
                    {item.desc}
                  </p>
                </div>
              </div>
            </ClayReveal>
          );
        })}
      </div>

      {/* Command Cards Grid */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        {COMMAND_GROUPS.map((group, idx) => {
          const Icon = group.icon;
          return (
            <ClayReveal key={group.id} delay={0.06 + idx * 0.05}>
              <div className="clay-white flex h-full flex-col gap-3.5 rounded-[28px] p-5">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    <span
                      className={`${group.badgeClass} flex h-9 w-9 items-center justify-center rounded-[12px]`}
                    >
                      <Icon className="h-4 w-4" />
                    </span>
                    <h3 className="text-sm font-extrabold text-[#25234a]">
                      {group.title}
                    </h3>
                  </div>
                  <span
                    className={`${group.badgeClass} inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[10px] font-extrabold`}
                  >
                    <span className={`${group.orbClass} h-2 w-2 rounded-full`} />
                    {group.badge}
                  </span>
                </div>

                <div className="space-y-2">
                  {group.commands.map((cmd) => {
                    const isApplied = applied === cmd.text;
                    return (
                      <motion.button
                        key={cmd.text}
                        type="button"
                        whileHover={{ x: 2 }}
                        whileTap={{ scale: 0.98 }}
                        transition={CLAY_SPRING}
                        onClick={() => handleSelect(cmd.text)}
                        className={`${
                          isApplied ? "clay-mint" : "clay-inset"
                        } flex w-full items-center justify-between gap-3 rounded-2xl px-3.5 py-2.5 text-left transition-colors`}
                      >
                        <div className="min-w-0">
                          <p className="truncate text-xs font-extrabold text-[#25234a]">
                            “{cmd.text}”
                          </p>
                          <p className="mt-0.5 truncate text-[11px] font-semibold text-[#68668a]">
                            {cmd.hint}
                          </p>
                        </div>
                        <span className="shrink-0 text-[10px] font-extrabold uppercase tracking-wider text-[#473c82]">
                          {isApplied ? "Added!" : "Try"}
                        </span>
                      </motion.button>
                    );
                  })}
                </div>
              </div>
            </ClayReveal>
          );
        })}
      </div>
    </section>
  );
}
