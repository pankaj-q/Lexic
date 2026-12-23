import type { ClipEDL } from "@lexic/schema";
import { safeExternalHttpsUrl } from "./security.js";

export interface StockPhotoResult {
  imageUrl: string;
  attribution: string;
  photoId: string;
}

interface CacheEntry {
  result: StockPhotoResult | null;
  expiresAtMs: number;
}

const CACHE_TTL_MS = 6 * 60 * 60 * 1000;
const MAX_CACHE_ENTRIES = 100;
const MAX_REQUESTS_PER_JOB = 3;
const MAX_STOCK_CUES_PER_CLIP = 2;

const queryCache = new Map<string, CacheEntry>();

function normalizeQuery(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s-]/gu, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 60);
}

function setCache(key: string, result: StockPhotoResult | null): void {
  if (queryCache.size >= MAX_CACHE_ENTRIES) {
    const oldestKey = queryCache.keys().next().value;
    if (oldestKey) queryCache.delete(oldestKey);
  }
  queryCache.set(key, { result, expiresAtMs: Date.now() + CACHE_TTL_MS });
}

interface UnsplashPhotoItem {
  id?: string;
  urls?: { regular?: string; small?: string };
  user?: { name?: string; username?: string };
  links?: { download_location?: string };
}

/**
 * Queries the free Unsplash API (50 req/hr Demo tier, 5,000 req/hr Production tier)
 * with caching, high content safety filter, and required photographer attribution.
 */
export async function fetchUnsplashPhoto(
  rawQuery: string,
  accessKey: string,
): Promise<StockPhotoResult | null> {
  const key = accessKey.trim();
  const query = normalizeQuery(rawQuery);
  if (!key || query.length < 2) return null;

  const cached = queryCache.get(query);
  if (cached && cached.expiresAtMs > Date.now()) {
    return cached.result;
  }

  try {
    const url = new URL("https://api.unsplash.com/search/photos");
    url.searchParams.set("query", query);
    url.searchParams.set("per_page", "3");
    url.searchParams.set("orientation", "portrait");
    url.searchParams.set("content_filter", "high");

    const res = await fetch(url.toString(), {
      headers: {
        Authorization: `Client-ID ${key}`,
        "Accept-Version": "v1",
      },
      signal: AbortSignal.timeout(8000),
    });

    if (!res.ok) {
      // Cache empty result briefly on 404/no-hits; don't hammer on 403/429 rate limits
      if (res.status === 403 || res.status === 429) {
        console.warn(`Unsplash API rate limit/auth (${res.status}) — skipping stock B-roll.`);
      }
      return null;
    }

    const data = (await res.json()) as { results?: UnsplashPhotoItem[] };
    const picked = (data.results ?? []).find((item) =>
      Boolean(safeExternalHttpsUrl(item.urls?.regular ?? item.urls?.small)),
    );
    if (!picked) {
      setCache(query, null);
      return null;
    }

    const imageUrl = safeExternalHttpsUrl(picked.urls?.regular ?? picked.urls?.small);
    if (!imageUrl) {
      setCache(query, null);
      return null;
    }

    // Fire required Unsplash download trigger (best-effort, non-blocking)
    const dlUrl = safeExternalHttpsUrl(picked.links?.download_location);
    if (dlUrl && dlUrl.startsWith("https://api.unsplash.com/")) {
      void fetch(dlUrl, {
        headers: {
          Authorization: `Client-ID ${key}`,
          "Accept-Version": "v1",
        },
        signal: AbortSignal.timeout(4000),
      }).catch(() => undefined);
    }

    const author = (picked.user?.name || picked.user?.username || "Unsplash").trim().slice(0, 60);
    const result: StockPhotoResult = {
      imageUrl,
      attribution: `Photo by ${author} on Unsplash`,
      photoId: String(picked.id ?? "unsplash"),
    };
    setCache(query, result);
    return result;
  } catch (err) {
    console.warn("Unsplash fetch skipped:", err instanceof Error ? err.message : err);
    return null;
  }
}

/**
 * Enriches clips with optional Unsplash stock B-roll photos for cues that don't
 * already have a user-uploaded image. Never fails a job if Unsplash is unconfigured or rate-limited.
 */
export async function enrichClipsWithUnsplash(
  clips: ClipEDL[],
  accessKey: string | undefined,
): Promise<ClipEDL[]> {
  const key = accessKey?.trim();
  if (!key || clips.length === 0) return clips;

  let requestsUsed = 0;
  const localMemo = new Map<string, StockPhotoResult | null>();

  const out: ClipEDL[] = [];
  for (const clip of clips) {
    if (!clip.visualCues || clip.visualCues.length === 0) {
      out.push(clip);
      continue;
    }

    let upgradedForClip = 0;
    const nextCues = [...clip.visualCues];

    for (let i = 0; i < nextCues.length; i++) {
      if (upgradedForClip >= MAX_STOCK_CUES_PER_CLIP) break;
      const cue = nextCues[i]!;
      // Always respect user-uploaded photos!
      if (cue.imageUrl) continue;

      const candidateQuery =
        cue.stockQuery?.trim() ||
        (cue.type === "concept-card" ? cue.headline.trim() : "");
      const norm = normalizeQuery(candidateQuery);
      if (!norm || norm.length < 3) continue;

      let photo: StockPhotoResult | null;
      if (localMemo.has(norm)) {
        photo = localMemo.get(norm) ?? null;
      } else {
        if (requestsUsed >= MAX_REQUESTS_PER_JOB) continue;
        requestsUsed += 1;
        photo = await fetchUnsplashPhoto(norm, key);
        localMemo.set(norm, photo);
      }

      if (!photo) continue;
      nextCues[i] = {
        ...cue,
        type: "image-cutaway",
        layout: "fullscreen",
        imageUrl: photo.imageUrl,
        attribution: photo.attribution,
        stockQuery: norm,
      };
      upgradedForClip += 1;
    }

    out.push(upgradedForClip > 0 ? { ...clip, visualCues: nextCues } : clip);
  }

  return out;
}
