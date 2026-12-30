import type { AgentEvent, ToolCall } from "../types.js";

export interface Assembled {
  content: string;
  reasoning: string;
  calls: ToolCall[];
  finish: string | null;
  /** The engine's own timing figures, sent on the finish chunk (`timings.prompt_ms` is its time to first token). */
  timings: Record<string, unknown> | null;
  /** Token counts of this request, when the server reports them. */
  usage: { promptTokens: number | null; completionTokens: number | null } | null;
  /** The answer carried tool-call markup Basalt could not parse (a dead tail). */
  deadMarkup: boolean;
}

/** Assembles OpenAI chat-completion SSE chunks into reasoning, content and tool calls. */
export class SseAssembler {
  private calls = new Map<number, { id: string; name: string; args: string }>();
  private content = "";
  private reasoning = "";
  private finish: string | null = null;
  private timings: Record<string, unknown> | null = null;
  private usage: { promptTokens: number | null; completionTokens: number | null } | null = null;

  push(chunk: unknown): AgentEvent[] {
    const events: AgentEvent[] = [];
    const whole = (chunk ?? {}) as Record<string, unknown>;
    // The finish chunk carries the engine's timings beside an empty delta.
    if (whole.timings && typeof whole.timings === "object") {
      this.timings = whole.timings as Record<string, unknown>;
    }
    const usage = whole.usage as Record<string, unknown> | undefined;
    if (usage && typeof usage === "object") {
      const promptTokens = typeof usage.prompt_tokens === "number" ? usage.prompt_tokens : null;
      const completionTokens = typeof usage.completion_tokens === "number" ? usage.completion_tokens : null;
      if (promptTokens !== null || completionTokens !== null) this.usage = { promptTokens, completionTokens };
    }
    const choice = (whole.choices as Array<Record<string, unknown>> | undefined)?.[0];
    if (!choice) return events;
    const delta = (choice.delta ?? {}) as Record<string, unknown>;

    if (typeof delta.reasoning_content === "string" && delta.reasoning_content) {
      this.reasoning += delta.reasoning_content;
      events.push({ kind: "reasoning", text: delta.reasoning_content });
    }
    if (typeof delta.content === "string" && delta.content) {
      this.content += delta.content;
      events.push({ kind: "delta", text: delta.content });
    }
    if (Array.isArray(delta.tool_calls)) {
      for (const raw of delta.tool_calls as Array<Record<string, unknown>>) {
        const idx = typeof raw.index === "number" ? raw.index : 0;
        let call = this.calls.get(idx);
        if (!call) {
          call = { id: typeof raw.id === "string" ? raw.id : `call_${idx}`, name: "", args: "" };
          this.calls.set(idx, call);
          events.push({ kind: "tool_start", call: { id: call.id, name: call.name, arguments: {} } });
        }
        if (typeof raw.id === "string") call.id = raw.id;
        const fn = raw.function as Record<string, unknown> | undefined;
        if (fn && typeof fn.name === "string" && fn.name) call.name = fn.name;
        if (fn && typeof fn.arguments === "string" && fn.arguments) {
          call.args += fn.arguments;
          events.push({
            kind: "tool_args",
            call: { id: call.id, name: call.name, arguments: {} },
            text: fn.arguments,
          });
        }
      }
    }
    if (typeof choice.finish_reason === "string") this.finish = choice.finish_reason;
    return events;
  }

  result(): Assembled {
    const calls = [...this.calls.entries()]
      .sort((a, b) => a[0] - b[0])
      .map(([, call]) => ({ id: call.id, name: call.name, arguments: call.args }));
    const deadMarkup = /<tool_call>|<function=|<parameter=/.test(this.content);
    return {
      content: this.content,
      reasoning: this.reasoning,
      calls,
      finish: this.finish,
      timings: this.timings,
      usage: this.usage,
      deadMarkup,
    };
  }
}

/**
 * Some templates fall back to writing the tool call as text
 * (`<tool_call><function=name><parameter=x>…</parameter></function></tool_call>`)
 * instead of native tool_calls. Parse those into real calls so the turn can continue.
 */
export function extractToolMarkup(content: string): { content: string; calls: ToolCall[] } {
  const calls: ToolCall[] = [];
  let seq = 0;
  const cleaned = content.replace(
    /<tool_call>\s*<function=([A-Za-z0-9_.\-:]+)>([\s\S]*?)<\/function>\s*(?:<\/tool_call>)?/g,
    (_match, rawName: string, body: string) => {
      const args: Record<string, unknown> = {};
      const parameter = /<parameter=([A-Za-z0-9_.\-:]+)>([\s\S]*?)<\/parameter>/g;
      let found: RegExpExecArray | null;
      while ((found = parameter.exec(body))) {
        const value = found[2].trim();
        try {
          args[found[1]] = JSON.parse(value);
        } catch {
          args[found[1]] = value;
        }
      }
      seq += 1;
      calls.push({ id: `call_markup_${seq}`, name: rawName, arguments: JSON.stringify(args) });
      return "";
    },
  );
  return { content: cleaned.trim(), calls };
}

/** Parses complete `data:` events from an SSE buffer, returning the JSON chunks and the remainder. */
export function parseSseBuffer(buffer: string): { chunks: unknown[]; rest: string } {
  const chunks: unknown[] = [];
  let rest = buffer;
  let index: number;
  while ((index = rest.indexOf("\n\n")) >= 0) {
    const raw = rest.slice(0, index);
    rest = rest.slice(index + 2);
    for (const line of raw.split("\n")) {
      if (!line.startsWith("data:")) continue;
      const data = line.slice(5).trim();
      if (!data || data === "[DONE]") continue;
      try {
        chunks.push(JSON.parse(data));
      } catch {
        /* a partial or non-JSON event is ignored */
      }
    }
  }
  return { chunks, rest };
}
