import { describe, expect, it } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { maybeCompact } from "../server/agent/compaction.js";
import { defaultConfig } from "../server/config.js";
import { ChatStore } from "../server/store.js";
import type { BasaltClient } from "../server/basalt/client.js";
import type { Logger } from "../server/logger.js";
import type { Chat, ChatMessage, McvConfig } from "../server/types.js";

const logger = {
  info() {}, warn() {}, error() {}, raw() {}, tail() { return []; }, subscribe() { return () => {}; },
} as unknown as Logger;

/** maxContext 100k, threshold 50% → limit 50k, reserve 12k, so ~38k tokens are enough to trigger. */
const BIG_WINDOW = 100_000;

function fakeClient(tokens: number, summary = "the summary"): BasaltClient {
  return {
    applyTemplate: async () => "x".repeat(tokens),
    tokenize: async () => new Array(tokens).fill(1),
    chatJson: async () => ({
      choices: [{ message: { content: summary } }],
    }),
  } as unknown as BasaltClient;
}

function configWith(maxContext: number, patch: Partial<McvConfig["chat"]["compaction"]> = {}): McvConfig {
  return {
    ...defaultConfig(),
    models: [{ model: path.join(os.tmpdir(), "m.basalt"), alias: "m", gpu: "0", kv: "int8", maxContext, vision: "off" }],
    chat: {
      ...defaultConfig().chat,
      compaction: { enabled: true, thresholdPct: 50, keepLast: 2, mode: "summarize", ...patch },
    },
  };
}

function chatWith(messages: ChatMessage[], dir: string): { chat: Chat; store: ChatStore } {
  const store = new ChatStore(dir);
  const chat = store.create({ workspace: dir, mode: "manual" });
  chat.messages = messages;
  return { chat, store };
}

describe("chat compaction", () => {
  it("replaces old messages with a summary once the threshold is passed", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "mcv-compact-"));
    const { chat, store } = chatWith(
      Array.from({ length: 10 }, (_, i) => ({ role: "user" as const, content: `message ${i}` })),
      dir,
    );
    const result = await maybeCompact(chat, configWith(BIG_WINDOW), fakeClient(40_000), logger, (c) => store.save(c));
    expect(result.compacted).toBe(true);
    expect(result.removed).toBe(8);
    expect(chat.messages).toHaveLength(3);
    expect(chat.messages[0].content).toContain("the summary");
    expect(chat.messages[1].content).toBe("message 8");
    expect(chat.messages[2].content).toBe("message 9");
  });

  it("does nothing under the threshold", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "mcv-compact-"));
    const { chat, store } = chatWith([{ role: "user", content: "hi" }], dir);
    const result = await maybeCompact(
      chat,
      configWith(BIG_WINDOW, { thresholdPct: 90 }),
      fakeClient(10),
      logger,
      (c) => store.save(c),
    );
    expect(result.compacted).toBe(false);
    expect(chat.messages).toHaveLength(1);
  });

  it("compacts a chat shorter than keepLast instead of doing nothing forever", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "mcv-compact-"));
    const { chat, store } = chatWith(
      [
        { role: "user", content: "first question ".repeat(500) },
        { role: "assistant", content: "first answer ".repeat(500) },
        { role: "user", content: "second question ".repeat(500) },
      ],
      dir,
    );
    const result = await maybeCompact(
      chat,
      configWith(BIG_WINDOW, { keepLast: 6 }),
      fakeClient(40_000),
      logger,
      (c) => store.save(c),
    );
    expect(result.compacted).toBe(true);
    expect(result.removed).toBe(1);
    expect(chat.messages).toHaveLength(3);
    expect(chat.messages[0].role).toBe("system");
  });

  it("never throws away history when the summary call fails", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "mcv-compact-"));
    const messages = Array.from({ length: 8 }, (_, i) => ({ role: "user" as const, content: `m${i}` }));
    const { chat, store } = chatWith(messages, dir);
    const failing = {
      applyTemplate: async () => "x".repeat(40_000),
      tokenize: async () => new Array(40_000).fill(1),
      chatJson: async () => {
        throw new Error("server busy");
      },
    } as unknown as BasaltClient;
    const result = await maybeCompact(chat, configWith(BIG_WINDOW), failing, logger, (c) => store.save(c));
    expect(result.compacted).toBe(false);
    expect(result.reason).toBe("summary failed");
    expect(chat.messages.map((message) => message.content)).toEqual(messages.map((message) => message.content));
  });

  it("falls back to dropping when the summary does not shrink the prompt", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "mcv-compact-"));
    const { chat, store } = chatWith(
      Array.from({ length: 10 }, (_, i) => ({ role: "user" as const, content: `message ${i} `.repeat(200) })),
      dir,
    );
    const verbose = fakeClient(40_000, "x".repeat(200_000));
    const result = await maybeCompact(chat, configWith(BIG_WINDOW), verbose, logger, (c) => store.save(c));
    expect(result.compacted).toBe(true);
    expect(result.method).toBe("drop");
    expect(chat.messages[0].content).toContain("their content was dropped");
  });

  it("reports when even a drop cannot shrink the prompt", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "mcv-compact-"));
    const { chat, store } = chatWith(
      [
        { role: "user", content: "hi" },
        { role: "assistant", content: "hello" },
      ],
      dir,
    );
    const result = await maybeCompact(chat, configWith(BIG_WINDOW), fakeClient(40_000, "y".repeat(10_000)), logger, (c) => store.save(c));
    expect(result.compacted).toBe(false);
    expect(result.reason).toBe("no reduction possible");
  });

  it("never cuts between a tool call and its result", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "mcv-compact-"));
    const { chat, store } = chatWith(
      [
        {
          role: "assistant",
          content: "",
          toolCalls: [{ id: "call_1", name: "shell", arguments: { command: "echo hi" } }],
        },
        { role: "tool", content: "hi", toolCallId: "call_1" },
        { role: "user", content: "thanks" },
      ],
      dir,
    );
    const result = await maybeCompact(
      chat,
      configWith(BIG_WINDOW, { keepLast: 2 }),
      fakeClient(40_000),
      logger,
      (c) => store.save(c),
    );
    expect(result.compacted).toBe(true);
    expect(chat.messages.some((message) => message.role === "tool")).toBe(false);
  });

  it("prefers this chat's own token count over the global one", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "mcv-compact-"));
    const { chat, store } = chatWith(
      Array.from({ length: 6 }, (_, i) => ({ role: "user" as const, content: `m${i} `.repeat(500) })),
      dir,
    );
    const result = await maybeCompact(chat, configWith(BIG_WINDOW), fakeClient(5), logger, (c) => store.save(c), {
      lastPromptTokens: 40_000,
      globalPromptTokens: 10,
    });
    expect(result.compacted).toBe(true);
    expect(result.tokens).toBe(40_000);
  });

  it("measures this chat instead of trusting a stale global token count", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "mcv-compact-"));
    const { chat, store } = chatWith(
      Array.from({ length: 6 }, (_, i) => ({ role: "user" as const, content: `m${i} `.repeat(500) })),
      dir,
    );
    // The global hint says "small", but this chat's own prompt is over the limit.
    const result = await maybeCompact(chat, configWith(BIG_WINDOW), fakeClient(40_000), logger, (c) => store.save(c), {
      lastPromptTokens: null,
      globalPromptTokens: 10,
    });
    expect(result.compacted).toBe(true);
    expect(result.tokens).toBe(40_000);
  });

  it("skips when the window is too small for the answer reserve", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "mcv-compact-"));
    const { chat, store } = chatWith(
      Array.from({ length: 8 }, (_, i) => ({ role: "user" as const, content: `m${i}` })),
      dir,
    );
    const result = await maybeCompact(
      chat,
      configWith(8_192, { thresholdPct: 10 }),
      fakeClient(8_000),
      logger,
      (c) => store.save(c),
    );
    expect(result.compacted).toBe(false);
    expect(result.reason).toBe("window too small to compact");
  });

  it("clips a single oversized message when there is nothing to summarize", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "mcv-compact-"));
    const big = "z".repeat(400_000);
    const { chat, store } = chatWith([{ role: "user", content: big }], dir);
    const result = await maybeCompact(chat, configWith(BIG_WINDOW), fakeClient(40_000), logger, (c) => store.save(c));
    expect(result.compacted).toBe(true);
    expect(result.method).toBe("clip");
    expect(chat.messages[0].content.length).toBeLessThan(big.length);
    expect(chat.messages[0].content).toContain("clipped");
  });

  it("represents attachments in the summary request", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "mcv-compact-"));
    const { chat, store } = chatWith(
      [
        {
          role: "user",
          content: `look at this ${( "detail ".repeat(500) )}`,
          attachments: [{ kind: "image", path: "C:/tmp/shot.png", mediaType: "image/png" }],
        },
        { role: "assistant", content: "ok ".repeat(500) },
      ],
      dir,
    );
    let prompt = "";
    const capturing = {
      applyTemplate: async () => "x".repeat(40_000),
      tokenize: async () => new Array(40_000).fill(1),
      chatJson: async (req: { messages: Array<{ content: string }> }) => {
        prompt = req.messages[0]?.content ?? "";
        return { choices: [{ message: { content: "summary" } }] };
      },
    } as unknown as BasaltClient;
    const result = await maybeCompact(chat, configWith(BIG_WINDOW), capturing, logger, (c) => store.save(c));
    expect(result.compacted).toBe(true);
    expect(prompt).toContain("[Attached image/png: shot.png]");
  });

  it("drop mode removes the old messages without calling the model", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "mcv-compact-"));
    const { chat, store } = chatWith(
      Array.from({ length: 6 }, (_, i) => ({ role: "user" as const, content: `m${i} `.repeat(500) })),
      dir,
    );
    const result = await maybeCompact(
      chat,
      configWith(BIG_WINDOW, { keepLast: 1, mode: "drop" }),
      fakeClient(40_000, "unused"),
      logger,
      (c) => store.save(c),
    );
    expect(result.compacted).toBe(true);
    expect(result.method).toBe("drop");
    expect(chat.messages).toHaveLength(2);
    expect(chat.messages[0].content).toContain("compacted 5");
    expect(chat.messages[1].content).toContain("m5");
  });
});
