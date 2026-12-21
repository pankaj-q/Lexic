# Security Model & Hardening Checklist

## Threats Hardened in Lexic

| Threat | Mitigation | Where |
| :--- | :--- | :--- |
| **Path Traversal / Arbitrary File Read or Delete** | Strict ID regex (`assertSafeId`), `resolvePathWithin()` containment checks on all job/clip/style paths, and `LEXIC_ALLOWED_MEDIA_DIR` on the Python worker. | `packages/core/src/security.ts`, `store.ts`, `video/route.ts`, `download/route.ts`, `styles/route.ts`, `apps/worker/app/main.py` |
| **SSRF (Server-Side Request Forgery)** | `assertPublicHttpsUrl()` blocks `http:`, `localhost`, loopback (`127.0.0.1`, `::1`), link-local (`169.254.*`), and private RFC1918 ranges before Instagram publishing. | `packages/core/src/security.ts`, `publishers/instagram.ts` |
| **Secret Leakage in URLs / Logs** | Gemini API key sent via `x-goog-api-key` header (not `?key=`). Instagram tokens sent via `Authorization: Bearer` header (not `?access_token=`). Internal filesystem paths stripped from all browser API responses. | `providers/llm.ts`, `publishers/instagram.ts`, `apps/web/src/lib/clipResponse.ts` |
| **Upload Abuse / DoS / Malicious Extensions** | Allowlists for video (`.mp4/.mov/.mkv/.webm`) and audio (`.webm/.ogg/.wav/.mp3/.m4a`), server-side size caps (500 MB raw, 150 MB ref, 15 MB voice), prompt/command length caps, and sliding-window rate limits on expensive routes. | `apps/web/src/app/api/**`, `apps/web/src/lib/rateLimit.ts`, `apps/worker/app/main.py` |
| **Header / Range / CSS / Link Injection** | HTTP security headers (`nosniff`, `DENY`, `Referrer-Policy`, `Permissions-Policy`, `COOP`), safe HTTP `Range` parsing (`416`), `Content-Disposition` filename escaping, strict CSS color regex in `EDLPatchSchema`, and `https://`-only permalink rendering. | `next.config.ts`, `video/route.ts`, `download/route.ts`, `packages/schema/src/types.ts`, `ClipPreviewCard.tsx` |
| **Unauthenticated Worker Abuse** | Optional constant-time (`hmac.compare_digest`) `X-Worker-Key` header check on all processing endpoints. | `apps/worker/app/main.py`, `packages/core/src/*` |
| **Atomic Write Collisions** | Temp filenames use `crypto.randomUUID()` instead of `Date.now()`. | `packages/core/src/store.ts` |

## Required Before Public Multi-User Launch

1. **User Authentication & Authorization** — Add Clerk / Auth.js / Supabase Auth and scope jobs & styles per `userId` (Phase 1–4 are single-workspace local/personal by default).
2. **Distributed Rate Limiting** — Replace the in-memory `rateLimit.ts` map with **Upstash Redis** for multi-instance Vercel/Render deployments.
3. **Direct Signed Cloud Uploads** — Upload large raw videos straight to **Cloudflare R2** via presigned URLs instead of buffering through Next.js API memory.
4. **Always Set `WORKER_API_KEY` + `LEXIC_ALLOWED_MEDIA_DIR`** when deploying `apps/worker` publicly on Modal/RunPod.
