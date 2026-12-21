import type { ClipEDL } from "@lexic/schema";

/**
 * Adds browser-reachable preview/download URLs to a ClipEDL returned by web API routes.
 */
export function serializeClipForWeb(jobId: string, clip: ClipEDL): ClipEDL {
  return {
    ...clip,
    previewVideoUrl: `/api/jobs/${jobId}/video`,
    renderedVideoUrl: clip.renderedVideoPath
      ? `/api/jobs/${jobId}/clips/${clip.clipId}/download`
      : undefined,
  };
}
