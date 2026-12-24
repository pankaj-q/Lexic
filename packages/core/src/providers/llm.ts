import type { LexicConfig } from "../config.js";

export interface LLMImagePart {
  mimeType: string;
  base64: string;
}

export interface LLMJsonRequest {
  system: string;
  user: string;
  temperature?: number;
  images?: LLMImagePart[];
}

export interface LLMClient {
  name: string;
  supportsVision?: boolean;
  completeJson(req: LLMJsonRequest): Promise<unknown>;
}

function extractJsonObject(raw: string): unknown {
  const trimmed = raw.trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced?.[1]?.trim() ?? trimmed;
  try {
    return JSON.parse(candidate);
  } catch {
    const first = candidate.indexOf("{");
    const last = candidate.lastIndexOf("}");
    if (first >= 0 && last > first) {
      return JSON.parse(candidate.slice(first, last + 1));
    }
    throw new Error(`Model did not return valid JSON: ${trimmed.slice(0, 240)}`);
  }
}

class GeminiLLMClient implements LLMClient {
  name: string;
  supportsVision = true;
  constructor(
    private readonly apiKey: string,
    private readonly model = "gemini-2.5-flash",
  ) {
    this.name = `gemini:${model}`;
  }

  async completeJson(req: LLMJsonRequest): Promise<unknown> {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(this.model)}:generateContent`;
    const userParts: Array<
      { text: string } | { inlineData: { mimeType: string; data: string } }
    > = [{ text: req.user }];
    for (const img of req.images ?? []) {
      userParts.push({
        inlineData: { mimeType: img.mimeType, data: img.base64 },
      });
    }
    const res = await fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-goog-api-key": this.apiKey,
      },
      signal: AbortSignal.timeout(req.images?.length ? 60_000 : 45_000),
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: req.system }] },
        contents: [{ role: "user", parts: userParts }],
        generationConfig: {
          temperature: req.temperature ?? 0.3,
          responseMimeType: "application/json",
        },
      }),
    });
    if (!res.ok) {
      throw new Error(`Gemini API ${res.status}: ${await res.text()}`);
    }
    const data = (await res.json()) as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
    };
    const text = data.candidates?.[0]?.content?.parts?.[0]?.text ?? "";
    return extractJsonObject(text);
  }
}

class OpenAICompatLLMClient implements LLMClient {
  name: string;
  supportsVision: boolean;
  constructor(
    private readonly baseUrl: string,
    private readonly apiKey: string,
    private readonly model: string,
    label: string,
  ) {
    this.name = `${label}:${model}`;
    this.supportsVision = label !== "groq" || /vision|scout|maverick/i.test(model);
  }

  async completeJson(req: LLMJsonRequest): Promise<unknown> {
    const endpoint = `${this.baseUrl.replace(/\/$/, "")}/chat/completions`;
    const useImages = this.supportsVision && Boolean(req.images?.length);
    const userContent = useImages
      ? [
          { type: "text", text: req.user },
          ...(req.images ?? []).map((img) => ({
            type: "image_url",
            image_url: { url: `data:${img.mimeType};base64,${img.base64}` },
          })),
        ]
      : req.user;
    const res = await fetch(endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${this.apiKey}`,
      },
      signal: AbortSignal.timeout(useImages ? 60_000 : 45_000),
      body: JSON.stringify({
        model: this.model,
        temperature: req.temperature ?? 0.3,
        response_format: { type: "json_object" },
        messages: [
          { role: "system", content: req.system },
          { role: "user", content: userContent },
        ],
      }),
    });
    if (!res.ok) {
      throw new Error(`LLM API ${res.status} (${this.name}): ${await res.text()}`);
    }
    const data = (await res.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    const text = data.choices?.[0]?.message?.content ?? "";
    return extractJsonObject(text);
  }
}

class OllamaLLMClient implements LLMClient {
  name: string;
  constructor(
    private readonly baseUrl: string,
    private readonly model = "qwen2.5:7b-instruct",
  ) {
    this.name = `ollama:${model}`;
  }

  async completeJson(req: LLMJsonRequest): Promise<unknown> {
    const endpoint = `${this.baseUrl.replace(/\/$/, "")}/api/chat`;
    const res = await fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      signal: AbortSignal.timeout(60_000),
      body: JSON.stringify({
        model: this.model,
        stream: false,
        format: "json",
        options: { temperature: req.temperature ?? 0.3 },
        messages: [
          { role: "system", content: req.system },
          { role: "user", content: req.user },
        ],
      }),
    });
    if (!res.ok) {
      throw new Error(`Ollama API ${res.status}: ${await res.text()}`);
    }
    const data = (await res.json()) as { message?: { content?: string } };
    return extractJsonObject(data.message?.content ?? "");
  }
}

export function createLLMClient(config: LexicConfig): LLMClient | null {
  const { provider, model, apiKey, baseUrl } = config.llm;

  if (provider === "mock") {
    return null;
  }
  if (provider === "gemini" && apiKey) {
    return new GeminiLLMClient(apiKey, model ?? "gemini-2.5-flash");
  }
  if (provider === "groq" && apiKey) {
    return new OpenAICompatLLMClient(
      "https://api.groq.com/openai/v1",
      apiKey,
      model ?? "llama-3.3-70b-versatile",
      "groq",
    );
  }
  if (provider === "openai-compat" && baseUrl && apiKey && model) {
    return new OpenAICompatLLMClient(baseUrl, apiKey, model, "openai-compat");
  }
  if (provider === "ollama") {
    return new OllamaLLMClient(baseUrl ?? "http://localhost:11434", model ?? "qwen2.5:7b-instruct");
  }
  return null;
}
