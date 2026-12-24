import { describe, expect, it } from "vitest";
import { SseAssembler, parseSseBuffer } from "../server/agent/sse.js";
import type { AgentEvent } from "../server/types.js";

function feed(raw: string, assembler: SseAssembler, split = 7): AgentEvent[] {
  const events: AgentEvent[] = [];
  let buffer = "";
  for (let i = 0; i < raw.length; i += split) {
    buffer += raw.slice(i, i + split);
    const parsed = parseSseBuffer(buffer);
    buffer = parsed.rest;
    for (const chunk of parsed.chunks) events.push(...assembler.push(chunk));
  }
  return events;
}

function chunk(delta: unknown, finish: string | null = null): string {
  return `data: ${JSON.stringify({ id: "1", choices: [{ index: 0, delta, finish_reason: finish }] })}\n\n`;
}

const RECORDED =
  chunk({ reasoning_content: "Let me " }) +
  chunk({ reasoning_content: "look." }) +
  chunk({ content: "I will check." }) +
  chunk({ tool_calls: [{ index: 0, id: "call_a", type: "function", function: { name: "shell", arguments: "" } }] }) +
  chunk({ tool_calls: [{ index: 0, function: { arguments: "{\"command\":" } }] }) +
  chunk({ tool_calls: [{ index: 0, function: { arguments: "\"git status\"}" } }] }) +
  chunk({}, "tool_calls") +
  "data: [DONE]\n\n";

describe("SSE tool-call assembly", () => {
  it("assembles reasoning, content and one call across split chunks", () => {
    const assembler = new SseAssembler();
    const events = feed(RECORDED, assembler, 11);
    const result = assembler.result();
    expect(result.reasoning).toBe("Let me look.");
    expect(result.content).toBe("I will check.");
    expect(result.finish).toBe("tool_calls");
    expect(result.calls).toHaveLength(1);
    expect(result.calls[0].id).toBe("call_a");
    expect(result.calls[0].name).toBe("shell");
    expect(JSON.parse(result.calls[0].arguments as string)).toEqual({ command: "git status" });

    const kinds = events.map((e) => e.kind);
    expect(kinds).toContain("reasoning");
    expect(kinds).toContain("delta");
    expect(kinds).toContain("tool_start");
    expect(kinds).toContain("tool_args");
    expect(kinds).not.toContain("tool_call");
  });

  it("assembles two calls by index", () => {
    const raw =
      chunk({ tool_calls: [{ index: 0, id: "a", function: { name: "read_file", arguments: "{\"path\":\"a\"}" } }] }) +
      chunk({ tool_calls: [{ index: 1, id: "b", function: { name: "grep", arguments: "{\"pattern\":\"x\"}" } }] }) +
      chunk({}, "tool_calls");
    const assembler = new SseAssembler();
    feed(raw, assembler, 5);
    const result = assembler.result();
    expect(result.calls.map((c) => c.id)).toEqual(["a", "b"]);
    expect(result.calls.map((c) => c.name)).toEqual(["read_file", "grep"]);
  });

  it("handles a chunk boundary inside a multibyte-safe event", () => {
    const assembler = new SseAssembler();
    const events = feed(RECORDED, assembler, 1);
    expect(assembler.result().calls).toHaveLength(1);
    expect(events.length).toBeGreaterThan(0);
  });

  it("ignores non-JSON and DONE events", () => {
    const { chunks } = parseSseBuffer("data: not json\n\ndata: [DONE]\n\ndata: {\"a\":1}\n\n");
    expect(chunks).toEqual([{ a: 1 }]);
  });
});
