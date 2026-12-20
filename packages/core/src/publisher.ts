import type { ClipEDL } from "@lexic/schema";

export interface PublishResult {
  target: "instagram-reels";
  published: boolean;
  externalId?: string;
  permalink?: string;
  message: string;
}

export interface SocialPublisher {
  name: string;
  publishClip(clip: ClipEDL, caption?: string): Promise<PublishResult>;
}

/**
 * Phase 4 integration stub for Meta Instagram Graph API (Creator / Business accounts).
 */
export class InstagramReelsPublisherStub implements SocialPublisher {
  name = "instagram-reels";

  async publishClip(_clip: ClipEDL): Promise<PublishResult> {
    return {
      target: "instagram-reels",
      published: false,
      message:
        "Instagram Reels publishing is scheduled for Phase 4 (requires a Meta App + Instagram Creator/Business account OAuth connection).",
    };
  }
}
