import { NextResponse } from "next/server";
import { getLexicForRequest, hasByokKeyInRequest } from "@/lib/byok";
import { serializeClipForWeb } from "@/lib/clipResponse";
import { getJobForOwner, syncJobToDb } from "@/lib/dataRepo";
import {
  checkRateLimit,
  formatResetDuration,
  getSharedAiCooldown,
  isProviderQuotaError,
  markSharedAiCooldown,
} from "@/lib/rateLimit";
import { resolveOwnerId } from "@/lib/supabase/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_COMMAND_CHARS = 500;

export async function POST(
  req: Request,
  context: { params: Promise<{ id: string; clipId: string }> },
) {
  const owner = await resolveOwnerId();
  if (!owner.ok) {
    return NextResponse.json({ error: "Please sign in first." }, { status: 401 });
  }

  const limit = await checkRateLimit(req, "clips:command", 30, 60_000);
  if (!limit.ok) {
    return NextResponse.json(
      { error: "Too many edit commands. Please wait a moment." },
      { status: 429, headers: { "Retry-After": String(limit.retryAfterSec) } },
    );
  }

  const usingByok = hasByokKeyInRequest(req);
  if (!usingByok) {
    const cooldown = await getSharedAiCooldown();
    if (cooldown > 0) {
      return NextResponse.json(
        {
          error: `Shared free AI quota is reached. Try again in ${formatResetDuration(cooldown)}, or add your own free key via Keys.`,
        },
        { status: 429, headers: { "Retry-After": String(cooldown) } },
      );
    }
  }

  try {
    const { id, clipId } = await context.params;
    const owned = await getJobForOwner(id, owner.ownerId);
    if (!owned) {
      return NextResponse.json({ error: "Job not found" }, { status: 404 });
    }
    const body = (await req.json()) as { command?: string };
    const command = String(body.command ?? "").trim();
    if (!command) {
      return NextResponse.json(
        { error: "Please enter a command for Lexic." },
        { status: 400 },
      );
    }
    if (command.length > MAX_COMMAND_CHARS) {
      return NextResponse.json(
        { error: `Command must be under ${MAX_COMMAND_CHARS} characters.` },
        { status: 400 },
      );
    }

    const lexic = getLexicForRequest(req);
    const { job, clip, patch } = await lexic.applyCommand(id, clipId, command);
    await syncJobToDb(job, owner.ownerId);
    return NextResponse.json({ clip: serializeClipForWeb(id, clip), patch });
  } catch (err) {
    if (!usingByok && isProviderQuotaError(err)) {
      const cooldown = await markSharedAiCooldown(err);
      return NextResponse.json(
        {
          error: `Shared free AI quota is reached. Try again in ${formatResetDuration(cooldown)}, or add your own free key via Keys.`,
        },
        { status: 429, headers: { "Retry-After": String(cooldown) } },
      );
    }
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to apply command" },
      { status: 500 },
    );
  }
}
