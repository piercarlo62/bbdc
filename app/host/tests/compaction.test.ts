import { describe, expect, it } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { maybeCompact } from "../server/agent/compaction.js";
import { defaultConfig } from "../server/config.js";
import { ChatStore } from "../server/store.js";
import type { BasaltClient } from "../server/basalt/client.js";
import type { Logger } from "../server/logger.js";
import type { Chat, McvConfig } from "../server/types.js";

const logger = {
  info() {}, warn() {}, error() {}, raw() {}, tail() { return []; }, subscribe() { return () => {}; },
} as unknown as Logger;

function fakeClient(tokens: number, summary: string): BasaltClient {
  return {
    applyTemplate: async () => "x".repeat(tokens),
    tokenize: async () => new Array(tokens).fill(1),
    chatJson: async () => ({
      choices: [{ message: { content: summary } }],
    }),
  } as unknown as BasaltClient;
}

describe("chat compaction", () => {
  it("replaces old messages with a summary once the threshold is passed", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "mcv-compact-"));
    const store = new ChatStore(dir);
    const chat = store.create({ workspace: dir, mode: "manual" });
    chat.messages = Array.from({ length: 10 }, (_, i) => ({ role: "user" as const, content: `message ${i}` }));
    const config: McvConfig = {
      ...defaultConfig(),
      models: [{ model: path.join(dir, "m.basalt"), alias: "m", gpu: "0", kv: "int8", maxContext: 1000, vision: "off" }],
      chat: { ...defaultConfig().chat, compaction: { enabled: true, thresholdPct: 50, keepLast: 2, mode: "summarize" } },
    };
    const result = await maybeCompact(chat, config, fakeClient(600, "the summary"), logger, (c) => store.save(c));
    expect(result.compacted).toBe(true);
    expect(result.removed).toBe(8);
    expect(chat.messages).toHaveLength(3);
    expect(chat.messages[0].content).toContain("the summary");
    expect(chat.messages[1].content).toBe("message 8");
    expect(chat.messages[2].content).toBe("message 9");
  });

  it("does nothing under the threshold", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "mcv-compact-"));
    const store = new ChatStore(dir);
    const chat: Chat = store.create({ workspace: dir, mode: "manual" });
    chat.messages = [{ role: "user", content: "hi" }];
    const config: McvConfig = {
      ...defaultConfig(),
      models: [{ model: path.join(dir, "m.basalt"), alias: "m", gpu: "0", kv: "int8", maxContext: 1000, vision: "off" }],
      chat: { ...defaultConfig().chat, compaction: { enabled: true, thresholdPct: 90, keepLast: 2, mode: "summarize" } },
    };
    const result = await maybeCompact(chat, config, fakeClient(10, "summary"), logger, (c) => store.save(c));
    expect(result.compacted).toBe(false);
    expect(chat.messages).toHaveLength(1);
  });

  it("uses the last request's token count and keeps room for the answer", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "mcv-compact-"));
    const store = new ChatStore(dir);
    const chat = store.create({ workspace: dir, mode: "manual" });
    chat.messages = Array.from({ length: 8 }, (_, i) => ({ role: "user" as const, content: `m${i}` }));
    const config: McvConfig = {
      ...defaultConfig(),
      models: [{ model: path.join(dir, "m.basalt"), alias: "m", gpu: "0", kv: "int8", maxContext: 1000, vision: "off" }],
      chat: { ...defaultConfig().chat, compaction: { enabled: true, thresholdPct: 50, keepLast: 2, mode: "summarize" } },
    };
    // The measure would say "small", but the server's own count is what the model will really see.
    const result = await maybeCompact(chat, config, fakeClient(10, "unused"), logger, (c) => store.save(c), {
      lastPromptTokens: 900,
    });
    expect(result.compacted).toBe(true);
    expect(result.tokens).toBe(900);
  });

  it("waits while the prompt still leaves room for a full answer", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "mcv-compact-"));
    const store = new ChatStore(dir);
    const chat = store.create({ workspace: dir, mode: "manual" });
    chat.messages = Array.from({ length: 8 }, (_, i) => ({ role: "user" as const, content: `m${i}` }));
    const config: McvConfig = {
      ...defaultConfig(),
      models: [{ model: path.join(dir, "m.basalt"), alias: "m", gpu: "0", kv: "int8", maxContext: 100_000, vision: "off" }],
      chat: { ...defaultConfig().chat, compaction: { enabled: true, thresholdPct: 70, keepLast: 2, mode: "summarize" } },
    };
    const result = await maybeCompact(chat, config, fakeClient(100, "unused"), logger, (c) => store.save(c), {
      lastPromptTokens: 30_000,
    });
    expect(result.compacted).toBe(false);
    expect(chat.messages).toHaveLength(8);
  });

  it("drop mode removes the old messages without calling the model", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "mcv-compact-"));
    const store = new ChatStore(dir);
    const chat = store.create({ workspace: dir, mode: "manual" });
    chat.messages = Array.from({ length: 6 }, (_, i) => ({ role: "user" as const, content: `m${i}` }));
    const config: McvConfig = {
      ...defaultConfig(),
      models: [{ model: path.join(dir, "m.basalt"), alias: "m", gpu: "0", kv: "int8", maxContext: 1000, vision: "off" }],
      chat: { ...defaultConfig().chat, compaction: { enabled: true, thresholdPct: 50, keepLast: 1, mode: "drop" } },
    };
    const result = await maybeCompact(chat, config, fakeClient(600, "unused"), logger, (c) => store.save(c));
    expect(result.compacted).toBe(true);
    expect(chat.messages).toHaveLength(2);
    expect(chat.messages[0].content).toContain("compacted 5");
    expect(chat.messages[1].content).toBe("m5");
  });
});
