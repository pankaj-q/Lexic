"use client";

import { createBrowserClient } from "@supabase/ssr";
import type { SupabaseClient } from "@supabase/supabase-js";

let browserClient: SupabaseClient | null = null;
let cachedConfig: { url: string; anonKey: string } | null = null;
let loadPromise: Promise<SupabaseClient | null> | null = null;

function createFromConfig(rawUrl: string, anonKey: string): SupabaseClient {
  let url = rawUrl.trim();
  try {
    url = new URL(url).origin;
  } catch {
    // Keep original if unparseable
  }
  if (
    !browserClient ||
    cachedConfig?.url !== url ||
    cachedConfig?.anonKey !== anonKey
  ) {
    cachedConfig = { url, anonKey };
    browserClient = createBrowserClient(url, anonKey);
  }
  return browserClient;
}

export function getSupabaseBrowserClient(): SupabaseClient | null {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (url && anonKey) {
    return createFromConfig(url, anonKey);
  }
  return browserClient;
}

/**
 * Resolves the Supabase browser client using build-time NEXT_PUBLIC_* vars
 * or, when running inside a prebuilt Docker image (e.g. Railway), from /api/runtime-config.
 */
export async function loadSupabaseBrowserClient(): Promise<SupabaseClient | null> {
  const syncClient = getSupabaseBrowserClient();
  if (syncClient) return syncClient;
  if (typeof window === "undefined") return null;

  if (!loadPromise) {
    loadPromise = fetch("/api/runtime-config", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then(
        (
          cfg: {
            supabaseUrl?: string | null;
            supabaseAnonKey?: string | null;
          } | null,
        ) => {
          if (cfg?.supabaseUrl && cfg?.supabaseAnonKey) {
            return createFromConfig(cfg.supabaseUrl, cfg.supabaseAnonKey);
          }
          return null;
        },
      )
      .catch(() => null)
      .finally(() => {
        loadPromise = null;
      });
  }

  return loadPromise;
}
