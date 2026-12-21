import { NextResponse } from "next/server";
import { getLexic } from "@/lib/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const lexic = getLexic();
  const styles = await lexic.store.listStyles();
  return NextResponse.json({ styles });
}

export async function DELETE(req: Request) {
  const url = new URL(req.url);
  const id = url.searchParams.get("id");
  if (!id) {
    return NextResponse.json({ error: "Missing style id" }, { status: 400 });
  }
  const lexic = getLexic();
  await lexic.store.deleteStyle(id);
  return NextResponse.json({ ok: true });
}
