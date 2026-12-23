import fs from "node:fs";
import path from "node:path";

export type LLMProviderKind = "gemini" | "groq" | "openai-compat" | "ollama" | "mock";
export type ASRProviderKind = "groq-whisper" | "mlx-whisper" | "whisper-cpp" | "mock";

let envLoaded = false;

/**
 * Loads .env / .env.local from cwd or up to 3 parent directories (monorepo root)
 * without overwriting environment variables already set by the host/cloud runtime.
 */
function loadDotEnvIfPresent(): void {
  if (envLoaded) return;
  envLoaded = true;

  let dir = process.cwd();
  const candidates: string[] = [];
  for (let i = 0; i < 4; i++) {
    candidates.push(path.join(dir, ".env.local"));
    candidates.push(path.join(dir, ".env"));
    const parent = path.dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }

  for (const file of candidates) {
    if (!fs.existsSync(file)) continue;
    let content = "";
    try {
      content = fs.readFileSync(file, "utf8");
    } catch {
      continue;
    }
    for (const rawLine of content.split(/\r?\n/)) {
      const line = rawLine.trim();
      if (!line || line.startsWith("#")) continue;
      const eq = line.indexOf("=");
      if (eq <= 0) continue;
      const key = line.slice(0, eq).trim();
      if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) continue;
      if (process.env[key] !== undefined && process.env[key] !== "") continue;
      let val = line.slice(eq + 1).trim();
      if (
        (val.startsWith('"') && val.endsWith('"')) ||
        (val.startsWith("'") && val.endsWith("'"))
      ) {
        val = val.slice(1, -1);
      }
      process.env[key] = val;
    }
  }
}

export interface InstagramConfig {
  userId?: string;
  accessToken?: string;
  apiVersion: string;
  publicBaseUrl?: string;
}

export interface StockConfig {
  unsplashAccessKey?: string;
}

export interface LexicConfig {
  dataDir: string;
  exportDir?: string;
  llm: {
    provider: LLMProviderKind;
    model?: string;
    apiKey?: string;
    baseUrl?: string;
  };
  asr: {
    provider: ASRProviderKind;
    groqApiKey?: string;
    mlxWorkerUrl: string;
    workerApiKey?: string;
    whisperCppBin: string;
    whisperCppModel?: string;
  };
  instagram: InstagramConfig;
  stock: StockConfig;
}

export function loadConfigFromEnv(overrides?: Partial<LexicConfig>): LexicConfig {
  loadDotEnvIfPresent();
  const env = process.env;
  const rawLlm = (overrides?.llm?.provider ?? env.LLM_PROVIDER ?? "").toLowerCase();
  let llmProvider: LLMProviderKind = "gemini";
  if (
    rawLlm === "gemini" ||
    rawLlm === "groq" ||
    rawLlm === "openai-compat" ||
    rawLlm === "ollama" ||
    rawLlm === "mock"
  ) {
    llmProvider = rawLlm;
  } else if (!env.GEMINI_API_KEY && env.GROQ_API_KEY) {
    llmProvider = "groq";
  } else if (!env.GEMINI_API_KEY && env.LLM_BASE_URL && env.LLM_API_KEY) {
    llmProvider = "openai-compat";
  }

  const rawAsr = (overrides?.asr?.provider ?? env.ASR_PROVIDER ?? "groq-whisper").toLowerCase();
  const asrProvider: ASRProviderKind =
    rawAsr === "mlx-whisper" || rawAsr === "whisper-cpp" || rawAsr === "mock"
      ? rawAsr
      : "groq-whisper";

  const dataDir = path.resolve(
    overrides?.dataDir ?? env.LEXIC_DATA_DIR ?? path.join(process.cwd(), ".lexic-data"),
  );

  const apiKey =
    overrides?.llm?.apiKey ??
    (llmProvider === "gemini"
      ? env.GEMINI_API_KEY
      : llmProvider === "groq"
        ? env.GROQ_API_KEY
        : env.LLM_API_KEY);

  return {
    dataDir,
    exportDir: overrides?.exportDir ?? (env.LEXIC_EXPORT_DIR || undefined),
    llm: {
      provider: llmProvider,
      model: overrides?.llm?.model ?? (env.LLM_MODEL || undefined),
      apiKey: apiKey || undefined,
      baseUrl:
        overrides?.llm?.baseUrl ??
        (llmProvider === "ollama"
          ? env.OLLAMA_BASE_URL || "http://localhost:11434"
          : env.LLM_BASE_URL || undefined),
    },
    asr: {
      provider: asrProvider,
      groqApiKey: overrides?.asr?.groqApiKey ?? (env.GROQ_API_KEY || undefined),
      mlxWorkerUrl:
        overrides?.asr?.mlxWorkerUrl ?? env.MLX_WORKER_URL ?? "http://localhost:8000",
      workerApiKey: overrides?.asr?.workerApiKey ?? (env.WORKER_API_KEY || undefined),
      whisperCppBin: overrides?.asr?.whisperCppBin ?? env.WHISPER_CPP_BIN ?? "whisper-cli",
      whisperCppModel:
        overrides?.asr?.whisperCppModel ?? (env.WHISPER_CPP_MODEL || undefined),
    },
    instagram: {
      userId: overrides?.instagram?.userId ?? (env.INSTAGRAM_USER_ID || undefined),
      accessToken:
        overrides?.instagram?.accessToken ?? (env.INSTAGRAM_ACCESS_TOKEN || undefined),
      apiVersion:
        overrides?.instagram?.apiVersion ?? env.INSTAGRAM_API_VERSION ?? "v22.0",
      publicBaseUrl:
        overrides?.instagram?.publicBaseUrl ?? (env.PUBLIC_BASE_URL || undefined),
    },
    stock: {
      unsplashAccessKey:
        overrides?.stock?.unsplashAccessKey ?? (env.UNSPLASH_ACCESS_KEY || undefined),
    },
  };
}
