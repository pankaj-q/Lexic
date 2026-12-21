import type { ClipEDL } from "@lexic/schema";
import type { InstagramConfig } from "../config.js";
import type { PublishClipInput, PublishResult, SocialPublisher } from "../publisher.js";

export interface InstagramStatus {
  configured: boolean;
  missingEnv: string[];
  apiVersion: string;
}

export interface InstagramPublisherOptions {
  config: InstagramConfig;
  fetchImpl?: typeof fetch;
  pollIntervalMs?: number;
  maxPollAttempts?: number;
}

const DEFAULT_HASHTAGS: Record<string, string[]> = {
  hi: ["#hindipodcast", "#hindireels", "#shorts", "#viralreels"],
  hinglish: ["#hinglish", "#indianpodcast", "#reelsindia", "#shorts"],
  en: ["#podcastclips", "#reels", "#shorts", "#talkinghead"],
  auto: ["#podcastclips", "#reels", "#shorts", "#lexic"],
};

export function getInstagramStatus(config: InstagramConfig): InstagramStatus {
  const missingEnv: string[] = [];
  if (!config.userId) missingEnv.push("INSTAGRAM_USER_ID");
  if (!config.accessToken) missingEnv.push("INSTAGRAM_ACCESS_TOKEN");
  return {
    configured: missingEnv.length === 0,
    missingEnv,
    apiVersion: config.apiVersion,
  };
}

/**
 * Generates a clean, ready-to-post Instagram Reels caption without extra LLM cost.
 */
export function buildInstagramCaption(clip: ClipEDL): string {
  const baseTags = DEFAULT_HASHTAGS[clip.language] ?? DEFAULT_HASHTAGS.auto!;
  const extraTag = clip.blueprint.id
    .replace(/[^a-z0-9]/gi, "")
    .toLowerCase();
  const tags = extraTag ? [...baseTags, `#${extraTag}`] : baseTags;
  const lines = [clip.title.trim(), "", clip.hookReason.trim(), "", tags.join(" ")];
  return lines.join("\n").slice(0, 2200);
}

function validatePublicHttpsUrl(rawUrl: string): void {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error("Instagram Reels requires a valid public HTTPS videoUrl.");
  }
  const host = parsed.hostname.toLowerCase();
  const isLocal = host === "localhost" || host === "127.0.0.1" || host.endsWith(".local");
  if (parsed.protocol !== "https:" || isLocal) {
    throw new Error(
      "Instagram Graph API cannot fetch localhost/HTTP videos. Host the rendered MP4 on HTTPS (e.g., Cloudflare R2 or your deployed domain).",
    );
  }
}

/**
 * Meta Instagram Graph API publisher for Creator and Business accounts.
 * Flow: create REELS container -> poll until FINISHED -> publish container -> fetch permalink.
 */
export class InstagramReelsPublisher implements SocialPublisher {
  readonly name = "instagram-reels";
  private readonly fetchFn: typeof fetch;
  private readonly pollIntervalMs: number;
  private readonly maxPollAttempts: number;

  constructor(private readonly opts: InstagramPublisherOptions) {
    this.fetchFn = opts.fetchImpl ?? fetch;
    this.pollIntervalMs = opts.pollIntervalMs ?? 2500;
    this.maxPollAttempts = opts.maxPollAttempts ?? 24;
  }

  private get graphBase(): string {
    return `https://graph.facebook.com/${this.opts.config.apiVersion}`;
  }

  private assertConfigured(): { userId: string; accessToken: string } {
    const status = getInstagramStatus(this.opts.config);
    if (!status.configured) {
      throw new Error(
        `Instagram publishing is not configured. Missing env: ${status.missingEnv.join(", ")} (requires an Instagram Creator or Business account).`,
      );
    }
    return {
      userId: this.opts.config.userId!,
      accessToken: this.opts.config.accessToken!,
    };
  }

  private async postForm(url: string, params: Record<string, string>): Promise<Record<string, unknown>> {
    const res = await this.fetchFn(url, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams(params).toString(),
    });
    const data = (await res.json()) as Record<string, unknown>;
    if (!res.ok) {
      const errObj = data.error as { message?: string } | undefined;
      throw new Error(`Instagram API ${res.status}: ${errObj?.message ?? JSON.stringify(data)}`);
    }
    return data;
  }

  private async waitUntilReady(creationId: string, accessToken: string): Promise<void> {
    for (let attempt = 0; attempt < this.maxPollAttempts; attempt++) {
      const url = `${this.graphBase}/${encodeURIComponent(creationId)}?fields=status_code,status&access_token=${encodeURIComponent(accessToken)}`;
      const res = await this.fetchFn(url);
      const data = (await res.json()) as {
        status_code?: string;
        status?: string;
        error?: { message?: string };
      };
      if (!res.ok) {
        throw new Error(`Instagram status poll ${res.status}: ${data.error?.message ?? "unknown error"}`);
      }
      if (data.status_code === "FINISHED" || data.status_code === "PUBLISHED") {
        return;
      }
      if (data.status_code === "ERROR" || data.status_code === "EXPIRED") {
        throw new Error(`Instagram rejected Reel media container (${data.status_code}): ${data.status ?? "processing error"}`);
      }
      if (this.pollIntervalMs > 0) {
        await new Promise((r) => setTimeout(r, this.pollIntervalMs));
      }
    }
    throw new Error("Timed out waiting for Instagram to process the Reel container.");
  }

  async publishClip(input: PublishClipInput): Promise<PublishResult> {
    const { userId, accessToken } = this.assertConfigured();
    validatePublicHttpsUrl(input.videoUrl);

    const caption = input.caption?.trim() || buildInstagramCaption(input.clip);
    const createData = await this.postForm(
      `${this.graphBase}/${encodeURIComponent(userId)}/media`,
      {
        media_type: "REELS",
        video_url: input.videoUrl,
        caption,
        share_to_feed: String(input.shareToFeed !== false),
        access_token: accessToken,
      },
    );

    const creationId = typeof createData.id === "string" ? createData.id : "";
    if (!creationId) {
      throw new Error("Instagram API did not return a media container id.");
    }

    await this.waitUntilReady(creationId, accessToken);

    const pubData = await this.postForm(
      `${this.graphBase}/${encodeURIComponent(userId)}/media_publish`,
      {
        creation_id: creationId,
        access_token: accessToken,
      },
    );

    const mediaId = typeof pubData.id === "string" ? pubData.id : creationId;
    let permalink: string | undefined;

    try {
      const pRes = await this.fetchFn(
        `${this.graphBase}/${encodeURIComponent(mediaId)}?fields=permalink&access_token=${encodeURIComponent(accessToken)}`,
      );
      if (pRes.ok) {
        const pData = (await pRes.json()) as { permalink?: string };
        permalink = pData.permalink;
      }
    } catch {
      // Non-fatal: Reel is already published even if permalink fetch fails
    }

    return {
      target: "instagram-reels",
      published: true,
      externalId: mediaId,
      permalink,
      message: "Published to Instagram Reels.",
    };
  }
}
