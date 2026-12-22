import { NextResponse } from "next/server";
import { assertAllowedExtension, assertWithinSize } from "@lexic/core";
import { getLexicForRequest, hasByokKeyInRequest } from "@/lib/byok";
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

const MAX_VOICE_BYTES = 15 * 1024 * 1024;

export async function POST(req: Request) {
  const owner = await resolveOwnerId();
  if (!owner.ok) {
    return NextResponse.json({ error: "Please sign in first." }, { status: 401 });
  }

  const limit = await checkRateLimit(req, "voice:transcribe", 20, 60_000);
  if (!limit.ok) {
    return NextResponse.json(
      { error: "Too many voice requests. Please slow down." },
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
    const form = await req.formData();
    const audio = form.get("audio");
    if (!(audio instanceof File)) {
      return NextResponse.json({ error: "No audio clip received." }, { status: 400 });
    }

    const fileName = audio.name || "command.webm";
    assertAllowedExtension(fileName, "audio");
    assertWithinSize(audio.size, MAX_VOICE_BYTES, "Voice audio");

    const buffer = Buffer.from(await audio.arrayBuffer());
    const lexic = getLexicForRequest(req);
    const result = await lexic.transcribeVoiceCommand({
      buffer,
      fileName,
      mimeType: audio.type || "audio/webm",
    });

    return NextResponse.json(result);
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
    const message = err instanceof Error ? err.message : "Voice transcription failed";
    const isValidation = /unsupported|exceeds|empty/i.test(message);
    return NextResponse.json({ error: message }, { status: isValidation ? 400 : 500 });
  }
}
