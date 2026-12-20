# Lexic

Command-driven automatic short-video editor for **podcasts, interviews, tutorials, and talking-head videos** — supporting **English, Hindi, and Hinglish** captions with zero manual timeline editing.

## Phase 1 (Current)

- **Minimal Claymorphic Web Studio** (`apps/web`): upload video → give a command → pick 1 of 3 starter presets (`Bold Viral`, `Clean Studio`, `Warm Podcast`) → preview live 9:16 shorts → tweak with natural-language commands (+ Undo) → approve & download MP4s.
- **Shared TypeScript Core** (`packages/core` & `packages/schema`): FFmpeg ingest, pluggable multilingual ASR (`groq-whisper`, `mlx-whisper`, `whisper-cpp`, `mock`), universal free AI Director (`gemini`, `groq`, `openai-compat` for Grok/OpenRouter/DeepSeek/LM Studio, `ollama`), guardrails, and Remotion/FFmpeg renderer.
- **Shared Remotion Composition** (`packages/remotion`): live browser previews & final `1080×1920` exports with `Plus Jakarta Sans` + `Noto Sans Devanagari`.
- **Publishable npm CLI** (`packages/cli` → `lexic-ai`): `doctor`, `presets`, `edit`, and `studio`.
- **Optional Apple Silicon Sidecar** (`apps/worker`): local offline `mlx-whisper` endpoint on your M4 Mac.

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

### Optional Local Offline M4 Transcription (`mlx-whisper`)

```bash
cd apps/worker
python3 -m venv .venv && source .venv/bin/activate
pip install -r requirements.txt
uvicorn app.main:app --port 8000
```

Then set `ASR_PROVIDER=mlx-whisper` in `.env`.

### CLI Usage

```bash
node packages/cli/dist/bin.js doctor
node packages/cli/dist/bin.js presets
node packages/cli/dist/bin.js edit ./podcast.mp4 \
  --prompt "3 sharpest 40s hooks, bold yellow captions" \
  --preset bold-viral \
  --lang hinglish \
  --out ./shorts
```

## Deployment Recommendation (Real Users)

- **Web App (`apps/web`)**: **Vercel** (zero sleep delays) or **Render** (`render.yaml` included).
- **Video/AI Worker**: **Modal** (scales to zero, generous starter credits) or **RunPod** — avoid Render's 512 MB Free Tier for heavy Whisper/Chromium rendering.
- **Video Storage**: **Cloudflare R2** (\$0 egress bandwidth).
- **Database**: **Neon / Supabase Postgres** (SQLite-free JSON store used locally in Phase 1).

## Roadmap

- **Phase 2**: MediaPipe active-speaker 16:9 → 9:16 crop, 2-speaker podcast split view, voice commands, silence tightening.
- **Phase 3**: Reference video style cloning.
- **Phase 4**: Instagram Reels Graph API auto-upload (Creator/Business accounts) + cloud worker scaling.
