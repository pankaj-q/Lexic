import {
  assertPublicHttpsUrl,
  Lexic,
  type LLMProviderKind,
  type LexicConfig,
} from "@lexic/core";
import { getLexic } from "./server";

export function hasByokKeyInRequest(req: Request): boolean {
  return Boolean(
    req.headers.get("x-lexic-llm-key")?.trim() ||
      req.headers.get("x-lexic-groq-key")?.trim(),
  );
}

/**
 * Returns a request-scoped Lexic instance using the visitor's own BYOK API keys when provided,
 * without ever persisting or logging those keys on the server.
 */
export function getLexicForRequest(req: Request): Lexic {
  const base = getLexic();
  const llmKey = req.headers.get("x-lexic-llm-key")?.trim();
  const rawProvider = req.headers.get("x-lexic-llm-provider")?.trim().toLowerCase();
  const llmModel = req.headers.get("x-lexic-llm-model")?.trim();
  const llmBaseUrl = req.headers.get("x-lexic-llm-base-url")?.trim();
  const groqKey = req.headers.get("x-lexic-groq-key")?.trim();

  if (!llmKey && !groqKey) {
    return base;
  }

  let validatedBaseUrl: string | undefined;
  if (rawProvider === "openai-compat" && llmBaseUrl) {
    validatedBaseUrl = assertPublicHttpsUrl(llmBaseUrl).toString();
  }

  const overrides: Partial<LexicConfig> = {
    dataDir: base.config.dataDir,
    llm: {
      ...base.config.llm,
      ...(llmKey &&
      (rawProvider === "gemini" ||
        rawProvider === "groq" ||
        rawProvider === "openai-compat")
        ? {
            provider: rawProvider as LLMProviderKind,
            apiKey: llmKey,
            ...(llmModel ? { model: llmModel } : {}),
            ...(validatedBaseUrl ? { baseUrl: validatedBaseUrl } : {}),
          }
        : {}),
    },
    asr: {
      ...base.config.asr,
      ...(groqKey ? { groqApiKey: groqKey, provider: "groq-whisper" as const } : {}),
    },
  };

  return new Lexic(overrides);
}
