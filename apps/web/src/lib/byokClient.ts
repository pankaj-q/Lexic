export interface ByokSettings {
  llmProvider: "default" | "gemini" | "groq" | "openai-compat";
  llmKey: string;
  llmModel: string;
  llmBaseUrl: string;
  groqAsrKey: string;
  rememberLocal: boolean;
}

export const BYOK_STORAGE_KEY = "lexic_byok_settings";

export function readStoredByok(): ByokSettings | null {
  if (typeof window === "undefined") return null;
  try {
    const raw =
      window.sessionStorage.getItem(BYOK_STORAGE_KEY) ??
      window.localStorage.getItem(BYOK_STORAGE_KEY);
    return raw ? (JSON.parse(raw) as ByokSettings) : null;
  } catch {
    return null;
  }
}

export function buildByokHeaders(): Record<string, string> {
  const cfg = readStoredByok();
  if (!cfg) return {};
  const headers: Record<string, string> = {};
  if (cfg.llmProvider !== "default" && cfg.llmKey.trim()) {
    headers["x-lexic-llm-provider"] = cfg.llmProvider;
    headers["x-lexic-llm-key"] = cfg.llmKey.trim();
    if (cfg.llmModel.trim()) headers["x-lexic-llm-model"] = cfg.llmModel.trim();
    if (cfg.llmBaseUrl.trim()) headers["x-lexic-llm-base-url"] = cfg.llmBaseUrl.trim();
  }
  if (cfg.groqAsrKey.trim()) {
    headers["x-lexic-groq-key"] = cfg.groqAsrKey.trim();
  }
  return headers;
}
