import { deleteR2Object, isR2Configured } from "./r2";
import { getLexic } from "./server";
import { getSupabaseAdmin } from "./supabase/server";
import { pruneExpiredUserImages } from "./userImages";

const DEFAULT_RETENTION_HOURS = 24;
const CLEANUP_INTERVAL_MS = 10 * 60 * 1000;

let lastCleanupMs = 0;
let activeCleanup: Promise<number> | null = null;

export function getRetentionHours(): number {
  const raw = process.env.LEXIC_RETENTION_HOURS;
  if (raw === undefined || raw.trim() === "") return DEFAULT_RETENTION_HOURS;
  const parsed = Number(raw);
  if (!Number.isFinite(parsed) || parsed < 0) return DEFAULT_RETENTION_HOURS;
  return parsed;
}

async function runExpiredJobCleanup(): Promise<number> {
  const hours = getRetentionHours();
  if (hours <= 0) return 0;

  const cutoffMs = Date.now() - hours * 60 * 60 * 1000;
  const cutoffIso = new Date(cutoffMs).toISOString();
  let deletedCount = 0;

  // 1. Clean expired Supabase Postgres jobs + linked B2/R2 objects
  const db = getSupabaseAdmin();
  if (db) {
    const { data, error } = await db
      .from("lexic_jobs")
      .select("id, r2_video_key, r2_ref_key")
      .lt("updated_at", cutoffIso)
      .limit(100);

    if (!error && Array.isArray(data) && data.length > 0) {
      const hasStorage = isR2Configured();
      for (const row of data) {
        const id = String(row.id);
        if (hasStorage) {
          for (const key of [row.r2_video_key, row.r2_ref_key]) {
            if (typeof key === "string" && key.trim()) {
              await deleteR2Object(key).catch(() => undefined);
            }
          }
        }
        await db.from("lexic_jobs").delete().eq("id", id);
        await getLexic()
          .store.deleteJob(id)
          .catch(() => undefined);
        deletedCount += 1;
      }
    }
  }

  // 2. Clean expired local JSON jobs & uploaded media files
  const store = getLexic().store;
  const localJobs = await store.listJobs().catch(() => []);
  for (const job of localJobs) {
    const ts = Date.parse(job.updatedAt || job.createdAt || "");
    if (Number.isFinite(ts) && ts < cutoffMs) {
      await store.deleteJob(job.id).catch(() => undefined);
      deletedCount += 1;
    }
  }

  // 3. Clean expired user-uploaded B-roll photos
  await pruneExpiredUserImages(getLexic().config.dataDir, cutoffMs).catch(() => 0);

  return deletedCount;
}

/**
 * Throttled background cleanup of jobs and uploaded media older than LEXIC_RETENTION_HOURS (default 24h).
 * Safe to invoke on API routes without adding latency.
 */
export function cleanupExpiredJobs(force = false): Promise<number> {
  if (getRetentionHours() <= 0) return Promise.resolve(0);
  const now = Date.now();
  if (!force && now - lastCleanupMs < CLEANUP_INTERVAL_MS) {
    return Promise.resolve(0);
  }
  if (activeCleanup) return activeCleanup;

  lastCleanupMs = now;
  activeCleanup = runExpiredJobCleanup()
    .catch((err) => {
      console.warn("Retention cleanup failed:", err instanceof Error ? err.message : err);
      return 0;
    })
    .finally(() => {
      activeCleanup = null;
    });
  return activeCleanup;
}
