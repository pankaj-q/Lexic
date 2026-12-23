"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { AnimatePresence, motion } from "framer-motion";
import {
  PRESET_LIST,
  type LanguageMode,
  type PresetId,
  type StyleBlueprint,
} from "@lexic/schema";
import {
  Check,
  Clapperboard,
  Copy,
  Film,
  ImagePlus,
  Plus,
  Search,
  Terminal,
  Upload,
  X,
} from "lucide-react";
import { buildByokHeaders } from "@/lib/byokClient";
import { playUiSound } from "@/lib/sounds";
import { CLAY_SPRING, ClayReveal } from "./ClayMotion";
import { CommandGuide } from "./CommandGuide";
import { VideoShowcase } from "./VideoShowcase";
import { VoiceCommandButton } from "./VoiceCommandButton";

const SAMPLE_COMMANDS = [
  "3 sharpest 40s hooks, bold captions",
  "Calm zoom, clean studio look",
  "2 viral Hinglish moments under 45s",
];

const LANG_OPTIONS: Array<{ id: LanguageMode; label: string }> = [
  { id: "auto", label: "Auto" },
  { id: "en", label: "EN" },
  { id: "hi", label: "Hindi" },
  { id: "hinglish", label: "Hinglish" },
];

const PRESET_CLAY_CLASS: Record<PresetId, { active: string; orb: string }> = {
  "bold-viral": { active: "clay-mint", orb: "clay-orb-mint" },
  "clean-studio": { active: "clay-sky", orb: "clay-orb-lavender" },
  "warm-podcast": { active: "clay-butter", orb: "clay-orb-butter" },
};

const MAX_BROLL_IMAGES = 6;
const MAX_BROLL_IMAGE_BYTES = 8 * 1024 * 1024;

interface LocalBrollPhoto {
  key: string;
  file: File;
  previewUrl: string;
}

export function ClayUploadStudio() {
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement>(null);
  const refInputRef = useRef<HTMLInputElement>(null);
  const photoInputRef = useRef<HTMLInputElement>(null);

  const [file, setFile] = useState<File | null>(null);
  const [refFile, setRefFile] = useState<File | null>(null);
  const [brollPhotos, setBrollPhotos] = useState<LocalBrollPhoto[]>([]);
  const brollPhotosRef = useRef<LocalBrollPhoto[]>([]);
  const [savedStyles, setSavedStyles] = useState<StyleBlueprint[]>([]);
  const [customStyleId, setCustomStyleId] = useState<string>("");
  const [r2Enabled, setR2Enabled] = useState(false);
  const [retentionHours, setRetentionHours] = useState(24);
  const [quotaWaitSec, setQuotaWaitSec] = useState(0);
  const [uploadStatus, setUploadStatus] = useState<string>("");
  const [dragging, setDragging] = useState(false);
  const [prompt, setPrompt] = useState("");
  const [presetId, setPresetId] = useState<PresetId>("bold-viral");
  const [language, setLanguage] = useState<LanguageMode>("auto");
  const [clipCount, setClipCount] = useState(3);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copiedNpm, setCopiedNpm] = useState(false);

  useEffect(() => {
    void fetch("/api/styles")
      .then((r) => r.json())
      .then((d: { styles?: StyleBlueprint[] }) => {
        if (Array.isArray(d.styles)) setSavedStyles(d.styles);
      })
      .catch(() => undefined);
    void fetch("/api/runtime-config")
      .then((r) => r.json())
      .then(
        (d: {
          r2Enabled?: boolean;
          retentionHours?: number;
          sharedAiCooldownSec?: number;
        }) => {
          setR2Enabled(Boolean(d.r2Enabled));
          if (typeof d.retentionHours === "number") {
            setRetentionHours(d.retentionHours);
          }
          if (typeof d.sharedAiCooldownSec === "number" && d.sharedAiCooldownSec > 0) {
            setQuotaWaitSec(d.sharedAiCooldownSec);
          }
        },
      )
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    brollPhotosRef.current = brollPhotos;
  }, [brollPhotos]);

  useEffect(() => {
    return () => {
      for (const p of brollPhotosRef.current) {
        URL.revokeObjectURL(p.previewUrl);
      }
    };
  }, []);

  const handleFile = useCallback((f: File | undefined) => {
    if (!f) return;
    if (!f.type.startsWith("video/") && !/\.(mp4|mov|mkv|webm)$/i.test(f.name)) {
      playUiSound("error");
      setError("Please select an MP4, MOV, MKV, or WEBM video file.");
      return;
    }
    playUiSound("upload");
    setError(null);
    setFile(f);
  }, []);

  const handleAddPhotos = useCallback((list: FileList | null) => {
    if (!list || list.length === 0) return;
    const prev = brollPhotosRef.current;
    const remainingSlots = MAX_BROLL_IMAGES - prev.length;
    if (remainingSlots <= 0) {
      playUiSound("error");
      setError(`You can attach up to ${MAX_BROLL_IMAGES} photos per video.`);
      if (photoInputRef.current) photoInputRef.current.value = "";
      return;
    }

    const incoming = Array.from(list);
    const valid: LocalBrollPhoto[] = [];
    let rejectedMsg: string | null = null;

    for (const img of incoming) {
      if (valid.length >= remainingSlots) {
        rejectedMsg = `Maximum ${MAX_BROLL_IMAGES} photos attached.`;
        break;
      }
      const okExt = /\.(jpe?g|png|webp)$/i.test(img.name);
      const okMime =
        img.type === "image/jpeg" ||
        img.type === "image/png" ||
        img.type === "image/webp";
      if (!okExt && !okMime) {
        rejectedMsg = "Only JPG, PNG, or WEBP photos are supported.";
        continue;
      }
      if (img.size <= 0 || img.size > MAX_BROLL_IMAGE_BYTES) {
        rejectedMsg = `"${img.name}" exceeds the 8 MB photo limit.`;
        continue;
      }
      valid.push({
        key: `${img.name}-${img.size}-${Math.random().toString(36).slice(2, 8)}`,
        file: img,
        previewUrl: URL.createObjectURL(img),
      });
    }

    if (valid.length > 0) {
      playUiSound("upload");
      setBrollPhotos((curr) => [...curr, ...valid]);
    }

    if (rejectedMsg) {
      playUiSound("error");
      setError(rejectedMsg);
    } else {
      setError(null);
    }
    if (photoInputRef.current) photoInputRef.current.value = "";
  }, []);

  const handleRemovePhoto = useCallback((key: string) => {
    playUiSound("discard");
    setBrollPhotos((prev) => {
      const target = prev.find((p) => p.key === key);
      if (target) URL.revokeObjectURL(target.previewUrl);
      return prev.filter((p) => p.key !== key);
    });
  }, []);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!file) {
      playUiSound("error");
      setError("Drop a talking-head or podcast video first.");
      return;
    }
    playUiSound("submit");
    setSubmitting(true);
    setError(null);

    try {
      const byokHeaders = buildByokHeaders();

      // Upload optional user-provided B-roll photos first (works with both B2 & local video paths)
      let uploadedBrollImages: Array<{ id: string; name: string }> = [];
      if (brollPhotos.length > 0) {
        setUploadStatus(
          `Uploading ${brollPhotos.length} photo${brollPhotos.length === 1 ? "" : "s"}…`,
        );
        uploadedBrollImages = await Promise.all(
          brollPhotos.map(async (photo) => {
            const pForm = new FormData();
            pForm.append("image", photo.file);
            const pRes = await fetch("/api/uploads/image", {
              method: "POST",
              body: pForm,
            });
            const pData = (await pRes.json()) as {
              id?: string;
              name?: string;
              error?: string;
            };
            if (!pRes.ok || !pData.id) {
              if (pRes.status === 401) {
                window.dispatchEvent(new Event("lexic:open-auth"));
              }
              throw new Error(pData.error ?? `Failed to upload ${photo.file.name}`);
            }
            return {
              id: pData.id,
              name: pData.name ?? photo.file.name,
            };
          }),
        );
      }

      let res: Response;

      if (r2Enabled) {
        // Direct presigned Cloudflare R2 upload (zero Next.js RAM buffering)
        setUploadStatus("Uploading to cloud…");
        const uploadOne = async (f: File, kind: "video" | "reference") => {
          const pRes = await fetch("/api/uploads/presign", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              fileName: f.name,
              contentType: f.type || "video/mp4",
              sizeBytes: f.size,
              kind,
            }),
          });
          const pData = (await pRes.json()) as {
            key?: string;
            uploadUrl?: string;
            error?: string;
          };
          if (!pRes.ok || !pData.key || !pData.uploadUrl) {
            if (pRes.status === 401) {
              window.dispatchEvent(new Event("lexic:open-auth"));
            }
            throw new Error(pData.error ?? "Cloud upload init failed");
          }
          let putRes: Response;
          try {
            putRes = await fetch(pData.uploadUrl, {
              method: "PUT",
              headers: { "Content-Type": f.type || "video/mp4" },
              body: f,
            });
          } catch {
            throw new Error(
              "Direct cloud upload was blocked by storage CORS policy. Allow s3_put from https://lexic.bpankaj.online in your bucket CORS rules.",
            );
          }
          if (!putRes.ok) {
            throw new Error(`Cloud storage upload failed (${putRes.status})`);
          }
          return pData.key;
        };

        const r2VideoKey = await uploadOne(file, "video");
        const r2RefKey = refFile ? await uploadOne(refFile, "reference") : undefined;
        setUploadStatus("Starting AI edit…");
        res = await fetch("/api/jobs", {
          method: "POST",
          headers: { "Content-Type": "application/json", ...byokHeaders },
          body: JSON.stringify({
            r2VideoKey,
            r2RefKey,
            sourceFileName: file.name,
            referenceFileName: refFile?.name,
            customStyleId: !refFile && customStyleId ? customStyleId : undefined,
            prompt,
            presetId,
            language,
            clipCount,
            brollImages: uploadedBrollImages.length > 0 ? uploadedBrollImages : undefined,
          }),
        });
      } else {
        setUploadStatus("Uploading…");
        const form = new FormData();
        form.append("video", file);
        if (refFile) form.append("referenceVideo", refFile);
        if (!refFile && customStyleId) form.append("customStyleId", customStyleId);
        form.append("prompt", prompt);
        form.append("presetId", presetId);
        form.append("language", language);
        form.append("clipCount", String(clipCount));
        if (uploadedBrollImages.length > 0) {
          form.append("brollImages", JSON.stringify(uploadedBrollImages));
        }

        res = await fetch("/api/jobs", {
          method: "POST",
          headers: byokHeaders,
          body: form,
        });
      }

      const data = (await res.json()) as { id?: string; error?: string };
      if (!res.ok || !data.id) {
        if (res.status === 401) {
          window.dispatchEvent(new Event("lexic:open-auth"));
        }
        throw new Error(data.error ?? "Upload failed");
      }
      router.push(`/jobs/${data.id}`);
    } catch (err) {
      playUiSound("error");
      setError(err instanceof Error ? err.message : "Something went wrong");
      setSubmitting(false);
      setUploadStatus("");
    }
  }

  function copyNpm() {
    playUiSound("approve");
    void navigator.clipboard.writeText("npx lexic-ai studio");
    setCopiedNpm(true);
    setTimeout(() => setCopiedNpm(false), 1800);
  }

  function handleUseShowcaseStyle(nextPreset: PresetId, nextLang: LanguageMode) {
    setRefFile(null);
    setCustomStyleId("");
    setPresetId(nextPreset);
    setLanguage(nextLang);
    const el = document.getElementById("studio");
    el?.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  function handleTryCommand(cmd: string) {
    setPrompt(cmd);
    const el = document.getElementById("studio");
    el?.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  return (
    <div className="space-y-14 sm:space-y-16">
      <ClayReveal delay={0.05}>
        <form
          id="studio"
          onSubmit={onSubmit}
          className="clay-lavender scroll-mt-8 space-y-6 overflow-hidden rounded-[32px] p-4 sm:rounded-[36px] sm:p-8"
        >
          {/* Top Status Row matching mockup pills */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="clay-mint flex h-12 w-12 items-center justify-center rounded-full text-[#164434]">
                {file ? <Film className="h-5 w-5" /> : <Upload className="h-5 w-5" />}
              </div>
              <div>
                <p className="text-base font-extrabold text-[#271f54]">
                  {file ? "Video Loaded" : "New Short Project"}
                </p>
                <p className="text-xs font-semibold text-[#473c82]">
                  Podcasts · Interviews · Talking Heads
                </p>
              </div>
            </div>

            <span className="clay-mint inline-flex items-center gap-2 rounded-full px-3.5 py-1.5 text-xs font-extrabold">
              <span className="clay-orb-mint h-2.5 w-2.5 rounded-full" />
              {file ? "Ready" : "Active"}
            </span>
          </div>

          {/* Puffy White Upload Zone */}
          <motion.div
            onDragOver={(e) => {
              e.preventDefault();
              setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragging(false);
              handleFile(e.dataTransfer.files[0]);
            }}
            onClick={() => {
              playUiSound("click");
              inputRef.current?.click();
            }}
            whileHover={{ scale: 1.008 }}
            whileTap={{ scale: 0.99 }}
            transition={CLAY_SPRING}
            role="button"
            tabIndex={0}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                playUiSound("click");
                inputRef.current?.click();
              }
            }}
            className={`clay-white cursor-pointer rounded-[28px] px-5 py-8 text-center transition-all sm:py-10 ${
              dragging ? "ring-4 ring-white/80" : ""
            }`}
          >
            <input
              ref={inputRef}
              type="file"
              accept="video/*,.mp4,.mov,.mkv,.webm"
              className="hidden"
              onChange={(e) => handleFile(e.target.files?.[0])}
            />
            <AnimatePresence mode="wait">
              {file ? (
                <motion.div
                  key="selected"
                  initial={{ opacity: 0, y: 5 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -5 }}
                >
                  <p className="truncate px-2 text-base font-extrabold text-[#25234a]">
                    {file.name}
                  </p>
                  <p className="mt-1 text-xs font-semibold text-[#68668a]">
                    {(file.size / (1024 * 1024)).toFixed(1)} MB · Tap to replace
                  </p>
                </motion.div>
              ) : (
                <motion.div
                  key="empty"
                  initial={{ opacity: 0, y: 5 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -5 }}
                  className="flex flex-col items-center gap-2"
                >
                  <span className="clay-pink mb-1 inline-flex h-12 w-12 items-center justify-center rounded-[16px]">
                    <Plus className="h-6 w-6" />
                  </span>
                  <p className="text-base font-extrabold text-[#25234a]">
                    Drop your raw video here
                  </p>
                  <p className="text-xs font-semibold text-[#68668a]">
                    MP4, MOV, MKV or WEBM · Up to 500 MB
                    {retentionHours > 0 ? ` · Auto-deleted after ${retentionHours}h` : ""}
                  </p>
                </motion.div>
              )}
            </AnimatePresence>
          </motion.div>

          {/* Soft Peach Cream Command Bar (Search... style from reference!) */}
          <div className="space-y-2.5">
            <div className="clay-peach flex items-center gap-2.5 rounded-full px-4 py-2">
              <Search className="h-5 w-5 shrink-0 text-[#25234a]" />
              <input
                id="lexic-command"
                type="text"
                value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
                onFocus={() => playUiSound("click")}
                placeholder="Tell Lexic how to edit… (e.g. 3 viral hooks, yellow captions)"
                className="min-w-0 flex-1 bg-transparent py-1.5 text-sm font-bold text-[#25234a] placeholder:text-[#7c6157] focus:outline-none"
              />
              <VoiceCommandButton
                compact
                onTranscript={(text) =>
                  setPrompt((prev) => (prev ? `${prev} ${text}` : text))
                }
                onError={(msg) => setError(msg)}
                disabled={submitting}
              />
            </div>

            <div className="flex flex-wrap gap-2">
              {SAMPLE_COMMANDS.map((cmd) => (
                <motion.button
                  key={cmd}
                  type="button"
                  whileTap={{ scale: 0.95 }}
                  onClick={() => {
                    playUiSound("click");
                    setPrompt(cmd);
                  }}
                  className="clay-white max-w-full truncate rounded-full px-3.5 py-1.5 text-[11px] font-bold text-[#25234a]"
                >
                  {cmd}
                </motion.button>
              ))}
            </div>
          </div>

          {/* 3 Sculpted Style Pills + Reference Video */}
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-extrabold uppercase tracking-wider text-[#3d3178]">
                Editing Style
              </span>

              <div className="flex flex-wrap items-center gap-2">
                <input
                  ref={photoInputRef}
                  type="file"
                  accept="image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp"
                  multiple
                  className="hidden"
                  onChange={(e) => handleAddPhotos(e.target.files)}
                />
                <motion.button
                  type="button"
                  whileHover={{ y: -1 }}
                  whileTap={{ scale: 0.95 }}
                  onClick={() => {
                    playUiSound("click");
                    photoInputRef.current?.click();
                  }}
                  className="clay-sky inline-flex h-9 items-center gap-1.5 rounded-full px-4 text-xs font-extrabold"
                >
                  <ImagePlus className="h-3.5 w-3.5" />
                  {brollPhotos.length > 0
                    ? `Photos (${brollPhotos.length}/${MAX_BROLL_IMAGES})`
                    : "Photos"}
                </motion.button>

                <input
                  ref={refInputRef}
                  type="file"
                  accept="video/*,.mp4,.mov,.mkv,.webm"
                  className="hidden"
                  onChange={(e) => {
                    const chosen = e.target.files?.[0];
                    if (chosen) {
                      playUiSound("upload");
                      setRefFile(chosen);
                      setCustomStyleId("");
                    }
                  }}
                />
                <AnimatePresence mode="wait">
                  {refFile ? (
                    <motion.span
                      key="ref-chip"
                      initial={{ opacity: 0, scale: 0.92 }}
                      animate={{ opacity: 1, scale: 1 }}
                      exit={{ opacity: 0, scale: 0.92 }}
                      className="clay-butter inline-flex h-9 items-center gap-2 rounded-full px-3.5 text-xs font-extrabold"
                    >
                      <Clapperboard className="h-3.5 w-3.5" />
                      <span className="max-w-[140px] truncate">{refFile.name}</span>
                      <button
                        type="button"
                        onClick={() => {
                          playUiSound("discard");
                          setRefFile(null);
                        }}
                        aria-label="Remove reference video"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </motion.span>
                  ) : (
                    <motion.button
                      key="ref-btn"
                      type="button"
                      whileHover={{ y: -1 }}
                      whileTap={{ scale: 0.95 }}
                      onClick={() => {
                        playUiSound("click");
                        refInputRef.current?.click();
                      }}
                      className="clay-butter inline-flex h-9 items-center gap-1.5 rounded-full px-4 text-xs font-extrabold"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      Reference Video
                    </motion.button>
                  )}
                </AnimatePresence>
              </div>
            </div>

            <AnimatePresence initial={false}>
              {brollPhotos.length > 0 && (
                <motion.div
                  initial={{ opacity: 0, y: -4 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -4 }}
                  className="clay-white space-y-2 rounded-[22px] p-3"
                >
                  <div className="flex flex-wrap items-center gap-2">
                    {brollPhotos.map((photo) => (
                      <motion.div
                        key={photo.key}
                        layout
                        initial={{ opacity: 0, scale: 0.88 }}
                        animate={{ opacity: 1, scale: 1 }}
                        exit={{ opacity: 0, scale: 0.85 }}
                        className="relative flex items-center gap-2 rounded-2xl bg-[#f3f2fc] py-1.5 pl-1.5 pr-2.5 shadow-sm"
                      >
                        <img
                          src={photo.previewUrl}
                          alt={photo.file.name}
                          className="h-9 w-9 rounded-xl object-cover ring-1 ring-black/10"
                        />
                        <span className="max-w-[110px] truncate text-[11px] font-extrabold text-[#25234a]">
                          {photo.file.name.replace(/\.[^.]+$/, "").replace(/[_-]+/g, " ")}
                        </span>
                        <button
                          type="button"
                          onClick={() => handleRemovePhoto(photo.key)}
                          aria-label={`Remove ${photo.file.name}`}
                          className="rounded-full p-0.5 text-[#68668a] transition hover:bg-black/5 hover:text-[#25234a]"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      </motion.div>
                    ))}
                  </div>
                  <p className="px-1 text-[11px] font-semibold text-[#68668a]">
                    Tip: name photos after keywords (e.g.{" "}
                    <span className="font-extrabold text-[#25234a]">iphone-16.png</span>) —
                    Lexic hides the speaker and shows them in a framed filter cutaway at the right moment.
                  </p>
                </motion.div>
              )}
            </AnimatePresence>

            <div className={`grid grid-cols-1 gap-3 sm:grid-cols-3 ${refFile ? "opacity-60" : ""}`}>
              {PRESET_LIST.map((preset) => {
                const pid = preset.id as PresetId;
                const active = !refFile && !customStyleId && pid === presetId;
                const styleMeta = PRESET_CLAY_CLASS[pid];
                return (
                  <motion.button
                    key={preset.id}
                    type="button"
                    whileHover={{ y: -2 }}
                    whileTap={{ scale: 0.96 }}
                    transition={CLAY_SPRING}
                    onClick={() => {
                      playUiSound("toggle");
                      setRefFile(null);
                      setCustomStyleId("");
                      setPresetId(pid);
                    }}
                    className={`rounded-[24px] p-4 text-left transition-all ${
                      active ? styleMeta.active : "clay-white"
                    }`}
                  >
                    <div className="mb-1.5 flex items-center justify-between">
                      <span className="text-sm font-extrabold text-[#25234a]">
                        {preset.name}
                      </span>
                      <span
                        className={`${
                          active ? styleMeta.orb : "bg-[#dcdcef]"
                        } h-3 w-3 rounded-full`}
                      />
                    </div>
                    <p className="text-xs font-medium leading-relaxed text-[#524f75]">
                      {preset.tagline}
                    </p>
                  </motion.button>
                );
              })}
            </div>

            {savedStyles.length > 0 && (
              <div className="flex flex-wrap items-center gap-2 pt-1">
                <span className="text-[11px] font-extrabold text-[#3d3178]">
                  Saved:
                </span>
                {savedStyles.map((style) => {
                  const active = !refFile && customStyleId === style.id;
                  return (
                    <motion.button
                      key={style.id}
                      type="button"
                      whileTap={{ scale: 0.95 }}
                      onClick={() => {
                        playUiSound("toggle");
                        setRefFile(null);
                        setCustomStyleId(style.id);
                      }}
                      className={`${
                        active ? "clay-mint" : "clay-white"
                      } inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-[11px] font-extrabold`}
                    >
                      <span className="clay-orb-mint h-2 w-2 rounded-full" />
                      {style.name}
                    </motion.button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Bottom Controls + Coral "Create Shorts" Button (Confirm style!) */}
          <div className="flex flex-col gap-3 pt-2 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex flex-wrap items-center gap-2">
              <div className="clay-dock inline-flex max-w-full flex-wrap items-center gap-1 rounded-full p-1">
                {LANG_OPTIONS.map((opt) => {
                  const active = language === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => {
                        playUiSound("toggle");
                        setLanguage(opt.id);
                      }}
                      className="relative rounded-full px-3.5 py-1.5 text-xs font-extrabold text-[#25234a]"
                    >
                      {active && (
                        <motion.span
                          layoutId="lang-clay"
                          transition={CLAY_SPRING}
                          className="clay-sky absolute inset-0 rounded-full"
                        />
                      )}
                      <span className="relative z-10">{opt.label}</span>
                    </button>
                  );
                })}
              </div>

              <label className="clay-white inline-flex h-10 items-center gap-2 rounded-full px-4 text-xs font-bold text-[#68668a]">
                <span>Clips</span>
                <select
                  value={clipCount}
                  onChange={(e) => {
                    playUiSound("click");
                    setClipCount(Number(e.target.value));
                  }}
                  className="cursor-pointer bg-transparent font-extrabold text-[#25234a] focus:outline-none"
                >
                  {[1, 2, 3, 4, 5].map((n) => (
                    <option key={n} value={n}>
                      {n}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <motion.button
              type="submit"
              disabled={submitting}
              whileHover={{ y: -2, scale: 1.02 }}
              whileTap={{ scale: 0.96 }}
              transition={CLAY_SPRING}
              className="clay-coral h-12 w-full rounded-full px-9 text-base font-extrabold tracking-tight disabled:opacity-60 sm:w-auto"
            >
              {submitting ? uploadStatus || "Uploading…" : "Create Shorts"}
            </motion.button>
          </div>

          <AnimatePresence>
            {quotaWaitSec > 0 && !error && (
              <motion.div
                initial={{ opacity: 0, y: 4 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -4 }}
                className="clay-butter flex flex-wrap items-center justify-between gap-2 rounded-2xl px-4 py-3 text-xs font-extrabold"
              >
                <span>
                  Shared free AI quota is full — try again in{" "}
                  {quotaWaitSec >= 23 * 3600
                    ? `${Math.max(1, Math.ceil(quotaWaitSec / 86400))} day${quotaWaitSec >= 48 * 3600 ? "s" : ""}`
                    : `${Math.max(1, Math.ceil(quotaWaitSec / 3600))}h`}
                  , or add your own free key.
                </span>
                <button
                  type="button"
                  onClick={() => window.dispatchEvent(new Event("lexic:open-byok"))}
                  className="clay-white rounded-full px-3 py-1 text-[11px] font-extrabold text-[#25234a]"
                >
                  Open Keys
                </button>
              </motion.div>
            )}
            {error && (
              <motion.div
                initial={{ opacity: 0, y: 4 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -4 }}
                className="clay-pink flex flex-wrap items-center justify-between gap-2 rounded-2xl px-4 py-3 text-xs font-extrabold"
              >
                <span>{error}</span>
                {/keys|limit|quota/i.test(error) && (
                  <button
                    type="button"
                    onClick={() => window.dispatchEvent(new Event("lexic:open-byok"))}
                    className="clay-white rounded-full px-3 py-1 text-[11px] font-extrabold text-[#25234a]"
                  >
                    Use Own Free Key
                  </button>
                )}
              </motion.div>
            )}
          </AnimatePresence>
        </form>
      </ClayReveal>

      {/* Live Video Showcase Section at Bottom */}
      <VideoShowcase
        selectedPreset={presetId}
        onUseStyle={handleUseShowcaseStyle}
      />

      {/* Interactive How-To & Command Cheat Sheet */}
      <CommandGuide onTryCommand={handleTryCommand} />

      {/* Minimal CLI Install Clay Card */}
      <ClayReveal delay={0.18}>
        <section
          id="cli"
          className="clay-white flex flex-col items-start justify-between gap-4 rounded-[30px] p-5 sm:flex-row sm:items-center sm:p-6"
        >
          <div className="flex items-center gap-3.5">
            <span className="clay-sky flex h-12 w-12 shrink-0 items-center justify-center rounded-[16px]">
              <Terminal className="h-5 w-5" />
            </span>
            <div>
              <p className="text-sm font-extrabold text-[#25234a]">
                Run Lexic locally via npm
              </p>
              <p className="text-xs font-semibold text-[#68668a]">
                Free AI adapters: Gemini · Groq · Grok · OpenRouter · Ollama
              </p>
            </div>
          </div>

          <motion.button
            type="button"
            whileHover={{ y: -1 }}
            whileTap={{ scale: 0.96 }}
            onClick={copyNpm}
            className="clay-butter inline-flex h-11 w-full items-center justify-between gap-3 rounded-full px-5 font-mono text-xs font-extrabold sm:w-auto sm:justify-start"
          >
            <span>npx lexic-ai studio</span>
            {copiedNpm ? (
              <Check className="h-4 w-4 text-[#164434]" />
            ) : (
              <Copy className="h-4 w-4" />
            )}
          </motion.button>
        </section>
      </ClayReveal>
    </div>
  );
}
