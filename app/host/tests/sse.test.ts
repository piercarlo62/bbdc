import { describe, expect, it } from "vitest";
import { SseAssembler, extractToolMarkup, parseSseBuffer } from "../server/agent/sse.js";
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

  it("keeps the engine timings of the finish chunk, split across reads", () => {
    const raw =
      chunk({ content: "done" }) +
      `data: ${JSON.stringify({
        id: "1",
        choices: [{ index: 0, delta: {}, finish_reason: "stop" }],
        usage: { prompt_tokens: 12, completion_tokens: 3, total_tokens: 15 },
        timings: { prompt_ms: 842.6, predicted_ms: 510.2, predicted_per_second: 5.9 },
      })}\n\n`;
    const assembler = new SseAssembler();
    feed(raw, assembler, 13);
    expect(assembler.result().timings?.prompt_ms).toBe(842.6);
  });

  it("ignores non-JSON and DONE events", () => {
    const { chunks } = parseSseBuffer("data: not json\n\ndata: [DONE]\n\ndata: {\"a\":1}\n\n");
    expect(chunks).toEqual([{ a: 1 }]);
  });
});

describe("text tool markup fallback", () => {
  it("parses a written-out tool call into a real call and cleans the text", () => {
    const text =
      "Cerco la sitemap.\n<tool_call>\n<function=mcp__Playwright__browser_navigate>\n<parameter=url>\nhttps://seedcamp.com/sitemap.xml\n</parameter>\n</function>\n</tool_call>";
    const { content, calls } = extractToolMarkup(text);
    expect(content).toBe("Cerco la sitemap.");
    expect(calls).toHaveLength(1);
    expect(calls[0].name).toBe("mcp__Playwright__browser_navigate");
    expect(JSON.parse(calls[0].arguments as string)).toEqual({ url: "https://seedcamp.com/sitemap.xml" });
  });

  it("parses several calls and JSON parameters", () => {
    const text =
      '<tool_call><function=read_file><parameter=path>"a.ts"</parameter><parameter=offset>2</parameter></function></tool_call>' +
      "<tool_call><function=grep><parameter=pattern>x</parameter></function></tool_call>";
    const { content, calls } = extractToolMarkup(text);
    expect(content).toBe("");
    expect(calls.map((call) => call.name)).toEqual(["read_file", "grep"]);
    expect(JSON.parse(calls[0].arguments as string)).toEqual({ path: "a.ts", offset: 2 });
  });

  it("leaves ordinary answers alone", () => {
    const { content, calls } = extractToolMarkup("Ho finito, ecco il riassunto.");
    expect(content).toBe("Ho finito, ecco il riassunto.");
    expect(calls).toHaveLength(0);
  });
});
