interface Bucket {
  timestamps: number[];
}

const memBuckets = new Map<string, Bucket>();
const memDailyQuota = new Map<string, number>();
let memCooldownUntilMs = 0;

export const DEFAULT_DAILY_JOB_LIMIT = 3;
export const DEFAULT_GLOBAL_DAILY_LIMIT = 25;

export function isRedisRateLimitConfigured(): boolean {
  return Boolean(
    process.env.UPSTASH_REDIS_REST_URL &&
      process.env.UPSTASH_REDIS_REST_TOKEN,
  );
}

export function getDailyJobLimit(): number {
  const raw = process.env.LEXIC_DAILY_JOB_LIMIT;
  if (raw === undefined || raw.trim() === "") return DEFAULT_DAILY_JOB_LIMIT;
  const parsed = Number(raw);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : DEFAULT_DAILY_JOB_LIMIT;
}

export function getGlobalDailyLimit(): number {
  const raw = process.env.LEXIC_GLOBAL_DAILY_LIMIT;
  if (raw === undefined || raw.trim() === "") return DEFAULT_GLOBAL_DAILY_LIMIT;
  const parsed = Number(raw);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : DEFAULT_GLOBAL_DAILY_LIMIT;
}

export function getSecondsUntilUtcMidnight(): number {
  const now = new Date();
  const nextMidnight = Date.UTC(
    now.getUTCFullYear(),
    now.getUTCMonth(),
    now.getUTCDate() + 1,
    0,
    0,
    0,
  );
  return Math.max(60, Math.ceil((nextMidnight - now.getTime()) / 1000));
}

export function formatResetDuration(retryAfterSec: number): string {
  const sec = Math.max(60, Math.ceil(retryAfterSec));
  if (sec >= 48 * 3600) {
    const days = Math.ceil(sec / 86400);
    return `${days} days`;
  }
  if (sec >= 23 * 3600) {
    return "about 1 day";
  }
  const hours = Math.floor(sec / 3600);
  const mins = Math.ceil((sec % 3600) / 60);
  if (hours > 0 && mins > 0 && mins < 60) return `${hours}h ${mins}m`;
  if (hours > 0) return `${hours}h`;
  return `${Math.max(1, mins)}m`;
}

function clientKey(req: Request): string {
  const fwd = req.headers.get("x-forwarded-for");
  if (fwd) return fwd.split(",")[0]!.trim();
  return req.headers.get("x-real-ip")?.trim() || "local";
}

async function upstashPipeline(
  commands: Array<Array<string | number>>,
): Promise<Array<{ result: unknown }>> {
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

export type DailyQuotaResult =
  | { ok: true; used: number; limit: number; globalUsed: number; globalLimit: number }
  | {
      ok: false;
      scope: "user" | "global";
      used: number;
      limit: number;
      retryAfterSec: number;
    };

/**
 * Enforces both per-user daily quota (default 3) and global app daily quota (default 25)
 * when using the server's shared AI keys. Skipped automatically for BYOK requests.
 */
export async function checkDailyJobQuota(
  ownerId: string,
  maxPerDay = getDailyJobLimit(),
  globalMaxPerDay = getGlobalDailyLimit(),
): Promise<DailyQuotaResult> {
  const userEnforced = Number.isFinite(maxPerDay) && maxPerDay > 0;
  const globalEnforced = Number.isFinite(globalMaxPerDay) && globalMaxPerDay > 0;

  if (!userEnforced && !globalEnforced) {
    return { ok: true, used: 0, limit: 0, globalUsed: 0, globalLimit: 0 };
  }

  const day = new Date().toISOString().slice(0, 10);
  const userKey = `lexic:quota:user:${ownerId}:${day}`;
  const globalKey = `lexic:quota:global:${day}`;
  const retryAfterSec = getSecondsUntilUtcMidnight();

  if (isRedisRateLimitConfigured()) {
    try {
      const [uRes, gRes] = await upstashPipeline([
        ["GET", userKey],
        ["GET", globalKey],
      ]);
      const curUser = Number(uRes?.result ?? 0) || 0;
      const curGlobal = Number(gRes?.result ?? 0) || 0;

      if (globalEnforced && curGlobal >= globalMaxPerDay) {
        return {
          ok: false,
          scope: "global",
          used: curGlobal,
          limit: globalMaxPerDay,
          retryAfterSec,
        };
      }
      if (userEnforced && curUser >= maxPerDay) {
        return {
          ok: false,
          scope: "user",
          used: curUser,
          limit: maxPerDay,
          retryAfterSec,
        };
      }

      const [nextURes, , nextGRes] = await upstashPipeline([
        ["INCR", userKey],
        ["EXPIRE", userKey, 90_000, "NX"],
        ["INCR", globalKey],
        ["EXPIRE", globalKey, 90_000, "NX"],
      ]);
      return {
        ok: true,
        used: Number(nextURes?.result ?? curUser + 1),
        limit: userEnforced ? maxPerDay : 0,
        globalUsed: Number(nextGRes?.result ?? curGlobal + 1),
        globalLimit: globalEnforced ? globalMaxPerDay : 0,
      };
    } catch {
      // Fallback safely to in-memory counters
    }
  }

  const curUser = memDailyQuota.get(userKey) ?? 0;
  const curGlobal = memDailyQuota.get(globalKey) ?? 0;

  if (globalEnforced && curGlobal >= globalMaxPerDay) {
    return {
      ok: false,
      scope: "global",
      used: curGlobal,
      limit: globalMaxPerDay,
      retryAfterSec,
    };
  }
  if (userEnforced && curUser >= maxPerDay) {
    return {
      ok: false,
      scope: "user",
      used: curUser,
      limit: maxPerDay,
      retryAfterSec,
    };
  }

  memDailyQuota.set(userKey, curUser + 1);
  memDailyQuota.set(globalKey, curGlobal + 1);
  return {
    ok: true,
    used: curUser + 1,
    limit: userEnforced ? maxPerDay : 0,
    globalUsed: curGlobal + 1,
    globalLimit: globalEnforced ? globalMaxPerDay : 0,
  };
}

const AI_COOLDOWN_KEY = "lexic:ai:cooldown";

export function isProviderQuotaError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err ?? "");
  return /429|resource_exhausted|quota|rate.?limit|too many requests|billing|insufficient.*credit|exceeded/i.test(
    msg,
  );
}

/**
 * Returns remaining cooldown seconds when the shared free AI provider quota was hit.
 */
export async function getSharedAiCooldown(): Promise<number> {
  if (isRedisRateLimitConfigured()) {
    try {
      const [ttlRes] = await upstashPipeline([["TTL", AI_COOLDOWN_KEY]]);
      const ttl = Number(ttlRes?.result ?? -2);
      if (ttl > 0) return ttl;
    } catch {
      // Fall through to in-memory cooldown
    }
  }
  const remMs = memCooldownUntilMs - Date.now();
  return remMs > 0 ? Math.ceil(remMs / 1000) : 0;
}

/**
 * Sets a protective cooldown after a shared AI provider returns 429/quota exhaustion,
 * so the app pauses gracefully instead of retrying or incurring unexpected cost.
 */
export async function markSharedAiCooldown(err: unknown): Promise<number> {
  const msg = err instanceof Error ? err.message : String(err ?? "");
  const isDaily = /per.?day|daily|rpd|billing|credit|monthly|48|2 day/i.test(msg);
  const cooldownSec = isDaily ? getSecondsUntilUtcMidnight() : 3600;
  memCooldownUntilMs = Math.max(memCooldownUntilMs, Date.now() + cooldownSec * 1000);

  if (isRedisRateLimitConfigured()) {
    try {
      await upstashPipeline([["SET", AI_COOLDOWN_KEY, "1", "EX", cooldownSec]]);
    } catch {
      // Best-effort Redis cooldown
    }
  }
  return cooldownSec;
}
