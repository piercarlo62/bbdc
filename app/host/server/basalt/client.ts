import type { Logger } from "../logger.js";

export interface ChatCompletionRequest {
  model: string;
  messages: unknown[];
  tools?: unknown[];
  stream: boolean;
  session_id?: string;
  reasoning_effort?: string;
  reasoning_budget_tokens?: number;
  chat_template_kwargs?: { enable_thinking?: boolean };
  temperature?: number;
  top_p?: number;
  top_k?: number;
  repetition_penalty?: number;
  seed?: number;
  max_tokens?: number;
  signal?: AbortSignal;
}

export class BasaltError extends Error {
  constructor(
    message: string,
    public status: number = 0,
    public body: string = "",
  ) {
    super(message);
    this.name = "BasaltError";
  }
}

/** HTTP header values must be Latin-1; drop anything else (a pasted ellipsis, a smart quote). */
export function sanitizeApiKey(key: string): string {
  let out = "";
  for (const ch of key) {
    const code = ch.charCodeAt(0);
    if (code >= 32 && code <= 255) out += ch;
  }
  return out;
}

export class BasaltClient {
  constructor(
    private base: string,
    private apiKey: string,
    private logger?: Logger,
  ) {}

  private headers(json = true): Record<string, string> {
    const headers: Record<string, string> = {};
    if (json) headers["Content-Type"] = "application/json";
    const apiKey = sanitizeApiKey(this.apiKey);
    if (apiKey) {
      headers["Authorization"] = `Bearer ${apiKey}`;
      headers["x-api-key"] = apiKey;
    }
    return headers;
  }

  private url(path: string): string {
    return this.base.replace(/\/$/, "") + path;
  }

  async getJSON<T = unknown>(path: string, timeoutMs = 15000): Promise<T> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetch(this.url(path), { headers: this.headers(false), signal: controller.signal });
      if (!res.ok) {
        const body = await res.text().catch(() => "");
        throw new BasaltError(`GET ${path} -> ${res.status}`, res.status, body);
      }
      return (await res.json()) as T;
    } finally {
      clearTimeout(timer);
    }
  }

  async postJSON<T = unknown>(path: string, body: unknown, timeoutMs = 30000): Promise<T> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetch(this.url(path), {
        method: "POST",
        headers: this.headers(true),
        body: JSON.stringify(body ?? {}),
        signal: controller.signal,
      });
      const text = await res.text();
      if (!res.ok) {
        throw new BasaltError(`POST ${path} -> ${res.status}: ${text.slice(0, 300)}`, res.status, text);
      }
      try {
        return JSON.parse(text) as T;
      } catch {
        return text as unknown as T;
      }
    } finally {
      clearTimeout(timer);
    }
  }

  /** Streaming chat completion. Returns the raw response; the caller reads SSE from `body`. */
  async chatCompletion(req: ChatCompletionRequest): Promise<Response> {
    const { signal: _omit, ...body } = req;
    this.logger?.info(`POST /v1/chat/completions model=${req.model} stream=${req.stream}`);
    const mediaParts = req.messages
      .filter((message) => Array.isArray((message as { content?: unknown }).content))
      .map((message) => {
        const role = (message as { role?: string }).role ?? "?";
        const types = (message as { content: Array<{ type?: string }> }).content.map((part) => part.type ?? "?");
        return `${role}:${types.join("+")}`;
      });
    if (mediaParts.length) this.logger?.info(`media parts: ${mediaParts.join(" | ")}`);
    const res = await fetch(this.url("/v1/chat/completions"), {
      method: "POST",
      headers: this.headers(true),
      body: JSON.stringify(body),
      signal: req.signal,
    });
    if (!res.ok) {
      const text = await res.text().catch(() => "");
      throw new BasaltError(`chat completion -> ${res.status}: ${text.slice(0, 300)}`, res.status, text);
    }
    return res;
  }

  /** Render the chat template without generating; used to measure a prompt. */
  async applyTemplate(messages: unknown[], tools?: unknown[]): Promise<string> {
    const body = (await this.postJSON("/apply-template", { messages, tools: tools ?? [] }, 60_000)) as {
      prompt?: string;
    };
    return body.prompt ?? "";
  }

  /** Token ids for a string, with special-token text read as its token. */
  async tokenize(content: string): Promise<number[]> {
    const body = (await this.postJSON("/tokenize", { content, parse_special: true }, 60_000)) as { tokens?: number[] };
    return Array.isArray(body.tokens) ? body.tokens : [];
  }

  /** Non-streaming chat completion, for compaction summaries. */
  async chatJson(req: Omit<ChatCompletionRequest, "stream" | "signal">): Promise<Record<string, unknown>> {
    const res = await fetch(this.url("/v1/chat/completions"), {
      method: "POST",
      headers: this.headers(true),
      body: JSON.stringify({ ...req, stream: false }),
    });
    const text = await res.text();
    if (!res.ok) throw new BasaltError(`chat completion -> ${res.status}: ${text.slice(0, 300)}`, res.status, text);
    return JSON.parse(text) as Record<string, unknown>;
  }

  health(): Promise<Record<string, unknown>> {
    // A busy server under memory pressure can stall for seconds; give it room before calling it down.
    return this.getJSON("/health", 15_000);
  }

  models(): Promise<unknown> {
    return this.getJSON("/v1/models", 5000);
  }

  status(): Promise<unknown> {
    return this.getJSON("/v1/status", 5000);
  }

  metrics(): Promise<string> {
    return this.getJSON("/metrics", 5000) as Promise<string>;
  }

  async control(kind: "load" | "unload" | "sleep" | "wake", model?: string, timeoutMs = 120_000): Promise<unknown> {
    return this.postJSON(`/v1/${kind}`, model ? { model } : {}, timeoutMs);
  }
}
