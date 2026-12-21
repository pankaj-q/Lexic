import type { ClipEDL } from "@lexic/schema";

export interface PublishResult {
  target: "instagram-reels";
  published: boolean;
  externalId?: string;
  permalink?: string;
  message: string;
}

export interface PublishClipInput {
  clip: ClipEDL;
  videoUrl: string;
  caption?: string;
  shareToFeed?: boolean;
}

export interface SocialPublisher {
  readonly name: string;
  publishClip(input: PublishClipInput): Promise<PublishResult>;
}
