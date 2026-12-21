"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { AnimatePresence, motion } from "framer-motion";
import type { ClipEDL, JobRecord } from "@lexic/schema";
import { ArrowLeft, Loader2 } from "lucide-react";
import { playUiSound } from "@/lib/sounds";
import { CLAY_SPRING } from "./ClayMotion";
import { ClipPreviewCard } from "./ClipPreviewCard";
import { SoundToggle } from "./SoundToggle";

const STAGES: Array<{ key: JobRecord["stage"]; label: string }> = [
  { key: "ingesting", label: "Preparing video" },
  { key: "transcribing", label: "Transcribing speech" },
  { key: "directing", label: "Finding hooks, zooms & captions" },
  { key: "ready", label: "Ready for approval" },
];

export function JobReviewClient({ jobId }: { jobId: string }) {
  const [job, setJob] = useState<JobRecord | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [instagramConfigured, setInstagramConfigured] = useState(false);
  const announcedStageRef = useRef<string | null>(null);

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
        if (announcedStageRef.current !== data.job.stage) {
          if (data.job.stage === "ready" && announcedStageRef.current !== null) {
            playUiSound("ready");
          } else if (data.job.stage === "failed" && announcedStageRef.current !== null) {
            playUiSound("error");
          }
          announcedStageRef.current = data.job.stage;
        }
        if (data.job.stage !== "ready" && data.job.stage !== "failed") {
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
    <main className="mx-auto max-w-6xl px-4 pb-24 pt-6 sm:px-8 sm:pt-8">
      <header className="mb-8 flex flex-wrap items-center justify-between gap-3 sm:mb-10">
        <div className="flex min-w-0 items-center gap-3">
          <Link
            href="/"
            onClick={() => playUiSound("click")}
            className="clay-white flex h-11 w-11 shrink-0 items-center justify-center rounded-[16px] text-[#25234a] transition-transform hover:-translate-y-0.5"
            aria-label="Back to studio"
          >
            <ArrowLeft className="h-5 w-5" />
          </Link>
          <div className="min-w-0">
            <h1 className="truncate text-lg font-extrabold tracking-[-0.02em] text-[#25234a]">
              {job?.sourceFileName ?? "Review Studio"}
            </h1>
            {job?.prompt && (
              <p className="truncate text-xs font-semibold text-[#68668a]">
                “{job.prompt}”
              </p>
            )}
            {job?.styleName && (
              <span className="clay-butter mt-1 inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-extrabold">
                <span className="clay-orb-butter h-2 w-2 rounded-full" />
                {job.styleName}
              </span>
            )}
          </div>
        </div>

        <div className="flex items-center gap-2">
          {job?.stage === "ready" && (
            <span className="clay-mint inline-flex h-11 items-center gap-2 rounded-full px-4 text-xs font-extrabold">
              <span className="clay-orb-mint h-2.5 w-2.5 rounded-full" />
              {approvedCount} / {job.clips.length} Approved
            </span>
          )}
          <SoundToggle />
        </div>
      </header>

      {error && (
        <div className="clay-pink mx-auto max-w-lg rounded-[32px] p-8 text-center">
          <p className="text-sm font-extrabold">{error}</p>
          <Link
            href="/"
            onClick={() => playUiSound("click")}
            className="clay-coral mt-5 inline-flex h-11 items-center rounded-full px-7 text-xs font-extrabold"
          >
            Back to Studio
          </Link>
        </div>
      )}

      {!error && (!job || (job.stage !== "ready" && job.stage !== "failed")) && (
        <motion.section
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={CLAY_SPRING}
          className="clay-lavender mx-auto max-w-md rounded-[36px] p-7 text-center sm:p-8"
        >
          <div className="clay-white mx-auto mb-5 flex h-14 w-14 items-center justify-center rounded-full text-[#271f54]">
            <Loader2 className="h-6 w-6 animate-spin" />
          </div>
          <h2 className="text-xl font-extrabold text-[#271f54]">
            Preparing your shorts
          </h2>
          <p className="mt-1.5 text-xs font-semibold text-[#473c82]">
            {job?.message ?? "Starting Lexic pipeline…"}
          </p>

          <div className="clay-white mt-6 h-4 overflow-hidden rounded-full p-1">
            <div
              className="clay-mint h-full rounded-full transition-all duration-500"
              style={{ width: `${Math.max(12, job?.progress ?? 12)}%` }}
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
                  className={`flex items-center gap-3 rounded-full px-4 py-2.5 text-xs font-extrabold ${
                    done
                      ? "clay-mint"
                      : active
                        ? "clay-butter"
                        : "clay-white opacity-75"
                  }`}
                >
                  <span
                    className={`h-2.5 w-2.5 rounded-full ${
                      done
                        ? "clay-orb-mint"
                        : active
                          ? "clay-orb-butter"
                          : "bg-[#dcdcef]"
                    }`}
                  />
                  <span>
                    0{idx + 1}. {st.label}
                  </span>
                </li>
              );
            })}
          </ul>
        </motion.section>
      )}

      {job?.stage === "failed" && (
        <div className="clay-pink mx-auto max-w-md rounded-[36px] p-8 text-center">
          <h2 className="text-lg font-extrabold">Processing failed</h2>
          <p className="mt-2 text-xs font-semibold leading-relaxed">{job.error}</p>
          <Link
            href="/"
            onClick={() => playUiSound("click")}
            className="clay-coral mt-6 inline-flex h-11 items-center rounded-full px-7 text-xs font-extrabold"
          >
            Try Again
          </Link>
        </div>
      )}

      <AnimatePresence mode="wait">
        {job?.stage === "ready" && (
          <motion.section
            key="ready-grid"
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.35 }}
            className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3"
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
