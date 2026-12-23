import fs from "node:fs/promises";
import path from "node:path";
import type { LanguageMode, TranscriptResult, TranscriptWord } from "@lexic/schema";
import type { LexicConfig } from "../config.js";
import { chunkAudioIfNeeded, extractAudioForAsr, runProcess } from "../ffmpeg.js";

function mapWhisperLang(mode: LanguageMode): string | undefined {
  if (mode === "en") return "en";
  if (mode === "hi") return "hi";
  return undefined;
}

function getWhisperModelForLanguage(mode: LanguageMode): string {
  const override = process.env.GROQ_ASR_MODEL?.trim();
  if (override) return override;
  // Full whisper-large-v3 is significantly more accurate on Hindi/Devanagari & code-switched Hinglish
  return mode === "hi" || mode === "hinglish"
    ? "whisper-large-v3"
    : "whisper-large-v3-turbo";
}

function getWhisperPromptForLanguage(mode: LanguageMode): string {
  if (mode === "hi") {
    return "यह एक हिंदी पॉडकास्ट और टॉकिंग-हेड वीडियो है। सभी हिंदी शब्द स्पष्ट देवनागरी लिपि में लिखें।";
  }
  if (mode === "hinglish") {
    return "Yeh ek Hinglish podcast hai jisme Hindi aur English mix hai. Roman script use karo, jaise: sach bataun toh 90% creators yahi galti karte hain.";
  }
  return "Clear podcast and talking-head interview with crisp punctuation, brands, and numbers.";
}

async function transcribeWithGroq(
  videoPath: string,
  workDir: string,
  apiKey: string,
  language: LanguageMode,
): Promise<TranscriptResult> {
  const audioPath = path.join(workDir, "asr_audio.mp3");
  await extractAudioForAsr(videoPath, audioPath);
  const chunks = await chunkAudioIfNeeded(audioPath, path.join(workDir, "asr_chunks"));

  const allWords: TranscriptWord[] = [];
  const fullTexts: string[] = [];
  let detectedLang = language === "hi" ? "hi" : "en";
  let totalDurationMs = 0;

  const whisperModel = getWhisperModelForLanguage(language);
  const promptHint = getWhisperPromptForLanguage(language);

  for (const chunk of chunks) {
    const buffer = await fs.readFile(chunk.path);
    const form = new FormData();
    form.append("file", new Blob([buffer], { type: "audio/mpeg" }), path.basename(chunk.path));
    form.append("model", whisperModel);
    form.append("response_format", "verbose_json");
    form.append("timestamp_granularities[]", "word");
    form.append("temperature", "0");
    form.append("prompt", promptHint);
    const langHint = mapWhisperLang(language);
    if (langHint) form.append("language", langHint);

    const res = await fetch("https://api.groq.com/openai/v1/audio/transcriptions", {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}` },
      signal: AbortSignal.timeout(90_000),
      body: form,
    });
    if (!res.ok) {
      throw new Error(`Groq Whisper API ${res.status}: ${await res.text()}`);
    }

    const data = (await res.json()) as {
      text?: string;
      language?: string;
      duration?: number;
      words?: Array<{ word?: string; start?: number; end?: number }>;
    };

    if (data.language) detectedLang = data.language;
    if (data.text) fullTexts.push(data.text.trim());
    const durMs = Math.round((data.duration ?? 0) * 1000);
    totalDurationMs = Math.max(totalDurationMs, chunk.offsetMs + durMs);

    for (const w of data.words ?? []) {
      const text = (w.word ?? "").trim();
      if (!text) continue;
      const startMs = Math.max(0, Math.round((w.start ?? 0) * 1000) + chunk.offsetMs);
      const endMs = Math.max(startMs + 80, Math.round((w.end ?? 0) * 1000) + chunk.offsetMs);
      allWords.push({ text, startMs, endMs });
    }
  }

  return {
    language: detectedLang,
    durationMs: totalDurationMs,
    text: fullTexts.join(" "),
    words: allWords,
    provider: `groq-whisper:${whisperModel}`,
  };
}

async function transcribeWithMlxSidecar(
  videoPath: string,
  workerUrl: string,
  language: LanguageMode,
  workerApiKey?: string,
): Promise<TranscriptResult> {
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (workerApiKey) headers["X-Worker-Key"] = workerApiKey;
  const res = await fetch(`${workerUrl.replace(/\/$/, "")}/transcribe`, {
    method: "POST",
    headers,
    signal: AbortSignal.timeout(90_000),
    body: JSON.stringify({
      video_path: videoPath,
      language: mapWhisperLang(language) ?? null,
    }),
  });
  if (!res.ok) {
    throw new Error(`MLX sidecar ${res.status}: ${await res.text()}`);
  }
  const data = (await res.json()) as {
    language: string;
    duration_ms: number;
    text: string;
    words: Array<{ text: string; start_ms: number; end_ms: number }>;
  };
  return {
    language: data.language,
    durationMs: data.duration_ms,
    text: data.text,
    words: data.words.map((w) => ({
      text: w.text,
      startMs: w.start_ms,
      endMs: w.end_ms,
    })),
    provider: "mlx-whisper:large-v3-turbo",
  };
}

async function transcribeWithWhisperCpp(
  videoPath: string,
  workDir: string,
  bin: string,
  modelPath: string | undefined,
  language: LanguageMode,
): Promise<TranscriptResult> {
  if (!modelPath) {
    throw new Error(
      "WHISPER_CPP_MODEL is not set. Download a ggml model or set ASR_PROVIDER=groq-whisper.",
    );
  }
  const wavPath = path.join(workDir, "asr_16k.wav");
  await runProcess("ffmpeg", [
    "-y",
    "-i",
    videoPath,
    "-vn",
    "-ac",
    "1",
    "-ar",
    "16000",
    wavPath,
  ]);
  const outPrefix = path.join(workDir, "whisper_out");
  const args = ["-m", modelPath, "-f", wavPath, "-ojf", "-of", outPrefix];
  const langHint = mapWhisperLang(language);
  if (langHint) args.push("-l", langHint);
  await runProcess(bin, args);

  const raw = JSON.parse(await fs.readFile(`${outPrefix}.json`, "utf8")) as {
    result?: { language?: string };
    transcription?: Array<{
      offsets?: { from?: number; to?: number };
      text?: string;
      tokens?: Array<{ text?: string; offsets?: { from?: number; to?: number } }>;
    }>;
  };

  const words: TranscriptWord[] = [];
  const texts: string[] = [];
  let maxMs = 0;

  for (const seg of raw.transcription ?? []) {
    if (seg.text) texts.push(seg.text.trim());
    for (const tok of seg.tokens ?? []) {
      const text = (tok.text ?? "").trim();
      if (!text || text.startsWith("[_")) continue;
      const startMs = Math.max(0, tok.offsets?.from ?? 0);
      const endMs = Math.max(startMs + 80, tok.offsets?.to ?? startMs + 120);
      maxMs = Math.max(maxMs, endMs);
      words.push({ text, startMs, endMs });
    }
  }

  return {
    language: raw.result?.language ?? "en",
    durationMs: maxMs,
    text: texts.join(" "),
    words,
    provider: "whisper-cpp",
  };
}

export function buildMockTranscript(durationMs: number, language: LanguageMode): TranscriptResult {
  const sample =
    language === "hi"
      ? ["सच", "बताऊँ", "तो", "ज्यादातर", "लोग", "यहीं", "गलती", "करते", "हैं", "और", "उनका", "कंटेंट", "रुक", "जाता", "है।"]
      : language === "hinglish"
        ? ["Sach", "bataun", "toh", "90%", "creators", "yahi", "galti", "karte", "hain,", "hook", "strong", "rakho", "aur", "story", "fast", "chalao."]
        : ["Here", "is", "the", "biggest", "mistake", "creators", "make", "in", "podcasts:", "they", "bury", "the", "best", "insight", "after", "five", "minutes."];

  const totalDur = Math.max(8000, durationMs);
  const words: TranscriptWord[] = [];
  const stepMs = 420;
  let cursor = 120;
  let i = 0;
  while (cursor + 300 < totalDur && words.length < 400) {
    const text = sample[i % sample.length] ?? "word";
    words.push({ text, startMs: cursor, endMs: cursor + 340 });
    cursor += stepMs;
    i += 1;
  }

  return {
    language: language === "auto" ? "en" : language,
    durationMs: totalDur,
    text: words.map((w) => w.text).join(" "),
    words,
    provider: "mock",
  };
}

export async function transcribeVideo(
  videoPath: string,
  workDir: string,
  durationMs: number,
  language: LanguageMode,
  config: LexicConfig,
): Promise<TranscriptResult> {
  const { provider, groqApiKey, mlxWorkerUrl, workerApiKey, whisperCppBin, whisperCppModel } = config.asr;

  if (provider === "mock") {
    return buildMockTranscript(durationMs, language);
  }
  if (provider === "mlx-whisper") {
    return transcribeWithMlxSidecar(videoPath, mlxWorkerUrl, language, workerApiKey);
  }
  if (provider === "whisper-cpp") {
    return transcribeWithWhisperCpp(videoPath, workDir, whisperCppBin, whisperCppModel, language);
  }
  if (!groqApiKey) {
    throw new Error(
      "GROQ_API_KEY is missing for groq-whisper transcription. Set GROQ_API_KEY (free at console.groq.com), switch ASR_PROVIDER=mlx-whisper, or use ASR_PROVIDER=mock for offline testing.",
    );
  }
  return transcribeWithGroq(videoPath, workDir, groqApiKey, language);
}

/**
 * Transcribes a short voice-command audio clip (webm/ogg/wav/mp3) into plain text.
 * Supports free Groq Whisper or local offline MLX sidecar.
 */
export async function transcribeAudioBuffer(opts: {
  buffer: Buffer;
  fileName: string;
  mimeType: string;
  config: LexicConfig;
}): Promise<{ text: string; provider: string }> {
  const { provider, groqApiKey, mlxWorkerUrl } = opts.config.asr;

  if (provider === "groq-whisper" && groqApiKey) {
    const form = new FormData();
    form.append(
      "file",
      new Blob([new Uint8Array(opts.buffer)], { type: opts.mimeType || "audio/webm" }),
      opts.fileName || "command.webm",
    );
    form.append("model", "whisper-large-v3-turbo");
    form.append("response_format", "json");

    const res = await fetch("https://api.groq.com/openai/v1/audio/transcriptions", {
      method: "POST",
      headers: { Authorization: `Bearer ${groqApiKey}` },
      signal: AbortSignal.timeout(45_000),
      body: form,
    });
    if (!res.ok) {
      throw new Error(`Groq Voice ASR ${res.status}: ${await res.text()}`);
    }
    const data = (await res.json()) as { text?: string };
    return { text: (data.text ?? "").trim(), provider: "groq-whisper" };
  }

  if (provider === "mlx-whisper") {
    const form = new FormData();
    form.append(
      "audio",
      new Blob([new Uint8Array(opts.buffer)], { type: opts.mimeType || "audio/webm" }),
      opts.fileName || "command.webm",
    );
    const headers: Record<string, string> = {};
    if (opts.config.asr.workerApiKey) {
      headers["X-Worker-Key"] = opts.config.asr.workerApiKey;
    }
    const res = await fetch(`${mlxWorkerUrl.replace(/\/$/, "")}/transcribe-audio`, {
      method: "POST",
      headers,
      signal: AbortSignal.timeout(45_000),
      body: form,
    });
    if (!res.ok) {
      throw new Error(`MLX voice endpoint ${res.status}: ${await res.text()}`);
    }
    const data = (await res.json()) as { text?: string };
    return { text: (data.text ?? "").trim(), provider: "mlx-whisper" };
  }

  throw new Error(
    "Voice commands require GROQ_API_KEY (free tier) or the local MLX sidecar (ASR_PROVIDER=mlx-whisper).",
  );
}
