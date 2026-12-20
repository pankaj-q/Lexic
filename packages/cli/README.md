# lexic-ai

Command-driven short-video editor for **podcasts, interviews, and talking-head videos** with English, Hindi, and Hinglish captions.

## Quick Start

```bash
npx lexic-ai doctor
npx lexic-ai presets
npx lexic-ai edit ./podcast.mp4 \
  --prompt "Find 3 viral 40s hooks, bold yellow captions, punchy zoom" \
  --preset bold-viral \
  --lang hinglish \
  --out ./shorts
```

## Supported Free AI Providers

Set environment variables to switch models freely:

- `LLM_PROVIDER=gemini` + `GEMINI_API_KEY`
- `LLM_PROVIDER=groq` + `GROQ_API_KEY`
- `LLM_PROVIDER=openai-compat` + `LLM_BASE_URL` + `LLM_API_KEY` + `LLM_MODEL` (xAI Grok, OpenRouter free models, DeepSeek, LM Studio)
- `LLM_PROVIDER=ollama` (`OLLAMA_BASE_URL=http://localhost:11434`)

For transcription, use `ASR_PROVIDER=groq-whisper` (free tier), `mlx-whisper` (local Apple Silicon sidecar), or `whisper-cpp`.

Requires `ffmpeg` installed on your system.
