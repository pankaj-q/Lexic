"use client";

import { useRef, useState } from "react";
import { Loader2, Mic, Square } from "lucide-react";

interface VoiceCommandButtonProps {
  onTranscript: (text: string) => void;
  onError?: (msg: string) => void;
  disabled?: boolean;
  compact?: boolean;
}

export function VoiceCommandButton({
  onTranscript,
  onError,
  disabled,
  compact = false,
}: VoiceCommandButtonProps) {
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const [state, setState] = useState<"idle" | "recording" | "transcribing">("idle");

  async function toggleRecording() {
    if (state === "recording") {
      recorderRef.current?.stop();
      return;
    }

    if (typeof window === "undefined" || !navigator.mediaDevices?.getUserMedia) {
      onError?.("Voice recording is not supported in this browser.");
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const recorder = new MediaRecorder(stream);
      chunksRef.current = [];
      recorderRef.current = recorder;

      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) chunksRef.current.push(e.data);
      };

      recorder.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(chunksRef.current, { type: recorder.mimeType || "audio/webm" });
        setState("transcribing");

        try {
          const form = new FormData();
          form.append("audio", blob, "command.webm");
          const res = await fetch("/api/voice-command", { method: "POST", body: form });
          const data = (await res.json()) as { text?: string; error?: string };
          if (!res.ok || !data.text) {
            throw new Error(data.error ?? "Could not transcribe voice command.");
          }
          onTranscript(data.text);
        } catch (err) {
          onError?.(err instanceof Error ? err.message : "Voice transcription failed.");
        } finally {
          setState("idle");
        }
      };

      recorder.start();
      setState("recording");
    } catch {
      onError?.("Microphone permission denied.");
      setState("idle");
    }
  }

  return (
    <button
      type="button"
      onClick={toggleRecording}
      disabled={disabled || state === "transcribing"}
      title={
        state === "recording"
          ? "Stop recording voice command"
          : "Speak your command"
      }
      className={`inline-flex shrink-0 items-center justify-center transition-all disabled:opacity-50 ${
        compact ? "h-9 w-9 rounded-full" : "gap-1.5 px-3.5 py-2 text-xs font-bold rounded-full"
      } ${
        state === "recording"
          ? "clay-btn-coral animate-pulse"
          : "clay-pill text-clay-accent"
      }`}
    >
      {state === "transcribing" ? (
        <Loader2 className="h-4 w-4 animate-spin" />
      ) : state === "recording" ? (
        <Square className="h-3.5 w-3.5 fill-current" />
      ) : (
        <Mic className="h-4 w-4" />
      )}
      {!compact && (
        <span>
          {state === "recording"
            ? "Stop"
            : state === "transcribing"
              ? "Listening…"
              : "Speak"}
        </span>
      )}
    </button>
  );
}
