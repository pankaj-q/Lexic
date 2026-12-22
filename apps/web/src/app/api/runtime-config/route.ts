import { NextResponse } from "next/server";
import { getStorageProvider, isR2Configured } from "@/lib/r2";
import {
  getDailyJobLimit,
  getGlobalDailyLimit,
  getSharedAiCooldown,
  isRedisRateLimitConfigured,
} from "@/lib/rateLimit";
import { getRetentionHours } from "@/lib/retention";
import {
  isSupabaseAuthConfigured,
  normalizeSupabaseUrl,
} from "@/lib/supabase/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const authEnabled = isSupabaseAuthConfigured();
  const sharedAiCooldownSec = await getSharedAiCooldown();
  return NextResponse.json({
    authEnabled,
    // Public/publishable browser keys only (never exposes service-role secret)
    supabaseUrl: authEnabled
      ? normalizeSupabaseUrl(process.env.NEXT_PUBLIC_SUPABASE_URL)
      : null,
    supabaseAnonKey: authEnabled
      ? process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? null
      : null,
    r2Enabled: isR2Configured(),
    storageProvider: getStorageProvider(),
    retentionHours: getRetentionHours(),
    redisEnabled: isRedisRateLimitConfigured(),
    dailyJobLimit: getDailyJobLimit(),
    globalDailyLimit: getGlobalDailyLimit(),
    sharedAiCooldownSec,
  });
}
