#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import {
  Lexic,
  checkFfmpeg,
  loadConfigFromEnv,
  type ASRProviderKind,
  type LLMProviderKind,
  type LanguageMode,
  type PresetId,
  PRESET_LIST,
} from "@lexic/core";

function readCliVersion(): string {
  try {
    const dir = path.dirname(fileURLToPath(import.meta.url));
    const pkgPath = path.resolve(dir, "..", "package.json");
    const pkg = JSON.parse(fs.readFileSync(pkgPath, "utf8")) as { version?: string };
    return pkg.version ?? "0.4.0";
  } catch {
    return "0.4.0";
  }
}

function printHelp(): void {
  console.log(`
Lexic v${readCliVersion()} — Command-driven short-video editor for podcasts & talking-head videos

Usage:
  lexic --version                      Show installed version
  lexic doctor                         Check ffmpeg, Node & configured AI/ASR providers
  lexic presets                        List the 3 starter presets
  lexic analyze-style <ref.mp4>        Extract a reusable StyleBlueprint from a reference video
  lexic edit <video> [options]         Auto-cut clips, generate captions/zooms & export MP4s
  lexic studio                         Start local Claymorphic Web Studio (or open live app)

Options for "edit":
  -p, --prompt <text>      Editing intent command (e.g. "3 punchy hooks, bold yellow captions")
      --ref <video>        Match style of a reference short video (cut cadence, zoom & color)
      --preset <id>        bold-viral | clean-studio | warm-podcast  (default: bold-viral)
      --lang <mode>        auto | en | hi | hinglish                 (default: auto)
      --clips <n>          Number of candidate clips (1-8)           (default: 3)
      --provider <name>    gemini | groq | openai-compat | ollama | mock
      --asr <name>         groq-whisper | mlx-whisper | whisper-cpp | mock
      --out <dir>          Output folder for approved rendered MP4s  (default: ./lexic-shorts)
      --dry-run            Generate ClipEDL JSON only (skip final MP4 rendering)
  -h, --help               Show this help message
`);
}

async function runDoctor(): Promise<void> {
  const cfg = loadConfigFromEnv();
  const ff = await checkFfmpeg();
  console.log(`Lexic Doctor (v${readCliVersion()})\n`);
  console.log(`- Node.js:       ${process.version}`);
  console.log(`- FFmpeg:        ${ff.ok ? `OK (${ff.version})` : `MISSING (${ff.error})`}`);
  console.log(`- LLM Provider:  ${cfg.llm.provider}${cfg.llm.model ? ` (${cfg.llm.model})` : ""}`);
  console.log(
    `- LLM Key:       ${cfg.llm.provider === "ollama" || cfg.llm.provider === "mock" ? "not required" : cfg.llm.apiKey ? "configured" : "not set (will fall back to heuristic mode)"}`,
  );
  console.log(`- ASR Provider:  ${cfg.asr.provider}`);
  console.log(
    `- Groq Whisper:  ${cfg.asr.groqApiKey ? "configured" : "not set (set GROQ_API_KEY or use ASR_PROVIDER=mlx-whisper)"}`,
  );
  if (!ff.ok) {
    process.exitCode = 1;
  }
}

async function runEdit(args: string[]): Promise<void> {
  const { values, positionals } = parseArgs({
    args,
    allowPositionals: true,
    options: {
      prompt: { type: "string", short: "p", default: "" },
      ref: { type: "string" },
      preset: { type: "string", default: "bold-viral" },
      lang: { type: "string", default: "auto" },
      clips: { type: "string", default: "3" },
      provider: { type: "string" },
      asr: { type: "string" },
      out: { type: "string", default: "./lexic-shorts" },
      "dry-run": { type: "boolean", default: false },
      help: { type: "boolean", short: "h", default: false },
    },
  });

  if (values.help || positionals.length === 0) {
    printHelp();
    return;
  }

  const videoPath = path.resolve(positionals[0]!);
  if (!fs.existsSync(videoPath) || !fs.statSync(videoPath).isFile()) {
    throw new Error(`Video file not found: ${videoPath}`);
  }
  const refPath = values.ref ? path.resolve(values.ref) : undefined;
  if (refPath && (!fs.existsSync(refPath) || !fs.statSync(refPath).isFile())) {
    throw new Error(`Reference video not found: ${refPath}`);
  }
  const presetId = (["bold-viral", "clean-studio", "warm-podcast"].includes(values.preset)
    ? values.preset
    : "bold-viral") as PresetId;
  const language = (["auto", "en", "hi", "hinglish"].includes(values.lang)
    ? values.lang
    : "auto") as LanguageMode;
  const clipCount = Math.min(8, Math.max(1, Number(values.clips) || 3));

  const lexic = new Lexic({
    exportDir: path.resolve(values.out),
    ...(values.provider
      ? { llm: { provider: values.provider as LLMProviderKind } }
      : {}),
    ...(values.asr
      ? {
          asr: {
            provider: values.asr as ASRProviderKind,
            mlxWorkerUrl: process.env.MLX_WORKER_URL ?? "http://localhost:8000",
            whisperCppBin: process.env.WHISPER_CPP_BIN ?? "whisper-cli",
          },
        }
      : {}),
  });

  console.log(`\nProcessing: ${videoPath}`);
  const job = await lexic.processVideo({
    videoPath,
    referenceVideoPath: refPath,
    prompt: values.prompt,
    presetId,
    language,
    clipCountTarget: clipCount,
    onProgress: (j) => {
      console.log(`  [${String(j.progress).padStart(3, " ")}%] ${j.message}`);
    },
  });

  console.log(`\nGenerated ${job.clips.length} clip(s) (Job ID: ${job.id}):`);
  for (const clip of job.clips) {
    console.log(
      `  • ${clip.clipId} | ${(clip.durationMs / 1000).toFixed(1)}s | Hook ${clip.scores.hook.toFixed(1)}/10 | ${clip.title}`,
    );
    console.log(`    Why: ${clip.hookReason}`);
  }

  if (values["dry-run"]) {
    console.log(`\nDry run complete. EDL saved at: ${lexic.store.jobJsonPath(job.id)}`);
    return;
  }

  console.log(`\nRendering clip(s) to ${path.resolve(values.out)}…`);
  for (const clip of job.clips) {
    await lexic.setClipStatus(job.id, clip.clipId, "approved");
  }
  const results = await lexic.renderApprovedClips(job.id, {
    outDir: path.resolve(values.out),
  });
  for (const r of results) {
    console.log(`  ✓ ${r.outPath} (${r.engine})`);
  }
}

function runStudio(): void {
  const webPkg = path.join(process.cwd(), "apps", "web", "package.json");
  if (!fs.existsSync(webPkg)) {
    console.log(`
Lexic Web Studio is live at:
  https://lexic.bpankaj.online

To run the Web Studio locally from source:
  git clone https://github.com/pankaj-q/Lexic.git
  cd Lexic && cp .env.example .env && pnpm install && pnpm dev
`);
    return;
  }
  console.log("Starting Lexic Claymorphic Studio (http://localhost:3000)…");
  const child = spawn("pnpm", ["--filter", "@lexic/web", "dev"], {
    stdio: "inherit",
    shell: process.platform === "win32",
  });
  child.on("exit", (code) => {
    process.exitCode = code ?? 0;
  });
}

async function main(): Promise<void> {
  process.once("SIGINT", () => {
    console.log("\nLexic stopped cleanly.");
    process.exit(130);
  });

  const [command, ...rest] = process.argv.slice(2);
  if (!command || command === "-h" || command === "--help") {
    printHelp();
    return;
  }
  if (command === "-v" || command === "--version" || command === "version") {
    console.log(`lexic-ai v${readCliVersion()}`);
    return;
  }
  if (command === "doctor") {
    await runDoctor();
    return;
  }
  if (command === "presets") {
    console.log("Lexic Starter Presets:\n");
    for (const p of PRESET_LIST) {
      console.log(`  • ${p.id.padEnd(14)} ${p.name} — ${p.tagline}`);
    }
    return;
  }
  if (command === "analyze-style") {
    const refFile = rest[0];
    if (!refFile) {
      console.error("Usage: lexic analyze-style <reference.mp4>");
      process.exitCode = 1;
      return;
    }
    const lexic = new Lexic();
    const { blueprint, signals, analyzer } = await lexic.extractAndSaveReferenceStyle({
      referenceVideoPath: path.resolve(refFile),
    });
    console.log(`\nSaved Reference Style (${analyzer}): ${blueprint.name} [${blueprint.id}]`);
    console.log(`  Tagline:    ${blueprint.tagline}`);
    console.log(`  Signals:    ${signals.cutsPerMin} cuts/min | brightness ${signals.avgBrightness} | contrast ${signals.avgContrast} | warmth ${signals.warmth}`);
    console.log(`  Color:      ${blueprint.color.preset} | Zooms: ${blueprint.camera.zoomsPerMin}/min (${blueprint.camera.punchInScale}x)`);
    console.log(`  Saved to:   ${lexic.store.styleJsonPath(blueprint.id)}`);
    return;
  }
  if (command === "edit") {
    await runEdit(rest);
    return;
  }
  if (command === "studio") {
    runStudio();
    return;
  }
  console.error(`Unknown command: ${command}`);
  printHelp();
  process.exitCode = 1;
}

main().catch((err) => {
  console.error("Lexic error:", err instanceof Error ? err.message : err);
  process.exitCode = 1;
});
