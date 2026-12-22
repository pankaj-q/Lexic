interface Bucket {
  timestamps: number[];
}

const memBuckets = new Map<string, Bucket>();
const memDailyQuota = new Map<string, number>();

export function isRedisRateLimitConfigured(): boolean {
  return Boolean(
    process.env.UPSTASH_REDIS_REST_URL &&
      process.env.UPSTASH_REDIS_REST_TOKEN,
  );
}

function clientKey(req: Request): string {
  const fwd = req.headers.get("x-forwarded-for");
  if (fwd) return fwd.split(",")[0]!.trim();
  return req.headers.get("x-real-ip")?.trim() || "local";
}

async function upstashPipeline(commands: Array<Array<string | number>>): Promise<Array<{ result: unknown }>> {
  const baseUrl = process.env.UPSTASH_REDIS_REST_URL!.replace(/\/$/, "");
  const res = await fetch(`${baseUrl}/pipeline`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${process.env.UPSTASH_REDIS_REST_TOKEN!}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(commands),
  });
  if (!res.ok) {
    throw new Error(`Upstash Redis error: ${res.status}`);
  }
  return (await res.json()) as Array<{ result: unknown }>;
}

/**
 * Distributed sliding-window rate limiter using Upstash Redis REST API,
 * with automatic in-memory fallback for local single-process development.
 */
export async function checkRateLimit(
  req: Request,
  scope: string,
  maxRequests: number,
  windowMs: number,
): Promise<{ ok: true } | { ok: false; retryAfterSec: number }> {
  const key = `lexic:rl:${scope}:${clientKey(req)}`;

  if (isRedisRateLimitConfigured()) {
    try {
      const ttlSec = Math.max(1, Math.ceil(windowMs / 1000));
      const [incrRes] = await upstashPipeline([
        ["INCR", key],
        ["EXPIRE", key, ttlSec, "NX"],
      ]);
      const count = Number(incrRes?.result ?? 1);
      if (count > maxRequests) {
        return { ok: false, retryAfterSec: ttlSec };
      }
      return { ok: true };
    } catch {
      // Fall through safely to in-memory bucket if Upstash temporarily blips
    }
  }

  const now = Date.now();
  const cutoff = now - windowMs;
  let bucket = memBuckets.get(key);
  if (!bucket) {
    bucket = { timestamps: [] };
    memBuckets.set(key, bucket);
  }
  bucket.timestamps = bucket.timestamps.filter((t) => t > cutoff);

  if (bucket.timestamps.length >= maxRequests) {
    const oldest = bucket.timestamps[0] ?? now;
    const retryAfterSec = Math.max(1, Math.ceil((oldest + windowMs - now) / 1000));
    return { ok: false, retryAfterSec };
  }

  bucket.timestamps.push(now);
  return { ok: true };
}

/**
 * Enforces a per-user daily job quota when using the server's shared AI keys.
 * Skipped automatically when the user supplies their own BYOK key.
 */
export async function checkDailyJobQuota(
  ownerId: string,
  maxPerDay = Number(process.env.LEXIC_DAILY_JOB_LIMIT ?? 5),
): Promise<{ ok: true; used: number; limit: number } | { ok: false; used: number; limit: number }> {
  if (!Number.isFinite(maxPerDay) || maxPerDay <= 0) {
    return { ok: true, used: 0, limit: 0 };
  }
  const day = new Date().toISOString().slice(0, 10);
  const key = `lexic:quota:${ownerId}:${day}`;

  if (isRedisRateLimitConfigured()) {
    try {
      const [incrRes] = await upstashPipeline([
        ["INCR", key],
        ["EXPIRE", key, 90_000, "NX"],
      ]);
      const used = Number(incrRes?.result ?? 1);
      return used > maxPerDay
        ? { ok: false, used, limit: maxPerDay }
        : { ok: true, used, limit: maxPerDay };
    } catch {
      // Fallback to in-memory count
    }
  }

  const used = (memDailyQuota.get(key) ?? 0) + 1;
  memDailyQuota.set(key, used);
  return used > maxPerDay
    ? { ok: false, used, limit: maxPerDay }
    : { ok: true, used, limit: maxPerDay };
}
