"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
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
  Sparkles,
  Terminal,
  UploadCloud,
  Wand2,
  X,
} from "lucide-react";
import { VoiceCommandButton } from "./VoiceCommandButton";

const SAMPLE_COMMANDS = [
  "Find 3 sharpest 40s hooks with bold yellow captions",
  "Pick founder lessons, keep zooms calm, warm podcast look",
  "Extract 2 viral Hindi/Hinglish moments under 45 seconds",
];

export function ClayUploadStudio() {
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement>(null);
  const refInputRef = useRef<HTMLInputElement>(null);

  const [file, setFile] = useState<File | null>(null);
  const [refFile, setRefFile] = useState<File | null>(null);
  const [savedStyles, setSavedStyles] = useState<StyleBlueprint[]>([]);
  const [customStyleId, setCustomStyleId] = useState<string>("");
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
  }, []);

  const handleFile = useCallback((f: File | undefined) => {
    if (!f) return;
    if (!f.type.startsWith("video/") && !/\.(mp4|mov|mkv|webm)$/i.test(f.name)) {
      setError("Please select a video file (MP4, MOV, MKV, or WEBM).");
      return;
    }
    setError(null);
    setFile(f);
  }, []);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!file) {
      setError("Drop a talking-head or podcast video first.");
      return;
    }
    setSubmitting(true);
    setError(null);

    try {
      const form = new FormData();
      form.append("video", file);
      if (refFile) form.append("referenceVideo", refFile);
      if (!refFile && customStyleId) form.append("customStyleId", customStyleId);
      form.append("prompt", prompt);
      form.append("presetId", presetId);
      form.append("language", language);
      form.append("clipCount", String(clipCount));

      const res = await fetch("/api/jobs", { method: "POST", body: form });
      const data = (await res.json()) as { id?: string; error?: string };
      if (!res.ok || !data.id) {
        throw new Error(data.error ?? "Upload failed");
      }
      router.push(`/jobs/${data.id}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong");
      setSubmitting(false);
    }
  }

  function copyNpm() {
    void navigator.clipboard.writeText("npx lexic-ai studio");
    setCopiedNpm(true);
    setTimeout(() => setCopiedNpm(false), 1800);
  }

  return (
    <div className="space-y-12">
      <form onSubmit={onSubmit} className="clay-card p-6 sm:p-8 space-y-7">
        <div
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
          onClick={() => inputRef.current?.click()}
          role="button"
          tabIndex={0}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === " ") inputRef.current?.click();
          }}
          className={`clay-inset cursor-pointer px-6 py-10 text-center transition-all ${
            dragging ? "ring-2 ring-clay-accent bg-violet-50/70" : ""
          }`}
        >
          <input
            ref={inputRef}
            type="file"
            accept="video/*,.mp4,.mov,.mkv,.webm"
            className="hidden"
            onChange={(e) => handleFile(e.target.files?.[0])}
          />
          <div className="mx-auto mb-3 flex h-14 w-14 items-center justify-center rounded-2xl bg-white/80 shadow-md">
            {file ? (
              <Film className="h-7 w-7 text-clay-accent" />
            ) : (
              <UploadCloud className="h-7 w-7 text-clay-accent" />
            )}
          </div>
          {file ? (
            <>
              <p className="text-base font-bold text-clay-ink">{file.name}</p>
              <p className="mt-1 text-sm text-clay-muted">
                {(file.size / (1024 * 1024)).toFixed(1)} MB · Click to replace
              </p>
            </>
          ) : (
            <>
              <p className="text-base font-bold text-clay-ink">
                Drop your podcast, interview, or talking-head video
              </p>
              <p className="mt-1 text-sm text-clay-muted">
                MP4, MOV, MKV or WEBM · Zero manual editing needed
              </p>
            </>
          )}
        </div>

        <div className="space-y-3">
          <div className="flex items-center justify-between gap-3">
            <label
              htmlFor="lexic-command"
              className="flex items-center gap-2 text-sm font-bold text-clay-ink"
            >
              <Wand2 className="h-4 w-4 text-clay-accent" />
              Give Lexic a command (type or speak)
            </label>
            <VoiceCommandButton
              onTranscript={(text) =>
                setPrompt((prev) => (prev ? `${prev} ${text}` : text))
              }
              onError={(msg) => setError(msg)}
              disabled={submitting}
            />
          </div>
          <textarea
            id="lexic-command"
            rows={2}
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            placeholder="e.g., Find 3 strongest 40s hooks, bold yellow captions, punchy zoom on key numbers…"
            className="clay-inset w-full resize-none border-0 bg-transparent px-5 py-4 text-sm text-clay-ink placeholder:text-clay-muted/75 focus:outline-none focus:ring-2 focus:ring-clay-accent/50"
          />
          <div className="flex flex-wrap gap-2">
            {SAMPLE_COMMANDS.map((cmd) => (
              <button
                key={cmd}
                type="button"
                onClick={() => setPrompt(cmd)}
                className="clay-pill px-3.5 py-1.5 text-xs font-semibold text-clay-muted hover:text-clay-ink"
              >
                {cmd}
              </button>
            ))}
          </div>
        </div>

        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-sm font-bold text-clay-ink">
              Choose a style — or match a reference video
            </p>
            <div className="flex items-center gap-2">
              <input
                ref={refInputRef}
                type="file"
                accept="video/*,.mp4,.mov,.mkv,.webm"
                className="hidden"
                onChange={(e) => {
                  const chosen = e.target.files?.[0];
                  if (chosen) {
                    setRefFile(chosen);
                    setCustomStyleId("");
                  }
                }}
              />
              {refFile ? (
                <span className="clay-preset-active inline-flex items-center gap-2 rounded-full px-3.5 py-1.5 text-xs font-bold text-clay-accentDark">
                  <Clapperboard className="h-3.5 w-3.5" />
                  <span className="max-w-[160px] truncate">{refFile.name}</span>
                  <button
                    type="button"
                    onClick={() => setRefFile(null)}
                    aria-label="Remove reference video"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </span>
              ) : (
                <button
                  type="button"
                  onClick={() => refInputRef.current?.click()}
                  className="clay-pill inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-bold text-clay-accent"
                >
                  <Clapperboard className="h-3.5 w-3.5" />
                  Add Reference Video
                </button>
              )}
            </div>
          </div>

          <div className={`grid gap-3 sm:grid-cols-3 ${refFile ? "opacity-55" : ""}`}>
            {PRESET_LIST.map((preset) => {
              const active = !refFile && !customStyleId && preset.id === presetId;
              return (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => {
                    setRefFile(null);
                    setCustomStyleId("");
                    setPresetId(preset.id as PresetId);
                  }}
                  className={`rounded-[22px] p-4 text-left transition-all ${
                    active ? "clay-preset-active" : "clay-card hover:-translate-y-0.5"
                  }`}
                >
                  <div className="mb-2 flex items-center justify-between">
                    <span className="text-sm font-extrabold text-clay-ink">
                      {preset.name}
                    </span>
                    <span
                      className="h-4 w-4 rounded-full shadow-inner"
                      style={{ backgroundColor: preset.captions.colors.active }}
                    />
                  </div>
                  <p className="text-xs leading-relaxed text-clay-muted">
                    {preset.tagline}
                  </p>
                </button>
              );
            })}
          </div>

          {savedStyles.length > 0 && (
            <div className="flex flex-wrap items-center gap-2 pt-1">
              <span className="text-[11px] font-bold text-clay-muted">
                Saved reference styles:
              </span>
              {savedStyles.map((style) => {
                const active = !refFile && customStyleId === style.id;
                return (
                  <button
                    key={style.id}
                    type="button"
                    onClick={() => {
                      setRefFile(null);
                      setCustomStyleId(style.id);
                    }}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold transition-all ${
                      active
                        ? "clay-preset-active rounded-full text-clay-accentDark"
                        : "clay-pill text-clay-muted hover:text-clay-ink"
                    }`}
                  >
                    <span
                      className="h-2.5 w-2.5 rounded-full"
                      style={{ backgroundColor: style.captions.colors.active }}
                    />
                    {style.name}
                  </button>
                );
              })}
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-4 pt-1">
          <div className="flex flex-wrap items-center gap-2.5">
            {(["auto", "en", "hi", "hinglish"] as LanguageMode[]).map((lang) => (
              <button
                key={lang}
                type="button"
                onClick={() => setLanguage(lang)}
                className={`px-3.5 py-2 text-xs font-bold capitalize transition-all ${
                  language === lang
                    ? "clay-preset-active rounded-full text-clay-accentDark"
                    : "clay-pill text-clay-muted"
                }`}
              >
                {lang === "auto"
                  ? "Auto Lang"
                  : lang === "en"
                    ? "English"
                    : lang === "hi"
                      ? "Hindi"
                      : "Hinglish"}
              </button>
            ))}

            <div className="clay-pill flex items-center gap-2 px-3.5 py-1.5 text-xs font-bold text-clay-muted">
              <span>Clips</span>
              <select
                value={clipCount}
                onChange={(e) => setClipCount(Number(e.target.value))}
                className="bg-transparent font-extrabold text-clay-ink focus:outline-none"
              >
                {[1, 2, 3, 4, 5].map((n) => (
                  <option key={n} value={n}>
                    {n}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="clay-btn-primary inline-flex items-center gap-2 px-8 py-3.5 text-sm font-extrabold disabled:opacity-60"
          >
            <Sparkles className="h-4 w-4" />
            {submitting ? "Uploading…" : "Create Shorts"}
          </button>
        </div>

        {error && (
          <p className="rounded-2xl bg-rose-100/90 px-4 py-3 text-sm font-semibold text-rose-700">
            {error}
          </p>
        )}
      </form>

      <section id="how-it-works" className="grid gap-5 sm:grid-cols-3">
        {[
          {
            step: "01",
            title: "Drop raw speech video",
            body: "Built purely for podcasts, interviews, tutorials & talking heads — English, Hindi, or Hinglish.",
          },
          {
            step: "02",
            title: "Direct by command",
            body: "No confusing timelines. Lexic auto-cuts 30–60s hooks, zooms, filters, and animated captions.",
          },
          {
            step: "03",
            title: "Approve & download",
            body: "Preview live, tweak with one sentence, approve what you love, and export crisp 9:16 MP4s.",
          },
        ].map((item) => (
          <div key={item.step} className="clay-card p-6">
            <span className="clay-badge-amber inline-block px-3 py-1 text-xs font-extrabold">
              {item.step}
            </span>
            <h3 className="mt-4 text-base font-extrabold text-clay-ink">
              {item.title}
            </h3>
            <p className="mt-2 text-sm leading-relaxed text-clay-muted">
              {item.body}
            </p>
          </div>
        ))}
      </section>

      <section id="npm" className="clay-card flex flex-wrap items-center justify-between gap-4 p-6">
        <div className="flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-violet-100 text-clay-accent">
            <Terminal className="h-5 w-5" />
          </div>
          <div>
            <p className="text-sm font-extrabold text-clay-ink">
              Run Lexic from npm on your own machine
            </p>
            <p className="text-xs text-clay-muted">
              Free AI adapters: Gemini · Groq · Grok/OpenRouter · Ollama
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={copyNpm}
          className="clay-inset inline-flex items-center gap-3 px-4 py-2.5 font-mono text-xs font-bold text-clay-ink"
        >
          <span>npx lexic-ai studio</span>
          {copiedNpm ? (
            <Check className="h-4 w-4 text-emerald-600" />
          ) : (
            <Copy className="h-4 w-4 text-clay-muted" />
          )}
        </button>
      </section>
    </div>
  );
}
