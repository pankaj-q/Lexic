import { NextResponse } from "next/server";
import { assertSafeId } from "@lexic/core";
import { getLexic } from "@/lib/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const lexic = getLexic();
  const styles = await lexic.store.listStyles();
  return NextResponse.json({
    styles: styles.map((s) => ({
      ...s,
      source: { ...s.source, refPath: null },
    })),
  });
}

export async function DELETE(req: Request) {
  const url = new URL(req.url);
  const rawId = url.searchParams.get("id");
  if (!rawId) {
    return NextResponse.json({ error: "Missing style id" }, { status: 400 });
  }
  try {
    const id = assertSafeId(rawId, "styleId");
    const lexic = getLexic();
    await lexic.store.deleteStyle(id);
    return NextResponse.json({ ok: true });
  } catch {
    return NextResponse.json({ error: "Invalid style id" }, { status: 400 });
  }
}
