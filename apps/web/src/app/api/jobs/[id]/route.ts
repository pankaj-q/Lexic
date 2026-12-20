import { NextResponse } from "next/server";
import { getLexic } from "@/lib/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(
  _req: Request,
  context: { params: Promise<{ id: string }> },
) {
  const { id } = await context.params;
  const lexic = getLexic();
  const job = await lexic.store.getJob(id);
  if (!job) {
    return NextResponse.json({ error: "Job not found" }, { status: 404 });
  }

  const enriched = {
    ...job,
    clips: job.clips.map((c) => ({
      ...c,
      previewVideoUrl: `/api/jobs/${job.id}/video`,
      renderedVideoUrl: c.renderedVideoPath
        ? `/api/jobs/${job.id}/clips/${c.clipId}/download`
        : undefined,
    })),
  };

  return NextResponse.json({ job: enriched });
}
