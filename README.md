# Lexic

[![CI & Deploy](https://github.com/pankaj-q/Lexic/actions/workflows/deploy.yml/badge.svg)](https://github.com/pankaj-q/Lexic/actions/workflows/deploy.yml)
[![Latest Release](https://img.shields.io/github/v/release/pankaj-q/Lexic?label=release&color=6C5CE7)](https://github.com/pankaj-q/Lexic/releases)
[![npm version](https://img.shields.io/npm/v/lexic-ai?color=FF7D6B)](https://www.npmjs.com/package/lexic-ai)
[![Live App](https://img.shields.io/badge/live-lexic.bpankaj.online-38C991)](https://lexic.bpankaj.online)

Command-driven automatic short-video editor for **podcasts, interviews, tutorials, and talking-head videos** — supporting **English, Hindi, and Hinglish** captions with zero manual timeline editing.

## What's Included (Phases 0–4)

- **Claymorphic Web Studio** (`apps/web`): upload a talking-head/podcast video, **type or speak** a command, pick a starter preset (`Bold Viral`, `Clean Studio`, `Warm Podcast`) or **match a reference video**, preview live 9:16 shorts via Remotion, refine by command (+ Undo), approve & download MP4s, or **post directly to Instagram Reels**.
- **Shared Engine** (`packages/schema`, `packages/core`, `packages/remotion`):
  - Universal free AI Director (`gemini`, `groq`, `openai-compat` for Grok/OpenRouter/DeepSeek/LM Studio, `ollama`, `mock`).
  - Multilingual ASR (`groq-whisper` with auto chunking, `mlx-whisper` sidecar, `whisper-cpp`, `mock`).
  - Smart podcast reframing (`center` / `active-speaker` / `podcast-split`) with EMA deadzone smoothing.
  - Silence & filler tightening, royalty-free FFmpeg-synthesized SFX (`whoosh`, `pop`, `chime`), and `-14 LUFS` loudness normalization.
  - Reference video style cloning (`signalstats` + scene-change detection + optional OpenCV sidecar + saved custom styles).
  - Meta **Instagram Reels Graph API** publisher (Creator/Business accounts).
- **Publishable npm CLI** (`packages/cli` → `lexic-ai`): `doctor`, `presets`, `analyze-style`, `edit` (with `--ref`), and `studio`.
- **Optional Python Worker** (`apps/worker`): local M4 `mlx-whisper`, MediaPipe/OpenCV `/reframe`, `/analyze-style`, and serverless **Modal** entrypoint (`modal_app.py`).

## Quick Start

```bash
cp .env.example .env
# Add free GEMINI_API_KEY and/or GROQ_API_KEY (or set LLM_PROVIDER=ollama)

pnpm install
pnpm build
pnpm test
pnpm dev
```

Open `http://localhost:3000`.

## CLI Examples

```bash
node packages/cli/dist/bin.js doctor
node packages/cli/dist/bin.js analyze-style ./ref.mp4
node packages/cli/dist/bin.js edit ./podcast.mp4 \
  --ref ./ref.mp4 \
  --prompt "3 sharpest 40s hooks, bold yellow captions" \
  --lang hinglish \
  --out ./shorts
```

## Deployment

See [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) for **Vercel + Modal + Cloudflare R2**, **Render** (`render.yaml`), **Docker** (`Dockerfile`), **Instagram Graph API setup**, and **npm publishing**.
