"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import type { ClipEDL, JobRecord } from "@lexic/schema";
import { AnimatePresence, motion } from "framer-motion";
import { ArrowLeft, CheckCircle2, Loader2, Sparkles } from "lucide-react";
import { playUiSound } from "@/lib/sounds";
import { ClipPreviewCard } from "./ClipPreviewCard";
import { SoundToggle } from "./SoundToggle";

const STAGES: Array<{ key: JobRecord["stage"]; label: string }> = [
  { key: "ingesting", label: "Preparing video" },
  { key: "transcribing", label: "Transcribing speech (English / Hindi / Hinglish)" },
  { key: "directing", label: "Finding best hooks, zooms & captions" },
  { key: "ready", label: "Ready for your approval" },
];

export function JobReviewClient({ jobId }: { jobId: string }) {
  const [job, setJob] = useState<JobRecord | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [instagramConfigured, setInstagramConfigured] = useState(false);

  useEffect(() => {
    void fetch("/api/integrations/instagram")
      .then((r) => r.json())
      .then((d: { configured?: boolean }) => {
        setInstagramConfigured(Boolean(d.configured));
      })
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    let active = true;
    let timer: ReturnType<typeof setTimeout> | undefined;

    async function poll() {
      try {
        const res = await fetch(`/api/jobs/${jobId}`, { cache: "no-store" });
        const data = (await res.json()) as { job?: JobRecord; error?: string };
        if (!active) return;
        if (!res.ok || !data.job) {
          setError(data.error ?? "Job not found");
          return;
        }
        setJob(data.job);
        if (
          data.job.stage !== "ready" &&
          data.job.stage !== "failed"
        ) {
          timer = setTimeout(poll, 1600);
        }
      } catch (err) {
        if (active) setError(err instanceof Error ? err.message : "Network error");
      }
    }

    void poll();
    return () => {
      active = false;
      if (timer) clearTimeout(timer);
    };
  }, [jobId]);

  function handleClipUpdated(updated: ClipEDL) {
    setJob((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        clips: prev.clips.map((c) => (c.clipId === updated.clipId ? updated : c)),
      };
    });
  }

  const approvedCount =
    job?.clips.filter((c) => c.status === "approved" || c.status === "rendered")
      .length ?? 0;

  return (
    <main className="mx-auto max-w-6xl px-5 pb-20 pt-8 sm:px-8">
      <header className="mb-8 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <Link
            href="/"
            onClick={() => playUiSound("click")}
            className="clay-pill flex h-10 w-10 items-center justify-center text-clay-ink"
          >
            <ArrowLeft className="h-4 w-4" />
          </Link>
          <div>
            <div className="flex items-center gap-2">
              <Sparkles className="h-4 w-4 text-clay-accent" />
              <h1 className="text-lg font-extrabold text-clay-ink">
                {job?.sourceFileName ?? "Lexic Review Studio"}
              </h1>
            </div>
            {job?.prompt && (
              <p className="text-xs text-clay-muted">“{job.prompt}”</p>
            )}
            {job?.styleName && (
              <p className="mt-0.5 text-[11px] font-bold text-clay-accentDark">
                Matched Style: {job.styleName}
                {job.referenceFileName ? ` (${job.referenceFileName})` : ""}
              </p>
            )}
          </div>
        </div>

        <div className="flex items-center gap-2">
          {job?.stage === "ready" && (
            <div className="clay-pill inline-flex items-center gap-2 px-4 py-2 text-xs font-extrabold text-clay-ink">
              <CheckCircle2 className="h-4 w-4 text-emerald-500" />
              <span>
                {approvedCount} / {job.clips.length} Approved
              </span>
            </div>
          )}
          <SoundToggle />
        </div>
      </header>

      {error && (
        <div className="clay-card p-6 text-center">
          <p className="text-sm font-bold text-rose-600">{error}</p>
          <Link
            href="/"
            className="clay-btn-primary mt-4 inline-block px-6 py-2.5 text-xs font-extrabold"
          >
            Back to Upload
          </Link>
        </div>
      )}

      {!error && (!job || (job.stage !== "ready" && job.stage !== "failed")) && (
        <section className="clay-card mx-auto max-w-xl p-8 text-center">
          <div className="mx-auto mb-5 flex h-16 w-16 items-center justify-center rounded-3xl bg-violet-100 text-clay-accent">
            <Loader2 className="h-8 w-8 animate-spin" />
          </div>
          <h2 className="text-xl font-extrabold text-clay-ink">
            Editing your shorts automatically…
          </h2>
          <p className="mt-2 text-sm text-clay-muted">
            {job?.message ?? "Starting Lexic pipeline…"}
          </p>

          <div className="clay-inset mt-6 h-4 overflow-hidden p-1">
            <div
              className="h-full rounded-full bg-gradient-to-r from-violet-500 to-emerald-400 transition-all duration-500"
              style={{ width: `${Math.max(8, job?.progress ?? 8)}%` }}
            />
          </div>

          <ul className="mt-6 space-y-2.5 text-left">
            {STAGES.map((st, idx) => {
              const order = ["queued", "ingesting", "transcribing", "directing", "guardrails", "ready"];
              const curIdx = order.indexOf(job?.stage ?? "queued");
              const stIdx = order.indexOf(st.key);
              const done = curIdx > stIdx || job?.stage === "ready";
              const active = curIdx === stIdx || (st.key === "directing" && job?.stage === "guardrails");
              return (
                <li
                  key={st.key}
                  className={`flex items-center gap-3 rounded-2xl px-4 py-2.5 text-xs font-bold ${
                    done
                      ? "bg-emerald-50 text-emerald-700"
                      : active
                        ? "bg-violet-50 text-clay-accentDark"
                        : "text-clay-muted"
                  }`}
                >
                  <span className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-white text-[10px] shadow-sm">
                    {idx + 1}
                  </span>
                  {st.label}
                </li>
              );
            })}
          </ul>
        </section>
      )}

      {job?.stage === "failed" && (
        <section className="clay-card mx-auto max-w-xl p-8 text-center">
          <h2 className="text-lg font-extrabold text-rose-600">
            Processing failed
          </h2>
          <p className="mt-2 text-sm text-clay-muted">{job.error}</p>
          <p className="mt-4 text-xs text-clay-muted">
            Tip: Make sure <code className="font-mono">GROQ_API_KEY</code> (or{" "}
            <code className="font-mono">ASR_PROVIDER=mlx-whisper</code> /{" "}
            <code className="font-mono">mock</code>) is configured in{" "}
            <code className="font-mono">.env</code>.
          </p>
          <Link
            href="/"
            className="clay-btn-primary mt-6 inline-block px-6 py-2.5 text-xs font-extrabold"
          >
            Try Another Video
          </Link>
        </section>
      )}

      <AnimatePresence mode="wait">
        {job?.stage === "ready" && (
          <motion.section
            key="ready-grid"
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.35 }}
            className="grid gap-6 md:grid-cols-2 lg:grid-cols-3"
          >
            {job.clips.map((clip) => (
              <ClipPreviewCard
                key={clip.clipId}
                jobId={job.id}
                clip={clip}
                instagramConfigured={instagramConfigured}
                onUpdated={handleClipUpdated}
              />
            ))}
          </motion.section>
        )}
      </AnimatePresence>
    </main>
  );
}
