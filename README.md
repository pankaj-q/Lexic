<div align="center">
  <img src="docs/assets/logo.svg" alt="Lexic Logo" width="88" height="88" />
  <h1>Lexic <code>v0.3.0</code></h1>
  <p><strong>Drop a podcast. Give a command. Get viral shorts.</strong></p>
  <p>
    Command-driven AI short-video editor for <strong>podcasts, interviews, tutorials, and talking-head videos</strong><br />
    with <strong>English, Hindi (Devanagari), and Hinglish</strong> captions — zero manual timelines.
  </p>

  <p>
    <a href="https://github.com/pankaj-q/Lexic/releases">
      <img src="https://img.shields.io/badge/version-v0.3.0-6C5CE7" alt="Version v0.3.0" />
    </a>
    <a href="https://github.com/pankaj-q/Lexic/actions/workflows/deploy.yml">
      <img src="https://github.com/pankaj-q/Lexic/actions/workflows/deploy.yml/badge.svg" alt="CI & Deploy" />
    </a>
    <a href="https://github.com/pankaj-q/Lexic/releases">
      <img src="https://img.shields.io/github/v/release/pankaj-q/Lexic?label=release&color=6C5CE7" alt="Latest Release" />
    </a>
    <a href="https://www.npmjs.com/package/lexic-ai">
      <img src="https://img.shields.io/npm/v/lexic-ai?color=FF7D6B" alt="npm version" />
    </a>
    <a href="https://lexic.bpankaj.online">
      <img src="https://img.shields.io/badge/live-lexic.bpankaj.online-38C991" alt="Live App" />
    </a>
  </p>

  <p>
    <a href="https://lexic.bpankaj.online"><strong>Live Studio</strong></a> ·
    <a href="#quick-start"><strong>Quick Start</strong></a> ·
    <a href="#cli-npx-lexic-ai"><strong>CLI (npx)</strong></a> ·
    <a href="docs/DEPLOYMENT.md"><strong>Deployment</strong></a> ·
    <a href="docs/SECURITY.md"><strong>Security</strong></a>
  </p>
</div>

<br />

<div align="center">
  <img src="docs/assets/screenshot-hero.png" alt="Lexic Claymorphic Short-Video Studio" width="900" />
</div>

---

## Features

- **Command-Only Editing (No Timelines)** — Upload raw speech footage, type or speak a direction (*"3 sharpest 40s hooks, bold yellow captions, calmer zoom"*), preview live `9:16` results, refine by command (+ Undo), approve, and download.
- **Multilingual Captions from Day 1** — English, Hindi (`Noto Sans Devanagari`), and Romanized Hinglish with word-level timing and highlight animations.
- **Smart Hooks, Zooms & Framing** — Automatic 30–60s hook selection, smooth spring/ease zoom-in & zoom-out cues, silence/filler tightening, `-14 LUFS` audio normalization, and `center` / `active-speaker` / `podcast-split` framing.
- **Reference Video Style Cloning** — Drop a reference short video to extract cut cadence, brightness, contrast, saturation, warmth, and pacing into a reusable `StyleBlueprint` preset.
- **Royalty-Free Synthesized SFX (Zoom + Key Words)** — Generates minimal, copyright-free sounds locally via FFmpeg `lavfi`: **`whoosh`**, **`pop`**, **`chime`**, **`click`**, **`tick`**, and **`blip`**. Automatically accents important words by type (numbers → `tick`, punchlines → `chime`, key words → alternating `click`/`pop`/`blip`) with gentle volume (`-20` to `-22 dB`) and smart cooldowns.
- **Universal Free AI Support** — Switch providers via `.env`: **Gemini**, **Groq** (LLM + Whisper), **xAI Grok**, **OpenRouter `:free` models**, **Ollama** (offline), or any OpenAI-compatible API.
- **Instagram Reels Publishing** — Ready-to-connect Meta Graph API publisher for Creator & Business accounts (create container → poll status → publish → permalink).
- **Standalone npm CLI (`lexic-ai`)** — Bundled **51 kB** CLI with zero runtime workspace dependencies (`doctor`, `presets`, `analyze-style`, `edit`, `studio`).
- **Multi-User Launch Ready (Optional Cloud Stack)** — **Supabase Auth + Postgres (RLS)** (Email & Google OAuth), **Backblaze B2 / Cloudflare R2** direct presigned uploads with **24-hour auto-delete**, **Upstash Redis** distributed rate limits + **\$0 quota guard** (`3` videos/user/day, `25` videos/app/day + automatic provider `429` cooldown with reset timer), **BYOK** (bring your own free Gemini/Groq/OpenAI-compatible key), and a locked-down **Modal** CV/ASR worker (`WORKER_API_KEY` + media-dir isolation).
- **Tactile 3D Claymorphic UI** — Soft 3D sculpted interface with Framer Motion micro-interactions and quiet procedural Web Audio UI feedback (~13% volume, toggleable).

---

## How It Works

```mermaid
flowchart LR
    A["Raw Video\n(16:9 / 9:16)"] --> B["FFmpeg Ingest\n& Word-Level ASR"]
    R["Reference Video\n(Optional)"] --> S["StyleBlueprint\nExtractor"]
    U["Typed / Voice\nCommand"] --> D["AI Director\n(Free LLM)"]
    B --> D
    S --> D
    D --> G["Guardrails\n(word-snap, clamp, safe zones)"]
    G --> P["Live 9:16 Preview\n(Remotion Player)"]
    P -->|"Follow-up command"| D
    P -->|"Approve"| E["MP4 Export / Instagram Reels"]
```

Under the hood, AI never writes raw shell commands — it emits a strict, Zod-validated **`ClipEDL` + `EDLPatch` JSON** contract so live previews are instant and every edit is reversible.

---

## Voice & Text Commands Cheat Sheet

Give commands in **English, Hindi, or Hinglish** (typed or spoken via the mic button):

| Category | Example Commands | Effect |
| :--- | :--- | :--- |
| **Sound Effects** | `"add click sounds on important words"`, `"quieter sfx"`, `"no word sounds"`, `"mute sfx"` | Toggle minimal word-level `tick`/`click`/`blip`/`chime` accents or adjust volume |
| **Captions & Style** | `"bold yellow captions"`, `"Hindi Devanagari captions"`, `"clean studio look"`, `"bigger captions"` | Switch preset, script, font size, or caption animation |
| **Hooks & Pacing** | `"3 sharpest 40s hooks"`, `"tighten silence"`, `"start 2s earlier"`, `"make it shorter"` | Pick best moments, jump-cut dead pauses, or shift clip bounds |
| **Zoom & Framing** | `"calmer zoom"`, `"punchier zoom"`, `"podcast split screen"`, `"warm cozy tone"` | Adjust zoom intensity, speaker framing, or color grade |

---

## Quick Start

### Prerequisites
- **Node.js** `>= 20` and **pnpm** `10`
- **FFmpeg** (`brew install ffmpeg` on macOS, `sudo apt install ffmpeg` on Ubuntu/Debian)

### 1. Run the Web Studio Locally

```bash
git clone https://github.com/pankaj-q/Lexic.git
cd Lexic
cp .env.example .env
# Add free GEMINI_API_KEY and/or GROQ_API_KEY (or set LLM_PROVIDER=ollama)

pnpm install
pnpm build
pnpm test
pnpm dev
```

Open **[http://localhost:3000](http://localhost:3000)**.

### 2. Free AI Provider Setup (`.env`)

| Setup | Env Vars |
| :--- | :--- |
| **Recommended (Best Hindi/Hinglish)** | `LLM_PROVIDER=gemini`, `GEMINI_API_KEY=...`, `ASR_PROVIDER=groq-whisper`, `GROQ_API_KEY=...` |
| **Single Free Key (Groq)** | `LLM_PROVIDER=groq`, `LLM_MODEL=llama-3.3-70b-versatile`, `GROQ_API_KEY=...`, `ASR_PROVIDER=groq-whisper` |
| **Any OpenAI-Compatible** *(Grok / OpenRouter / DeepSeek / LM Studio)* | `LLM_PROVIDER=openai-compat`, `LLM_BASE_URL=...`, `LLM_API_KEY=...`, `LLM_MODEL=...` |
| **100% Offline Free** | `LLM_PROVIDER=ollama`, `LLM_MODEL=qwen2.5:7b-instruct`, `ASR_PROVIDER=mlx-whisper` |

---

## CLI (`npx lexic-ai`)

```bash
# Check FFmpeg, Node & configured keys
npx lexic-ai doctor

# View installed version & starter presets
npx lexic-ai --version
npx lexic-ai presets

# Extract a reusable style blueprint from any reference video
npx lexic-ai analyze-style ./reference.mp4

# Auto-cut & style shorts from a podcast or talking-head video
npx lexic-ai edit ./podcast.mp4 \
  --ref ./reference.mp4 \
  --prompt "3 sharpest 40s hooks, bold yellow captions" \
  --lang hinglish \
  --out ./shorts
```

---

## Repository Structure

```text
lexic/
├── apps/
│   ├── web/            # Next.js 15 Claymorphic Studio, API routes & live Remotion previews
│   └── worker/         # Optional Python ML sidecar (mlx-whisper, MediaPipe/OpenCV, Modal entrypoint)
├── packages/
│   ├── schema/         # @lexic/schema — Shared Zod schemas & 3 starter presets
│   ├── remotion/       # @lexic/remotion — 9:16 composition, animations & Devanagari/Latin fonts
│   ├── core/           # @lexic/core — FFmpeg, ASR, universal LLM, guardrails, SFX, reference & IG publisher
│   └── cli/            # lexic-ai — Standalone esbuild-bundled npm CLI
├── docs/
│   ├── DEPLOYMENT.md   # Vercel, Modal, Backblaze B2 / R2, Render & Instagram setup
│   ├── SECURITY.md     # Threat model & security hardening checklist
│   └── assets/         # Logo & screenshots
├── supabase/
│   └── schema.sql      # Postgres schema + strict Row-Level Security (RLS) policies
├── .github/workflows/
│   ├── deploy.yml      # CI (build, test, py_compile) + auto-deploy to Railway
│   └── release.yml     # Tag-triggered GitHub Release + npm publish (--provenance)
├── Dockerfile          # Node 22 + FFmpeg + Hindi Noto fonts container
└── render.yaml         # Render deployment blueprint
```

---

## Security & Deployment

- **Security hardening**: Strict ID/path-traversal guards, SSRF blocking (including BYOK custom base URLs), header-based API auth (`x-goog-api-key` & `Bearer`), upload extension/size allowlists, fail-closed production worker auth (`WORKER_API_KEY` + `LEXIC_ALLOWED_MEDIA_DIR`), safe HTTP `Range` parsing, HTTP security headers, and Redis-backed rate limits/daily quotas. See [docs/SECURITY.md](docs/SECURITY.md).
- **CI/CD & Production hosting**: Pushes to `main` run build/tests and auto-deploy to **Railway** ([deploy.yml](.github/workflows/deploy.yml)). Live stack: **Railway + Supabase Auth/Postgres (RLS) + Backblaze B2 (24h auto-delete) + Upstash Redis + Modal Worker**. See [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md).

---

## License

MIT © [Pankaj](https://lexic.bpankaj.online)
