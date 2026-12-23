import type { ClipEDL, JobRecord } from "@lexic/schema";
import { safeExternalHttpsUrl } from "@lexic/core";

/**
 * Strips internal server filesystem paths and validates external links before sending clips to browsers.
 */
export function serializeClipForWeb(jobId: string, clip: ClipEDL): ClipEDL {
  return {
    ...clip,
    sourceVideoPath: "",
    renderedVideoPath: undefined,
    visualCues: (clip.visualCues ?? []).map((vc) => ({
      ...vc,
      imageUrl:
        vc.imageUrl && /^\/api\/uploads\/images\/[a-zA-Z0-9_-]+$/.test(vc.imageUrl)
          ? vc.imageUrl
          : safeExternalHttpsUrl(vc.imageUrl),
    })),
    instagramPermalink: safeExternalHttpsUrl(clip.instagramPermalink),
    previewVideoUrl: `/api/jobs/${jobId}/video`,
    renderedVideoUrl: clip.renderedVideoPath
      ? `/api/jobs/${jobId}/clips/${clip.clipId}/download`
      : undefined,
  };
}

export function serializeJobForWeb(job: JobRecord): JobRecord {
  return {
    ...job,
    sourceVideoPath: "",
    clips: job.clips.map((c) => serializeClipForWeb(job.id, c)),
  };
}
