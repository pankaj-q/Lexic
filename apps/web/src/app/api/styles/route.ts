import { NextResponse } from "next/server";
import { assertSafeId } from "@lexic/core";
import { deleteStyleForOwner, listStylesForOwner } from "@/lib/dataRepo";
import { resolveOwnerId } from "@/lib/supabase/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const owner = await resolveOwnerId();
  if (!owner.ok) {
    return NextResponse.json({ styles: [] });
  }
  const styles = await listStylesForOwner(owner.ownerId);
  return NextResponse.json({
    styles: styles.map((s) => ({
      ...s,
      source: { ...s.source, refPath: null },
    })),
  });
}

export async function DELETE(req: Request) {
  const owner = await resolveOwnerId();
  if (!owner.ok) {
    return NextResponse.json({ error: "Please sign in first." }, { status: 401 });
  }
  const url = new URL(req.url);
  const rawId = url.searchParams.get("id");
  if (!rawId) {
    return NextResponse.json({ error: "Missing style id" }, { status: 400 });
  }
  try {
    const id = assertSafeId(rawId, "styleId");
    await deleteStyleForOwner(id, owner.ownerId);
    return NextResponse.json({ ok: true });
  } catch {
    return NextResponse.json({ error: "Invalid style id" }, { status: 400 });
  }
}
