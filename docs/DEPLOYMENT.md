# Lexic Deployment Guide

Lexic separates the **lightweight web UI** from **heavy video/CV processing** so you can launch at near-\$0 cost and scale reliably for real users.

## Recommended Production Architecture

| Layer | Platform | Why |
| :--- | :--- | :--- |
| Web UI (`apps/web`) | **Vercel** (or Render) | Zero cold sleep, fast Next.js CDN (`vercel.json` included) |
| CV / Reframe / Style Worker (`apps/worker`) | **Modal** | Scales to zero when idle; \$30/mo free credits (`modal_app.py` included) |
| Video Storage (raw uploads & final MP4s) | **Cloudflare R2** | 10 GB free, **\$0 egress bandwidth** |
| Database (multi-user launch) | **Neon / Supabase Postgres** | Serverless Postgres free tier (local JSON store is used in dev) |

> Avoid running Whisper, OpenCV, or headless Chromium on Render's 512 MB Free Tier — use `render.yaml` only for `apps/web` or light orchestration.

## 1. Deploy Web App on Vercel

1. Import the GitHub repo in Vercel (root directory: repository root — `vercel.json` handles monorepo builds).
2. Add environment variables: `LLM_PROVIDER`, `GEMINI_API_KEY` (or `GROQ_API_KEY`), `ASR_PROVIDER=groq-whisper`, `MLX_WORKER_URL=<your-modal-url>`.
3. Deploy.

## 2. Deploy Worker on Modal

```bash
pip install modal
modal setup
modal deploy apps/worker/modal_app.py
```

Copy the printed `*.modal.run` URL into `MLX_WORKER_URL` on Vercel/Render.

## 3. Connect Instagram Reels Auto-Upload

Requirements from Meta:
- An **Instagram Creator or Business account** (personal accounts cannot publish via API).
- A Meta Developer App with `instagram_basic` + `instagram_content_publish` permissions.
- A long-lived access token and the Instagram Business Account ID (`INSTAGRAM_USER_ID`).
- A **public HTTPS URL** (`PUBLIC_BASE_URL` or Cloudflare R2 URL) so Meta's servers can download the rendered MP4.

Set these in `.env` (or Vercel/Render env settings):

```env
INSTAGRAM_USER_ID=...
INSTAGRAM_ACCESS_TOKEN=...
INSTAGRAM_API_VERSION=v22.0
PUBLIC_BASE_URL=https://your-domain.com
```

## 4. Publishing the npm CLI (`lexic-ai`)

1. Publish workspace deps first (`@lexic/schema`, `@lexic/core`) under your npm scope, or bundle `@lexic/core` into `packages/cli`.
2. Verify tarball contents with `cd packages/cli && npm pack --dry-run`.
3. Run `npm publish --access public`.
