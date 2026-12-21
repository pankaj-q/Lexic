import { NextResponse } from "next/server";
import { serializeJobForWeb } from "@/lib/clipResponse";
import { getLexic } from "@/lib/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(
  _req: Request,
  context: { params: Promise<{ id: string }> },
) {
  const { id } = await context.params;
  const lexic = getLexic();
  try {
    const job = await lexic.store.getJob(id);
    if (!job) {
      return NextResponse.json({ error: "Job not found" }, { status: 404 });
    }
    return NextResponse.json({ job: serializeJobForWeb(job) });
  } catch {
    return NextResponse.json({ error: "Invalid job id" }, { status: 400 });
  }
}

export async function DELETE(
  _req: Request,
  context: { params: Promise<{ id: string }> },
) {
  const { id } = await context.params;
  const lexic = getLexic();
  try {
    await lexic.store.deleteJob(id);
    return NextResponse.json({ ok: true });
  } catch {
    return NextResponse.json({ error: "Invalid job id" }, { status: 400 });
  }
}
