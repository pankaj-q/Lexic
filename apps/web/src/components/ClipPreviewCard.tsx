"use client";

import { useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { Player } from "@remotion/player";
import type { ClipEDL } from "@lexic/schema";
import { ShortClip } from "@lexic/remotion";
import {
  Check,
  Download,
  ExternalLink,
  Instagram,
  Loader2,
  RotateCcw,
  Send,
  Trash2,
} from "lucide-react";
import { buildByokHeaders } from "@/lib/byokClient";
import { playUiSound } from "@/lib/sounds";
import { CLAY_SPRING } from "./ClayMotion";
import { VoiceCommandButton } from "./VoiceCommandButton";

interface ClipPreviewCardProps {
  jobId: string;
  clip: ClipEDL;
  instagramConfigured: boolean;
  onUpdated: (clip: ClipEDL) => void;
}

export function ClipPreviewCard({
  jobId,
  clip,
  instagramConfigured,
  onUpdated,
}: ClipPreviewCardProps) {
  const [command, setCommand] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  const fps = clip.blueprint.resolution.fps || 30;
  const durationInFrames = Math.max(fps, Math.ceil((clip.durationMs / 1000) * fps));
  const startFromFrame = Math.max(
    0,
    Math.floor(((clip.segments[0]?.sourceStartMs ?? 0) / 1000) * fps),
  );

  async function sendCommand(e: React.FormEvent) {
    e.preventDefault();
    if (!command.trim()) return;
    playUiSound("submit");
    setBusy("command");
    setFeedback(null);
    try {
      const res = await fetch(
        `/api/jobs/${jobId}/clips/${clip.clipId}/command`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json", ...buildByokHeaders() },
          body: JSON.stringify({ command: command.trim() }),
        },
      );
      const data = (await res.json()) as {
        clip?: ClipEDL;
        patch?: { summary?: string };
        error?: string;
      };
      if (!res.ok || !data.clip) {
        throw new Error(data.error ?? "Command failed");
      }
      playUiSound("toggle");
      onUpdated(data.clip);
      setCommand("");
      setFeedback(data.patch?.summary ?? "Preview updated.");
    } catch (err) {
      playUiSound("error");
      setFeedback(err instanceof Error ? err.message : "Failed");
    } finally {
      setBusy(null);
    }
  }

  async function handleUndo() {
    playUiSound("discard");
    setBusy("undo");
    setFeedback(null);
    try {
      const res = await fetch(`/api/jobs/${jobId}/clips/${clip.clipId}/undo`, {
        method: "POST",
      });
      const data = (await res.json()) as { clip?: ClipEDL };
      if (data.clip) {
        onUpdated(data.clip);
        setFeedback("Reverted last change.");
      }
    } finally {
      setBusy(null);
    }
  }

  async function updateStatus(status: "approved" | "discarded" | "needs_review") {
    playUiSound(
      status === "approved"
        ? "approve"
        : status === "discarded"
          ? "discard"
          : "toggle",
    );
    setBusy(status);
    try {
      const res = await fetch(
        `/api/jobs/${jobId}/clips/${clip.clipId}/status`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ status }),
        },
      );
      const data = (await res.json()) as { clip?: ClipEDL };
      if (data.clip) onUpdated(data.clip);
    } finally {
      setBusy(null);
    }
  }

  async function handleRenderAndDownload() {
    // Instant re-download if this clip version is already rendered!
    if (clip.status === "rendered" && clip.renderedVideoUrl) {
      playUiSound("approve");
      setFeedback("Downloading saved MP4…");
      window.location.href = clip.renderedVideoUrl;
      return;
    }
    playUiSound("submit");
    setBusy("render");
    setFeedback("Rendering full edit (captions, zoom, SFX & visuals)…");
    try {
      const res = await fetch(
        `/api/jobs/${jobId}/clips/${clip.clipId}/render`,
        { method: "POST" },
      );
      const data = (await res.json()) as {
        clip?: ClipEDL;
        engine?: string;
        warning?: string;
        error?: string;
      };
      if (!res.ok || !data.clip) {
        throw new Error(data.error ?? "Render failed");
      }
      playUiSound(data.warning ? "error" : "approve");
      onUpdated(data.clip);
      setFeedback(data.warning ?? "Rendered full edit — downloading…");
      window.location.href = `/api/jobs/${jobId}/clips/${clip.clipId}/download`;
    } catch (err) {
      playUiSound("error");
      setFeedback(err instanceof Error ? err.message : "Render failed");
    } finally {
      setBusy(null);
    }
  }

  async function handlePublishInstagram() {
    if (!instagramConfigured) {
      playUiSound("click");
      setFeedback(
        "Set INSTAGRAM_USER_ID, INSTAGRAM_ACCESS_TOKEN, and HTTPS PUBLIC_BASE_URL in env.",
      );
      return;
    }
    playUiSound("submit");
    setBusy("instagram");
    setFeedback(null);
    try {
      const res = await fetch(
        `/api/jobs/${jobId}/clips/${clip.clipId}/publish`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({}),
        },
      );
      const data = (await res.json()) as {
        clip?: ClipEDL;
        result?: { message?: string };
        error?: string;
      };
      if (!res.ok || !data.clip) {
        throw new Error(data.error ?? "Instagram publish failed");
      }
      playUiSound("approve");
      onUpdated(data.clip);
      setFeedback(data.result?.message ?? "Published to Instagram Reels.");
    } catch (err) {
      playUiSound("error");
      setFeedback(err instanceof Error ? err.message : "Publish failed");
    } finally {
      setBusy(null);
    }
  }

  if (clip.status === "discarded") {
    return (
      <motion.div
        layout
        initial={{ opacity: 0.9, scale: 0.98 }}
        animate={{ opacity: 0.78, scale: 1 }}
        className="clay-white flex items-center justify-between gap-3 rounded-[24px] p-4"
      >
        <div className="min-w-0">
          <p className="truncate text-sm font-extrabold text-[#68668a] line-through">
            {clip.title}
          </p>
          <p className="text-[11px] font-semibold text-[#8e8ca8]">Discarded</p>
        </div>
        <motion.button
          type="button"
          whileTap={{ scale: 0.95 }}
          onClick={() => updateStatus("needs_review")}
          className="clay-sky shrink-0 rounded-full px-4 py-2 text-xs font-extrabold"
        >
          Restore
        </motion.button>
      </motion.div>
    );
  }

  const isApproved = clip.status === "approved" || clip.status === "rendered";

  return (
    <motion.article
      layout
      initial={{ opacity: 0, y: 16 }}
      animate={{ opacity: 1, y: 0 }}
      transition={CLAY_SPRING}
      className="clay-white flex flex-col gap-4 rounded-[32px] p-4 sm:p-5"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="text-[15px] font-extrabold leading-snug text-[#25234a]">
            {clip.title}
          </h3>
          <p className="mt-1 line-clamp-2 text-xs font-medium leading-relaxed text-[#68668a]">
            {clip.hookReason}
          </p>
        </div>
        <span className="clay-butter shrink-0 rounded-full px-3 py-1 font-mono text-xs font-extrabold">
          {clip.scores.hook.toFixed(1)}
        </span>
      </div>

      <div
        onClick={() => playUiSound("click")}
        className="overflow-hidden rounded-[24px] bg-[#1a1a2e] shadow-[inset_0_4px_12px_rgba(0,0,0,0.3)]"
      >
        <Player
          component={ShortClip as unknown as React.FC<Record<string, unknown>>}
          inputProps={{
            clip,
            videoSrc: clip.previewVideoUrl ?? "",
            useOffthread: false,
            startFromFrame,
          }}
          durationInFrames={durationInFrames}
          compositionWidth={1080}
          compositionHeight={1920}
          fps={fps}
          controls
          loop
          style={{ width: "100%", aspectRatio: "9 / 16" }}
        />
      </div>

      <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-extrabold">
        <span className="clay-sky inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 font-mono">
          {(clip.durationMs / 1000).toFixed(1)}s
        </span>
        <span className="clay-lavender rounded-full px-2.5 py-1">
          {clip.blueprint.name}
        </span>
        <span className="clay-butter rounded-full px-2.5 py-1 uppercase">
          {clip.language}
        </span>
        <span className="clay-white rounded-full px-2.5 py-1">
          {clip.zoomEvents.length} zoom{clip.zoomEvents.length === 1 ? "" : "s"}
        </span>
        {clip.silenceTightened && (
          <span className="clay-mint inline-flex items-center gap-1 rounded-full px-2.5 py-1">
            <span className="clay-orb-mint h-2 w-2 rounded-full" />
            Tightened
          </span>
        )}
      </div>

      <form onSubmit={sendCommand} className="flex items-center gap-1.5">
        <input
          type="text"
          value={command}
          onChange={(e) => setCommand(e.target.value)}
          onFocus={() => playUiSound("click")}
          placeholder="Change with a command…"
          className="clay-peach h-10 min-w-0 flex-1 rounded-full px-4 text-xs font-bold text-[#25234a] placeholder:text-[#7c6157] focus:outline-none"
        />
        <VoiceCommandButton
          compact
          disabled={busy !== null}
          onTranscript={(text) =>
            setCommand((prev) => (prev ? `${prev} ${text}` : text))
          }
          onError={(msg) => setFeedback(msg)}
        />
        <motion.button
          type="submit"
          disabled={busy !== null || !command.trim()}
          whileTap={{ scale: 0.92 }}
          className="clay-coral flex h-10 w-10 shrink-0 items-center justify-center rounded-[14px] disabled:opacity-45"
          title="Apply command"
          aria-label="Apply command"
        >
          {busy === "command" ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <Send className="h-4 w-4" />
          )}
        </motion.button>
        <motion.button
          type="button"
          onClick={handleUndo}
          disabled={busy !== null || clip.version <= 1}
          whileTap={{ scale: 0.92 }}
          className="clay-white flex h-10 w-10 shrink-0 items-center justify-center rounded-[14px] text-[#25234a] disabled:opacity-40"
          title="Undo"
          aria-label="Undo last change"
        >
          <RotateCcw className="h-4 w-4" />
        </motion.button>
      </form>

      <AnimatePresence>
        {feedback && (
          <motion.p
            initial={{ opacity: 0, y: 4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4 }}
            className="clay-butter rounded-2xl px-3.5 py-2 text-[11px] font-extrabold"
          >
            {feedback}
          </motion.p>
        )}
      </AnimatePresence>

      <div className="flex items-center gap-2 pt-0.5">
        <motion.button
          type="button"
          whileTap={{ scale: 0.95 }}
          onClick={() => updateStatus(isApproved ? "needs_review" : "approved")}
          disabled={busy !== null}
          className={`inline-flex h-11 flex-1 items-center justify-center gap-1.5 rounded-full px-3 text-xs font-extrabold ${
            isApproved ? "clay-coral" : "clay-white"
          }`}
        >
          <Check className="h-4 w-4" />
          {isApproved ? "Approved" : "Approve"}
        </motion.button>

        <motion.button
          type="button"
          whileTap={{ scale: 0.95 }}
          onClick={handleRenderAndDownload}
          disabled={busy !== null}
          className="clay-mint inline-flex h-11 flex-1 items-center justify-center gap-1.5 rounded-full px-3 text-xs font-extrabold disabled:opacity-60"
        >
          {busy === "render" ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <Download className="h-4 w-4" />
          )}
          {busy === "render" ? "Saving…" : "Download"}
        </motion.button>

        <motion.button
          type="button"
          whileTap={{ scale: 0.92 }}
          onClick={() => updateStatus("discarded")}
          disabled={busy !== null}
          className="clay-pink flex h-11 w-11 shrink-0 items-center justify-center rounded-[15px]"
          title="Discard clip"
          aria-label="Discard clip"
        >
          <Trash2 className="h-4 w-4" />
        </motion.button>
      </div>

      {clip.instagramPermalink && clip.instagramPermalink.startsWith("https://") ? (
        <a
          href={clip.instagramPermalink}
          target="_blank"
          rel="noopener noreferrer"
          onClick={() => playUiSound("click")}
          className="clay-mint flex h-10 w-full items-center justify-center gap-1.5 rounded-full text-xs font-extrabold"
        >
          <Instagram className="h-3.5 w-3.5" />
          View on Instagram
          <ExternalLink className="h-3 w-3" />
        </a>
      ) : (
        <motion.button
          type="button"
          whileTap={{ scale: 0.97 }}
          onClick={handlePublishInstagram}
          disabled={busy !== null}
          className="clay-lavender flex h-10 w-full items-center justify-center gap-1.5 rounded-full text-xs font-extrabold disabled:opacity-60"
        >
          {busy === "instagram" ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <Instagram className="h-3.5 w-3.5" />
          )}
          {busy === "instagram"
            ? "Publishing…"
            : instagramConfigured
              ? "Post to Instagram Reels"
              : "Instagram Reels (setup needed)"}
        </motion.button>
      )}
    </motion.article>
  );
}
