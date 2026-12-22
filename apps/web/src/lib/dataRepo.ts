import type { JobRecord, StyleBlueprint } from "@lexic/schema";
import { deleteR2Object, isR2Configured } from "./r2";
import { getLexic } from "./server";
import { getSupabaseAdmin } from "./supabase/server";

/**
 * Scoped repository storing jobs & styles in Supabase Postgres (when configured)
 * or local JSON files in single-user/dev mode — always isolated by ownerId.
 */
export async function listJobsForOwner(ownerId: string): Promise<JobRecord[]> {
  const db = getSupabaseAdmin();
  if (db && ownerId !== "local") {
    const { data, error } = await db
      .from("lexic_jobs")
      .select("data")
      .eq("user_id", ownerId)
      .order("updated_at", { ascending: false })
      .limit(20);
    if (error) throw new Error(error.message);
    return (data ?? []).map((row) => row.data as JobRecord);
  }

  const jobs = await getLexic().store.listJobs();
  return jobs.filter((j) => (j.ownerId ?? "local") === ownerId);
}

export async function getJobForOwner(
  jobId: string,
  ownerId: string,
): Promise<JobRecord | null> {
  const db = getSupabaseAdmin();
  if (db && ownerId !== "local") {
    const { data, error } = await db
      .from("lexic_jobs")
      .select("data")
      .eq("id", jobId)
      .eq("user_id", ownerId)
      .maybeSingle();
    if (error) throw new Error(error.message);
    return (data?.data as JobRecord | undefined) ?? null;
  }

  const job = await getLexic().store.getJob(jobId);
  if (!job) return null;
  if ((job.ownerId ?? "local") !== ownerId) return null;
  return job;
}

export async function syncJobToDb(
  job: JobRecord,
  ownerId: string,
  meta?: { r2VideoKey?: string; r2RefKey?: string },
): Promise<void> {
  const db = getSupabaseAdmin();
  if (!db || ownerId === "local") return;

  const { error } = await db.from("lexic_jobs").upsert(
    {
      id: job.id,
      user_id: ownerId,
      stage: job.stage,
      source_file_name: job.sourceFileName,
      r2_video_key: meta?.r2VideoKey ?? null,
      r2_ref_key: meta?.r2RefKey ?? null,
      data: { ...job, ownerId },
      updated_at: new Date().toISOString(),
    },
    { onConflict: "id" },
  );
  if (error) {
    console.warn("Supabase job sync failed:", error.message);
  }
}

export async function deleteJobForOwner(
  jobId: string,
  ownerId: string,
): Promise<boolean> {
  const existing = await getJobForOwner(jobId, ownerId);
  if (!existing) return false;

  const db = getSupabaseAdmin();
  if (db && ownerId !== "local") {
    const { data: row } = await db
      .from("lexic_jobs")
      .select("r2_video_key, r2_ref_key")
      .eq("id", jobId)
      .eq("user_id", ownerId)
      .maybeSingle();

    if (row && isR2Configured()) {
      for (const key of [row.r2_video_key, row.r2_ref_key]) {
        if (typeof key === "string" && key.trim()) {
          await deleteR2Object(key).catch(() => undefined);
        }
      }
    }

    await db.from("lexic_jobs").delete().eq("id", jobId).eq("user_id", ownerId);
  }
  await getLexic().store.deleteJob(jobId);
  return true;
}

export async function listStylesForOwner(ownerId: string): Promise<StyleBlueprint[]> {
  const db = getSupabaseAdmin();
  if (db && ownerId !== "local") {
    const { data, error } = await db
      .from("lexic_styles")
      .select("data")
      .eq("user_id", ownerId)
      .order("name", { ascending: true });
    if (error) throw new Error(error.message);
    return (data ?? []).map((row) => row.data as StyleBlueprint);
  }

  return getLexic().store.listStyles();
}

export async function getStyleForOwner(
  styleId: string,
  ownerId: string,
): Promise<StyleBlueprint | null> {
  const db = getSupabaseAdmin();
  if (db && ownerId !== "local") {
    const { data, error } = await db
      .from("lexic_styles")
      .select("data")
      .eq("id", styleId)
      .eq("user_id", ownerId)
      .maybeSingle();
    if (error) throw new Error(error.message);
    return (data?.data as StyleBlueprint | undefined) ?? null;
  }

  return getLexic().store.getStyle(styleId);
}

export async function syncStyleToDb(
  style: StyleBlueprint,
  ownerId: string,
): Promise<void> {
  const db = getSupabaseAdmin();
  if (!db || ownerId === "local") return;
  await db.from("lexic_styles").upsert(
    {
      id: style.id,
      user_id: ownerId,
      name: style.name,
      data: style,
    },
    { onConflict: "id" },
  );
}

export async function deleteStyleForOwner(
  styleId: string,
  ownerId: string,
): Promise<void> {
  const db = getSupabaseAdmin();
  if (db && ownerId !== "local") {
    await db.from("lexic_styles").delete().eq("id", styleId).eq("user_id", ownerId);
  }
  await getLexic().store.deleteStyle(styleId);
}
