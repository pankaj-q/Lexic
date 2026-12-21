"use client";

import { useState } from "react";
import { Player } from "@remotion/player";
import type { ClipEDL } from "@lexic/schema";
import { ShortClip } from "@lexic/remotion";
import {
  CheckCircle2,
  Download,
  ExternalLink,
  Instagram,
  Loader2,
  RotateCcw,
  Send,
  Trash2,
} from "lucide-react";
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
    setBusy("command");
    setFeedback(null);
    try {
      const res = await fetch(
        `/api/jobs/${jobId}/clips/${clip.clipId}/command`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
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
      onUpdated(data.clip);
      setCommand("");
      setFeedback(data.patch?.summary ?? "Updated preview.");
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : "Failed");
    } finally {
      setBusy(null);
    }
  }

  async function handleUndo() {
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
    setBusy("render");
    setFeedback(null);
    try {
      const res = await fetch(
        `/api/jobs/${jobId}/clips/${clip.clipId}/render`,
        { method: "POST" },
      );
      const data = (await res.json()) as {
        clip?: ClipEDL;
        engine?: string;
        error?: string;
      };
      if (!res.ok || !data.clip) {
        throw new Error(data.error ?? "Render failed");
      }
      onUpdated(data.clip);
      setFeedback(`Rendered (${data.engine}) — downloading…`);
      window.location.href = `/api/jobs/${jobId}/clips/${clip.clipId}/download`;
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : "Render failed");
    } finally {
      setBusy(null);
    }
  }

  async function handlePublishInstagram() {
    if (!instagramConfigured) {
      setFeedback(
        "Set INSTAGRAM_USER_ID, INSTAGRAM_ACCESS_TOKEN, and HTTPS PUBLIC_BASE_URL in .env (Creator/Business account required).",
      );
      return;
    }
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
      onUpdated(data.clip);
      setFeedback(data.result?.message ?? "Published to Instagram Reels.");
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : "Publish failed");
    } finally {
      setBusy(null);
    }
  }

  if (clip.status === "discarded") {
    return (
      <div className="clay-card flex items-center justify-between p-5 opacity-70">
        <div>
          <p className="text-sm font-bold text-clay-muted line-through">
            {clip.title}
          </p>
          <p className="text-xs text-clay-muted">Discarded</p>
        </div>
        <button
          type="button"
          onClick={() => updateStatus("needs_review")}
          className="clay-pill px-3.5 py-2 text-xs font-bold text-clay-ink"
        >
          Restore
        </button>
      </div>
    );
  }

  const isApproved = clip.status === "approved" || clip.status === "rendered";

  return (
    <article className="clay-card flex flex-col gap-4 p-5">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h3 className="text-base font-extrabold leading-snug text-clay-ink">
            {clip.title}
          </h3>
          <p className="mt-1 text-xs leading-relaxed text-clay-muted">
            {clip.hookReason}
          </p>
        </div>
        <span className="clay-badge-amber shrink-0 px-2.5 py-1 text-xs font-extrabold">
          {clip.scores.hook.toFixed(1)}
        </span>
      </div>

      <div className="overflow-hidden rounded-[22px] bg-[#0d0e17] shadow-inner">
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

      <div className="flex flex-wrap items-center gap-2 text-[11px] font-bold text-clay-muted">
        <span className="clay-pill px-3 py-1">
          {(clip.durationMs / 1000).toFixed(1)}s
        </span>
        <span className="clay-pill px-3 py-1">{clip.blueprint.name}</span>
        <span className="clay-pill px-3 py-1 uppercase">{clip.language}</span>
        <span className="clay-pill px-3 py-1">
          {clip.zoomEvents.length} zoom{clip.zoomEvents.length === 1 ? "" : "s"}
        </span>
        <span className="clay-pill px-3 py-1 capitalize">
          {clip.blueprint.camera.reframeMode.replace("-", " ")}
        </span>
        {clip.blueprint.audio.enableSfx && (
          <span className="clay-pill px-3 py-1">SFX</span>
        )}
        {clip.silenceTightened && (
          <span className="clay-pill px-3 py-1 text-emerald-700">Tightened</span>
        )}
      </div>

      <form onSubmit={sendCommand} className="flex items-center gap-2">
        <input
          type="text"
          value={command}
          onChange={(e) => setCommand(e.target.value)}
          placeholder="Type or speak a change… (split screen, remove silence, mute sfx)"
          className="clay-inset min-w-0 flex-1 border-0 bg-transparent px-4 py-2.5 text-xs font-medium text-clay-ink placeholder:text-clay-muted/75 focus:outline-none focus:ring-2 focus:ring-clay-accent/50"
        />
        <VoiceCommandButton
          compact
          disabled={busy !== null}
          onTranscript={(text) =>
            setCommand((prev) => (prev ? `${prev} ${text}` : text))
          }
          onError={(msg) => setFeedback(msg)}
        />
        <button
          type="submit"
          disabled={busy !== null || !command.trim()}
          className="clay-btn-primary flex h-9 w-9 shrink-0 items-center justify-center disabled:opacity-50"
          title="Apply command"
        >
          {busy === "command" ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <Send className="h-3.5 w-3.5" />
          )}
        </button>
        <button
          type="button"
          onClick={handleUndo}
          disabled={busy !== null || clip.version <= 1}
          className="clay-pill flex h-9 w-9 shrink-0 items-center justify-center text-clay-muted disabled:opacity-40"
          title="Undo last change"
        >
          <RotateCcw className="h-3.5 w-3.5" />
        </button>
      </form>

      {feedback && (
        <p className="rounded-xl bg-violet-50 px-3 py-2 text-xs font-semibold text-clay-accentDark">
          {feedback}
        </p>
      )}

      <div className="flex flex-wrap items-center gap-2 pt-1">
        <button
          type="button"
          onClick={() => updateStatus(isApproved ? "needs_review" : "approved")}
          disabled={busy !== null}
          className={`inline-flex flex-1 items-center justify-center gap-1.5 px-4 py-2.5 text-xs font-extrabold ${
            isApproved ? "clay-btn-mint" : "clay-pill text-clay-ink"
          }`}
        >
          <CheckCircle2 className="h-4 w-4" />
          {isApproved ? "Approved" : "Approve"}
        </button>

        <button
          type="button"
          onClick={handleRenderAndDownload}
          disabled={busy !== null}
          className="clay-btn-primary inline-flex flex-1 items-center justify-center gap-1.5 px-4 py-2.5 text-xs font-extrabold disabled:opacity-60"
        >
          {busy === "render" ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <Download className="h-4 w-4" />
          )}
          {busy === "render" ? "Rendering…" : "Download"}
        </button>

        <button
          type="button"
          onClick={() => updateStatus("discarded")}
          disabled={busy !== null}
          className="clay-btn-coral flex h-9 w-9 items-center justify-center"
          title="Discard clip"
        >
          <Trash2 className="h-4 w-4" />
        </button>
      </div>

      {clip.instagramPermalink && clip.instagramPermalink.startsWith("https://") ? (
        <a
          href={clip.instagramPermalink}
          target="_blank"
          rel="noopener noreferrer"
          className="clay-btn-mint flex w-full items-center justify-center gap-2 py-2 text-[11px] font-extrabold"
        >
          <Instagram className="h-3.5 w-3.5" />
          View Reel on Instagram
          <ExternalLink className="h-3 w-3" />
        </a>
      ) : (
        <button
          type="button"
          onClick={handlePublishInstagram}
          disabled={busy !== null}
          className={`clay-pill flex w-full items-center justify-center gap-2 py-2 text-[11px] font-bold transition-all disabled:opacity-60 ${
            instagramConfigured
              ? "text-pink-600 hover:text-pink-700"
              : "text-clay-muted"
          }`}
        >
          {busy === "instagram" ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <Instagram className="h-3.5 w-3.5" />
          )}
          {busy === "instagram"
            ? "Publishing Reel…"
            : instagramConfigured
              ? "Post to Instagram Reels"
              : "Connect Instagram Reels (setup needed)"}
        </button>
      )}
    </article>
  );
}
