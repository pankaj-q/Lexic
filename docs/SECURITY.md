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

## Public Multi-User Launch Controls (Implemented)

1. **User Authentication & Postgres RLS** — `supabase/schema.sql`, `apps/web/src/lib/supabase/`, `dataRepo.ts`, and `AuthButton.tsx`. Every `/api/jobs/**` & `/api/styles` route enforces `resolveOwnerId()` and scopes data strictly to `user_id` when Supabase env vars are set.
2. **Distributed Rate Limiting & Daily AI Quota** — `apps/web/src/lib/rateLimit.ts` uses **Upstash Redis REST API** (with automatic in-memory fallback locally) and enforces `LEXIC_DAILY_JOB_LIMIT` per user/day on shared AI keys.
3. **BYOK (Bring Your Own Key)** — `apps/web/src/components/ByokButton.tsx` & `apps/web/src/lib/byok.ts` let visitors pass their own free Gemini/Groq/OpenRouter keys strictly in browser memory (`sessionStorage` default) and request headers — never saved to DB or logged.
4. **Direct Signed Cloudflare R2 Uploads** — `apps/web/src/lib/r2.ts` & `POST /api/uploads/presign` upload raw videos directly from browser to R2 (zero Next.js RAM buffering).
5. **Cloud Worker Lockdown** — `apps/worker/app/main.py` **fails closed (`503`)** in production (`LEXIC_ENV=production`) unless both `WORKER_API_KEY` and `LEXIC_ALLOWED_MEDIA_DIR` are set; `apps/worker/modal_app.py` attaches `modal.Secret.from_name("lexic-worker-secrets")`.
