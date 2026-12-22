import { NextResponse } from "next/server";
import { getStorageProvider, isR2Configured } from "@/lib/r2";
import { isRedisRateLimitConfigured } from "@/lib/rateLimit";
import { getRetentionHours } from "@/lib/retention";
import { isSupabaseAuthConfigured } from "@/lib/supabase/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  return NextResponse.json({
    authEnabled: isSupabaseAuthConfigured(),
    r2Enabled: isR2Configured(),
    storageProvider: getStorageProvider(),
    retentionHours: getRetentionHours(),
    redisEnabled: isRedisRateLimitConfigured(),
    dailyJobLimit: Number(process.env.LEXIC_DAILY_JOB_LIMIT ?? 5),
  });
}
