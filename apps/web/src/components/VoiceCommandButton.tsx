"use client";

import { useRef, useState } from "react";
import { motion } from "framer-motion";
import { Loader2, Mic, Square } from "lucide-react";
import { buildByokHeaders } from "@/lib/byokClient";
import { playUiSound } from "@/lib/sounds";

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
      playUiSound("micStop");
      recorderRef.current?.stop();
      return;
    }

    if (typeof window === "undefined" || !navigator.mediaDevices?.getUserMedia) {
      playUiSound("error");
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
          const res = await fetch("/api/voice-command", {
            method: "POST",
            headers: buildByokHeaders(),
            body: form,
          });
          const data = (await res.json()) as { text?: string; error?: string };
          if (!res.ok || !data.text) {
            throw new Error(data.error ?? "Could not transcribe voice command.");
          }
          playUiSound("approve");
          onTranscript(data.text);
        } catch (err) {
          playUiSound("error");
          onError?.(err instanceof Error ? err.message : "Voice transcription failed.");
        } finally {
          setState("idle");
        }
      };

      recorder.start();
      playUiSound("micStart");
      setState("recording");
    } catch {
      playUiSound("error");
      onError?.("Microphone permission denied.");
      setState("idle");
    }
  }

  return (
    <motion.button
      type="button"
      onClick={toggleRecording}
      disabled={disabled || state === "transcribing"}
      whileHover={{ y: -1.5 }}
      whileTap={{ scale: 0.93 }}
      title={state === "recording" ? "Stop recording" : "Speak your command"}
      aria-label={state === "recording" ? "Stop recording" : "Speak command"}
      className={`inline-flex shrink-0 items-center justify-center transition-colors disabled:opacity-50 ${
        compact
          ? "h-10 w-10 rounded-[14px]"
          : "h-10 gap-2 rounded-full px-4 text-xs font-extrabold"
      } ${
        state === "recording"
          ? "clay-coral animate-pulse"
          : "clay-sky"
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
    </motion.button>
  );
}
