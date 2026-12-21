# lexic-ai

Command-driven AI short-video editor for **podcasts, interviews, and talking-head videos** — supporting **English, Hindi, and Hinglish**.

🌐 **Live Web Studio:** https://lexic.bpankaj.online

## Quick Start

```bash
npx lexic-ai --version
npx lexic-ai doctor
npx lexic-ai presets
npx lexic-ai analyze-style ./ref.mp4
npx lexic-ai edit ./podcast.mp4 \
  --ref ./ref.mp4 \
  --prompt "Find 3 viral 40s hooks, bold yellow captions, punchy zoom" \
  --preset bold-viral \
  --lang hinglish \
  --out ./shorts
```

## Free AI Providers

Add keys in `.env` (or export environment variables):

- **Gemini (recommended)**: `LLM_PROVIDER=gemini` + `GEMINI_API_KEY`
- **Groq (fast LLM + Whisper)**: `LLM_PROVIDER=groq` + `GROQ_API_KEY` + `ASR_PROVIDER=groq-whisper`
- **OpenAI-compatible** (xAI Grok, OpenRouter `:free`, DeepSeek, LM Studio): `LLM_PROVIDER=openai-compat` + `LLM_BASE_URL` + `LLM_API_KEY` + `LLM_MODEL`
- **Ollama (100% offline)**: `LLM_PROVIDER=ollama` + `LLM_MODEL=qwen2.5:7b-instruct`

Requires **FFmpeg** installed on your machine (`brew install ffmpeg` / `apt install ffmpeg`).
