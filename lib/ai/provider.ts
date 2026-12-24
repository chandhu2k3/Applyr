// AI provider abstraction — deterministic first, AI only for genuinely
// ambiguous semantics. Free-first defaults to "no provider": zero cost, zero
// calls. Configure ONE of:
//   OLLAMA_MODEL=llama3.2            (local, free — OLLAMA_URL defaults to http://localhost:11434)
//   OPENAI_API_KEY=sk-…              (any OpenAI-compatible endpoint via OPENAI_BASE_URL + OPENAI_MODEL)
// Every call must return strict JSON; callers validate with Zod and fall back
// to deterministic/needs-you when invalid. Never send secrets or profile
// values in prompts.

export type AIRole =
  | "job-analysis" | "field-mapping" | "resume-selection" | "question-answering"
  | "form-interpretation" | "form-verification";

export interface AIProvider {
  readonly name: string;
  readonly available: boolean;
  completeJSON<T>(role: AIRole, system: string, user: string): Promise<T>;
}

export class UnavailableAIProvider implements AIProvider {
  readonly name = "none";
  readonly available = false;
  async completeJSON<T>(): Promise<T> {
    throw new Error("No AI provider configured (set OLLAMA_MODEL or OPENAI_API_KEY). Deterministic plan used.");
  }
}

const DEFAULT_TIMEOUT_MS = 20_000;

function parseJsonContent(content: unknown): unknown {
  if (typeof content !== "string" || !content.trim()) throw new Error("AI returned empty content");
  try {
    return JSON.parse(content);
  } catch {
    // Some models wrap JSON in ``` fences — tolerate that one cosmetic case.
    const m = content.match(/\{[\s\S]*\}/);
    if (!m) throw new Error("AI returned non-JSON content");
    return JSON.parse(m[0]);
  }
}

/** Ollama local chat API (free, private). `format: "json"` enforces JSON mode. */
export class OllamaProvider implements AIProvider {
  readonly name: string;
  readonly available = true;
  constructor(private opts: { model: string; url?: string; name?: string }) {
    this.name = opts.name ?? `ollama:${opts.model}`;
  }
  async completeJSON<T>(_role: AIRole, system: string, user: string): Promise<T> {
    const url = `${(this.opts.url ?? process.env.OLLAMA_URL ?? "http://localhost:11434").replace(/\/+$/, "")}/api/chat`;
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), DEFAULT_TIMEOUT_MS);
    try {
      const res = await fetch(url, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          model: this.opts.model, stream: false, format: "json",
          options: { temperature: 0 },
          messages: [{ role: "system", content: system }, { role: "user", content: user }],
        }),
        signal: ctrl.signal,
      });
      if (!res.ok) throw new Error(`Ollama HTTP ${res.status}`);
      const data = (await res.json()) as { message?: { content?: unknown } };
      return parseJsonContent(data.message?.content) as T;
    } finally {
      clearTimeout(timer);
    }
  }
}

/** OpenAI-compatible chat completions (works with OpenAI, OpenRouter, Groq…). */
export class OpenAICompatibleProvider implements AIProvider {
  readonly name: string;
  readonly available = true;
  constructor(private opts: { apiKey: string; model?: string; baseUrl?: string; name?: string }) {
    this.name = opts.name ?? `openai:${opts.model ?? "gpt-4o-mini"}`;
  }
  async completeJSON<T>(_role: AIRole, system: string, user: string): Promise<T> {
    const base = (this.opts.baseUrl ?? process.env.OPENAI_BASE_URL ?? "https://api.openai.com/v1").replace(/\/+$/, "");
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), DEFAULT_TIMEOUT_MS);
    try {
      const res = await fetch(`${base}/chat/completions`, {
        method: "POST",
        headers: { "content-type": "application/json", authorization: `Bearer ${this.opts.apiKey}` },
        body: JSON.stringify({
          model: this.opts.model ?? process.env.OPENAI_MODEL ?? "gpt-4o-mini",
          temperature: 0,
          response_format: { type: "json_object" },
          messages: [{ role: "system", content: system }, { role: "user", content: user }],
        }),
        signal: ctrl.signal,
      });
      if (!res.ok) throw new Error(`AI HTTP ${res.status}`);
      const data = (await res.json()) as { choices?: Array<{ message?: { content?: unknown } }> };
      return parseJsonContent(data.choices?.[0]?.message?.content) as T;
    } finally {
      clearTimeout(timer);
    }
  }
}

// Factory reads env; defaults to unavailable so `npm run dev` costs ₹0.
export function getAIProvider(): AIProvider {
  if (process.env.OLLAMA_MODEL) return new OllamaProvider({ model: process.env.OLLAMA_MODEL });
  if (process.env.OPENAI_API_KEY) {
    return new OpenAICompatibleProvider({
      apiKey: process.env.OPENAI_API_KEY,
      model: process.env.OPENAI_MODEL,
      baseUrl: process.env.OPENAI_BASE_URL,
    });
  }
  return new UnavailableAIProvider();
}

// Cost guard: caller must justify AI use. Deterministic success → never call.
export function shouldUseAI(deterministicFailed: boolean, taskComplexity: "low" | "high"): boolean {
  if (!deterministicFailed) return false;
  return taskComplexity === "high";
}
