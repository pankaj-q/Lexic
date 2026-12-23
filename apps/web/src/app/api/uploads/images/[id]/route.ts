import fs from "node:fs/promises";
import { NextResponse } from "next/server";
import { getLexic } from "@/lib/server";
import { resolveOwnerId } from "@/lib/supabase/server";
import { findOwnerImageFile } from "@/lib/userImages";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(
  _req: Request,
  context: { params: Promise<{ id: string }> },
) {
  const owner = await resolveOwnerId();
  if (!owner.ok) {
    return NextResponse.json({ error: "Please sign in first." }, { status: 401 });
  }

  const { id } = await context.params;
  let found: Awaited<ReturnType<typeof findOwnerImageFile>> = null;
  try {
    found = await findOwnerImageFile(getLexic().config.dataDir, owner.ownerId, id);
  } catch {
    return NextResponse.json({ error: "Invalid image id" }, { status: 400 });
  }

  if (!found) {
    return NextResponse.json({ error: "Image not found" }, { status: 404 });
  }

  const bytes = await fs.readFile(found.filePath);
  return new NextResponse(new Uint8Array(bytes), {
    status: 200,
    headers: {
      "Content-Type": found.mimeType,
      "Content-Length": String(bytes.byteLength),
      "Cache-Control": "private, max-age=3600",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
