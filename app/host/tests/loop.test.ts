import { describe, expect, it } from "vitest";
import http from "node:http";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { AgentLoop } from "../server/agent/loop.js";
import { SessionManager } from "../server/agent/sessions.js";
import { createToolRegistry } from "../server/agent/tools/index.js";
import { ChatStore } from "../server/store.js";
import { BasaltClient } from "../server/basalt/client.js";
import { defaultConfig } from "../server/config.js";
import type { AgentEvent, Chat, McvConfig } from "../server/types.js";
import type { Logger } from "../server/logger.js";

const logger = {
  info() {}, warn() {}, error() {}, raw() {}, tail() { return []; }, subscribe() { return () => {}; },
} as unknown as Logger;

const CALL_CHUNKS = [
  `data: ${JSON.stringify({ choices: [{ index: 0, delta: { content: "Let me read it." }, finish_reason: null }] })}\n\n`,
  `data: ${JSON.stringify({ choices: [{ index: 0, delta: { tool_calls: [{ index: 0, id: "call_1", type: "function", function: { name: "read_file", arguments: "{\"path\":\"a.txt\"}" } }] }, finish_reason: null }] })}\n\n`,
  `data: ${JSON.stringify({ choices: [{ index: 0, delta: {}, finish_reason: "tool_calls" }] })}\n\n`,
  "data: [DONE]\n\n",
];

function chunkText(text: string): string {
  return (
    `data: ${JSON.stringify({ choices: [{ index: 0, delta: { content: text }, finish_reason: null }] })}\n\n` +
    `data: ${JSON.stringify({ choices: [{ index: 0, delta: {}, finish_reason: "stop" }] })}\n\n` +
    "data: [DONE]\n\n"
  );
}

const ANSWER_CHUNKS = [
  `data: ${JSON.stringify({ choices: [{ index: 0, delta: { content: "The file says hello." }, finish_reason: null }] })}\n\n`,
  `data: ${JSON.stringify({ choices: [{ index: 0, delta: {}, finish_reason: "stop" }] })}\n\n`,
  "data: [DONE]\n\n",
];

/** A tool call whose finish_reason is wrongly "stop" (Basalt does this under load). */
const STOP_FINISH_CALL_CHUNKS = [
  `data: ${JSON.stringify({ choices: [{ index: 0, delta: { tool_calls: [{ index: 0, id: "call_1", type: "function", function: { name: "read_file", arguments: "{\"path\":\"a.txt\"}" } }] }, finish_reason: null }] })}\n\n`,
  `data: ${JSON.stringify({ choices: [{ index: 0, delta: {}, finish_reason: "stop" }] })}\n\n`,
  "data: [DONE]\n\n",
];

describe("agent loop against a mock Basalt server", () => {
  it("runs a tool call, feeds the result back and answers", async () => {
    const requests: any[] = [];
    const server = http.createServer((req, res) => {
      let raw = "";
      req.on("data", (c) => (raw += c));
      req.on("end", () => {
        if (req.url === "/health") {
          res.writeHead(200, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ status: "ok", loaded: true, model: "mock" }));
          return;
        }
        if (req.url === "/apply-template") {
          res.writeHead(200, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ prompt: "" }));
          return;
        }
        if (req.url === "/tokenize") {
          res.writeHead(200, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ tokens: [] }));
          return;
        }
        const body = JSON.parse(raw || "{}");
        requests.push(body);
        const sawToolResult = (body.messages as any[]).some((m) => m.role === "tool");
        res.writeHead(200, { "Content-Type": "text/event-stream" });
        const chunks = sawToolResult ? ANSWER_CHUNKS : CALL_CHUNKS;
        res.end(chunks.join(""));
      });
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const addr = server.address();
    const port = typeof addr === "object" && addr ? addr.port : 0;
    const base = `http://127.0.0.1:${port}`;

    const workspace = fs.mkdtempSync(path.join(os.tmpdir(), "mcv-loop-"));
    fs.writeFileSync(path.join(workspace, "a.txt"), "hello from a.txt\n", "utf8");

    const config: McvConfig = { ...defaultConfig(), workspaceRoot: workspace };
    const store = new ChatStore(fs.mkdtempSync(path.join(os.tmpdir(), "mcv-chats-")));
    const chat: Chat = store.create({ workspace, mode: "manual" });
    const sessions = new SessionManager();
    const events: AgentEvent[] = [];
    const loop = new AgentLoop({
      config,
      logger,
      registry: createToolRegistry(config, logger),
      sessions,
      getClient: () => new BasaltClient(base, "", logger),
      getModel: () => "mock",
      emit: (_chatId, event) => events.push(event),
      askApproval: async () => "allow",
      save: (c) => store.save(c),
    });

    await loop.runTurn(chat, "read a.txt");

    const roles = chat.messages.map((m) => m.role);
    expect(roles).toEqual(["user", "assistant", "tool", "assistant"]);
    expect(chat.messages[1].toolCalls?.[0]?.name).toBe("read_file");
    expect(chat.messages[2].content).toContain("hello from a.txt");
    expect(chat.messages[3].content).toBe("The file says hello.");
    expect(requests).toHaveLength(2);
    expect(events.some((e) => e.kind === "tool_result")).toBe(true);
    expect(events.some((e) => e.kind === "done")).toBe(true);

    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  it("never sends an effort Basalt would reject, such as a stored default", async () => {
    const requests: any[] = [];
    const server = http.createServer((req, res) => {
      let raw = "";
      req.on("data", (c) => (raw += c));
      req.on("end", () => {
        if (req.url === "/apply-template") {
          res.writeHead(200, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ prompt: "" }));
          return;
        }
        if (req.url === "/tokenize") {
          res.writeHead(200, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ tokens: [] }));
          return;
        }
        requests.push(JSON.parse(raw || "{}"));
        res.writeHead(200, { "Content-Type": "text/event-stream" });
        res.end(chunkText("ok"));
      });
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const addr = server.address();
    const port = typeof addr === "object" && addr ? addr.port : 0;
    const workspace = fs.mkdtempSync(path.join(os.tmpdir(), "mcv-effort-"));
    const store = new ChatStore(fs.mkdtempSync(path.join(os.tmpdir(), "mcv-chats-")));
    const chat = store.create({ workspace, mode: "manual" });
    const config: McvConfig = {
      ...defaultConfig(),
      workspaceRoot: workspace,
      models: [{ alias: "mock", model: "mock", gpu: "", kv: "", maxContext: 0, vision: "", effort: "default" }],
    };
    const loop = new AgentLoop({
      config,
      logger,
      registry: createToolRegistry(config, logger),
      sessions: new SessionManager(),
      getClient: () => new BasaltClient(`http://127.0.0.1:${port}`, "", logger),
      getModel: () => "mock",
      emit: () => {},
      askApproval: async () => "allow",
      save: (c) => store.save(c),
    });
    await loop.runTurn(chat, "hello");
    expect(requests).toHaveLength(1);
    expect(requests[0].reasoning_effort ?? null).toBeNull();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  it("gives reasoning a ceiling unless the chat sets its own budget", async () => {
    const requests: any[] = [];
    const server = http.createServer((req, res) => {
      let raw = "";
      req.on("data", (c) => (raw += c));
      req.on("end", () => {
        if (req.url === "/apply-template") {
          res.writeHead(200, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ prompt: "" }));
          return;
        }
        if (req.url === "/tokenize") {
          res.writeHead(200, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ tokens: [] }));
          return;
        }
        requests.push(JSON.parse(raw || "{}"));
        res.writeHead(200, { "Content-Type": "text/event-stream" });
        res.end(chunkText("ok"));
      });
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const addr = server.address();
    const port = typeof addr === "object" && addr ? addr.port : 0;
    const workspace = fs.mkdtempSync(path.join(os.tmpdir(), "mcv-budget-"));
    const store = new ChatStore(fs.mkdtempSync(path.join(os.tmpdir(), "mcv-chats-")));
    const config: McvConfig = {
      ...defaultConfig(),
      workspaceRoot: workspace,
      chat: { ...defaultConfig().chat, thinking: "default", maxReasoningTokens: 32768 },
      models: [{ alias: "mock", model: "mock", gpu: "", kv: "", maxContext: 0, vision: "", effort: "high" }],
    };
    const makeLoop = () =>
      new AgentLoop({
        config,
        logger,
        registry: createToolRegistry(config, logger),
        sessions: new SessionManager(),
        getClient: () => new BasaltClient(`http://127.0.0.1:${port}`, "", logger),
        getModel: () => "mock",
        emit: () => {},
        askApproval: async () => "allow",
        save: (c) => store.save(c),
      });

    const plain = store.create({ workspace, mode: "manual" });
    await makeLoop().runTurn(plain, "hello");
    expect(requests.at(-1).reasoning_budget_tokens).toBe(32768);

    const custom = store.create({ workspace, mode: "manual" });
    custom.thinkingBudget = 999;
    await makeLoop().runTurn(custom, "hello");
    expect(requests.at(-1).reasoning_budget_tokens).toBe(999);

    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  it("attaches the server's TTFT and the turn's elapsed time to the final answer", async () => {
    const server = http.createServer((req, res) => {
      let raw = "";
      req.on("data", (c) => (raw += c));
      req.on("end", () => {
        if (req.url === "/apply-template") {
          res.writeHead(200, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ prompt: "" }));
          return;
        }
        if (req.url === "/tokenize") {
          res.writeHead(200, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ tokens: [] }));
          return;
        }
        res.writeHead(200, { "Content-Type": "text/event-stream" });
        res.end(
          `data: ${JSON.stringify({ choices: [{ index: 0, delta: { content: "Hi." }, finish_reason: null }] })}\n\n` +
            `data: ${JSON.stringify({
              choices: [{ index: 0, delta: {}, finish_reason: "stop" }],
              timings: { prompt_ms: 842.6, predicted_ms: 120.0 },
            })}\n\n` +
            "data: [DONE]\n\n",
        );
      });
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const addr = server.address();
    const port = typeof addr === "object" && addr ? addr.port : 0;
    const workspace = fs.mkdtempSync(path.join(os.tmpdir(), "mcv-metrics-"));
    const store = new ChatStore(fs.mkdtempSync(path.join(os.tmpdir(), "mcv-chats-")));
    const chat = store.create({ workspace, mode: "manual" });
    const loop = new AgentLoop({
      config: { ...defaultConfig(), workspaceRoot: workspace },
      logger,
      registry: createToolRegistry(),
      sessions: new SessionManager(),
      getClient: () => new BasaltClient(`http://127.0.0.1:${port}`, "", logger),
      getModel: () => "mock",
      getStats: () => ({ promptTokens: 0, generated: 0, tps: null, ttftMs: 500, prefillTps: null, at: Date.now() }),
      emit: () => {},
      askApproval: async () => "allow",
      save: (c) => store.save(c),
    });
    const started = Date.now();
    await loop.runTurn(chat, "hello");
    const answer = chat.messages.at(-1);
    expect(answer?.role).toBe("assistant");
    // The server's own TTFT wins over the engine's prompt_ms (which only covers uncached tokens).
    expect(answer?.metrics?.ttftMs).toBe(500);
    expect(answer?.metrics?.elapsedMs).toBeGreaterThanOrEqual(0);
    expect(answer?.metrics?.elapsedMs).toBeLessThan(Date.now() - started + 50);
    // Only the final answer carries the figures, not the question or the tool traffic.
    expect(chat.messages[0].metrics).toBeUndefined();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  it("accepts a new turn after the previous one was stopped", async () => {
    const server = http.createServer((req, res) => {
      let raw = "";
      req.on("data", (c) => (raw += c));
      req.on("end", () => {
        if (req.url === "/apply-template") {
          res.writeHead(200, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ prompt: "" }));
          return;
        }
        if (req.url === "/tokenize") {
          res.writeHead(200, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ tokens: [] }));
          return;
        }
        // A slow answer, so the stop lands while it is still streaming.
        res.writeHead(200, { "Content-Type": "text/event-stream" });
        const timer = setTimeout(() => res.end(chunkText("Finally.")), 400);
        // Only a real disconnect cancels the answer (request "close" also fires when the body ends).
        res.on("close", () => clearTimeout(timer));
      });
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const addr = server.address();
    const port = typeof addr === "object" && addr ? addr.port : 0;
    const workspace = fs.mkdtempSync(path.join(os.tmpdir(), "mcv-stop-"));
    const store = new ChatStore(fs.mkdtempSync(path.join(os.tmpdir(), "mcv-chats-")));
    const chat = store.create({ workspace, mode: "manual" });
    const loop = new AgentLoop({
      config: { ...defaultConfig(), workspaceRoot: workspace },
      logger,
      registry: createToolRegistry(),
      sessions: new SessionManager(),
      getClient: () => new BasaltClient(`http://127.0.0.1:${port}`, "", logger),
      getModel: () => "mock",
      emit: () => {},
      askApproval: async () => "allow",
      save: (c) => store.save(c),
    });
    const first = loop.runTurn(chat, "first");
    await new Promise((resolve) => setTimeout(resolve, 60));
    loop.stop(chat.id);
    await first;
    await loop.runTurn(chat, "second");
    // The stopped turn leaves only its question behind; the next one runs normally.
    expect(chat.messages.map((m) => m.role)).toEqual(["user", "user", "assistant"]);
    expect(chat.messages.at(-1)?.content).toBe("Finally.");
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  it("announces a tool call before running it, so long tools show up at once", async () => {
    const kinds: string[] = [];
    const server = http.createServer((req, res) => {
      let raw = "";
      req.on("data", (c) => (raw += c));
      req.on("end", () => {
        if (req.url === "/apply-template") {
          res.writeHead(200, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ prompt: "" }));
          return;
        }
        if (req.url === "/tokenize") {
          res.writeHead(200, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ tokens: [] }));
          return;
        }
        const body = JSON.parse(raw || "{}");
        const sawToolResult = (body.messages as any[]).some((m) => m.role === "tool");
        res.writeHead(200, { "Content-Type": "text/event-stream" });
        res.end((sawToolResult ? ANSWER_CHUNKS : STOP_FINISH_CALL_CHUNKS).join(""));
      });
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const addr = server.address();
    const port = typeof addr === "object" && addr ? addr.port : 0;
    const workspace = fs.mkdtempSync(path.join(os.tmpdir(), "mcv-announce-"));
    fs.writeFileSync(path.join(workspace, "a.txt"), "hello\n", "utf8");
    const store = new ChatStore(fs.mkdtempSync(path.join(os.tmpdir(), "mcv-chats-")));
    const chat = store.create({ workspace, mode: "manual" });
    const loop = new AgentLoop({
      config: { ...defaultConfig(), workspaceRoot: workspace },
      logger,
      registry: createToolRegistry(),
      sessions: new SessionManager(),
      getClient: () => new BasaltClient(`http://127.0.0.1:${port}`, "", logger),
      getModel: () => "mock",
      emit: (_id, event) => {
        if (event.kind !== "delta" && event.kind !== "reasoning") kinds.push(event.kind);
      },
      askApproval: async () => "allow",
      save: (c) => store.save(c),
    });
    await loop.runTurn(chat, "read a.txt");
    const start = kinds.indexOf("tool_start");
    const result = kinds.indexOf("tool_result");
    expect(start).toBeGreaterThanOrEqual(0);
    expect(result).toBeGreaterThan(start);
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  it("runs the tool call even when finish_reason wrongly says stop", async () => {
    const requests: any[] = [];
    const server = http.createServer((req, res) => {
      let raw = "";
      req.on("data", (c) => (raw += c));
      req.on("end", () => {
        if (req.url === "/apply-template") {
          res.writeHead(200, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ prompt: "" }));
          return;
        }
        if (req.url === "/tokenize") {
          res.writeHead(200, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ tokens: [] }));
          return;
        }
        const body = JSON.parse(raw || "{}");
        requests.push(body);
        const sawToolResult = (body.messages as any[]).some((m) => m.role === "tool");
        res.writeHead(200, { "Content-Type": "text/event-stream" });
        res.end((sawToolResult ? ANSWER_CHUNKS : STOP_FINISH_CALL_CHUNKS).join(""));
      });
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const addr = server.address();
    const port = typeof addr === "object" && addr ? addr.port : 0;
    const workspace = fs.mkdtempSync(path.join(os.tmpdir(), "mcv-stopfinish-"));
    fs.writeFileSync(path.join(workspace, "a.txt"), "hello from a.txt\n", "utf8");
    const store = new ChatStore(fs.mkdtempSync(path.join(os.tmpdir(), "mcv-chats-")));
    const chat: Chat = store.create({ workspace, mode: "manual" });
    const loop = new AgentLoop({
      config: { ...defaultConfig(), workspaceRoot: workspace },
      logger,
      registry: createToolRegistry(),
      sessions: new SessionManager(),
      getClient: () => new BasaltClient(`http://127.0.0.1:${port}`, "", logger),
      getModel: () => "mock",
      emit: () => {},
      askApproval: async () => "allow",
      save: (c) => store.save(c),
    });
    await loop.runTurn(chat, "read a.txt");
    expect(requests).toHaveLength(2);
    expect(chat.messages[1].toolCalls?.[0]?.name).toBe("read_file");
    expect(chat.messages[2].role).toBe("tool");
    expect(chat.messages.at(-1)?.content).toBe("The file says hello.");
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });
  it("executes a tool call the model wrote out as text", async () => {
    const requests: any[] = [];
    const server = http.createServer((req, res) => {
      let raw = "";
      req.on("data", (c) => (raw += c));
      req.on("end", () => {
        if (req.url === "/apply-template") {
          res.writeHead(200, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ prompt: "" }));
          return;
        }
        if (req.url === "/tokenize") {
          res.writeHead(200, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ tokens: [] }));
          return;
        }
        const body = JSON.parse(raw || "{}");
        requests.push(body);
        const ranTool = (body.messages as any[]).some((m) => m.role === "tool");
        res.writeHead(200, { "Content-Type": "text/event-stream" });
        res.end(
          ranTool
            ? chunkText("Recovered.")
            : chunkText("I would <tool_call><function=read_file><parameter=path>a.txt</parameter></function></tool_call>"),
        );
      });
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const addr = server.address();
    const port = typeof addr === "object" && addr ? addr.port : 0;
    const workspace = fs.mkdtempSync(path.join(os.tmpdir(), "mcv-markup-"));
    const store = new ChatStore(fs.mkdtempSync(path.join(os.tmpdir(), "mcv-chats-")));
    const chat = store.create({ workspace, mode: "manual" });
    const loop = new AgentLoop({
      config: { ...defaultConfig(), workspaceRoot: workspace },
      logger,
      registry: createToolRegistry(),
      sessions: new SessionManager(),
      getClient: () => new BasaltClient(`http://127.0.0.1:${port}`, "", logger),
      getModel: () => "mock",
      emit: () => {},
      askApproval: async () => "allow",
      save: (c) => store.save(c),
    });
    await loop.runTurn(chat, "read a.txt");
    expect(requests).toHaveLength(2);
    expect(chat.messages.some((m) => m.role === "tool" && m.content.includes("no such file"))).toBe(true);
    expect(chat.messages.at(-1)?.content).toBe("Recovered.");
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  it("sends one correction when the answer carries dead tool markup", async () => {
    const requests: any[] = [];
    const server = http.createServer((req, res) => {
      let raw = "";
      req.on("data", (c) => (raw += c));
      req.on("end", () => {
        if (req.url === "/apply-template") {
          res.writeHead(200, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ prompt: "" }));
          return;
        }
        if (req.url === "/tokenize") {
          res.writeHead(200, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ tokens: [] }));
          return;
        }
        const body = JSON.parse(raw || "{}");
        requests.push(body);
        const corrected = (body.messages as any[]).some((m) => typeof m.content === "string" && m.content.includes("not parsed"));
        res.writeHead(200, { "Content-Type": "text/event-stream" });
        res.end(
          corrected
            ? chunkText("Recovered.")
            : chunkText("I would <tool_call><function=read_file><parameter=path>a.txt"),
        );
      });
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const addr = server.address();
    const port = typeof addr === "object" && addr ? addr.port : 0;
    const workspace = fs.mkdtempSync(path.join(os.tmpdir(), "mcv-markup-"));
    const store = new ChatStore(fs.mkdtempSync(path.join(os.tmpdir(), "mcv-chats-")));
    const chat = store.create({ workspace, mode: "manual" });
    const loop = new AgentLoop({
      config: { ...defaultConfig(), workspaceRoot: workspace },
      logger,
      registry: createToolRegistry(),
      sessions: new SessionManager(),
      getClient: () => new BasaltClient(`http://127.0.0.1:${port}`, "", logger),
      getModel: () => "mock",
      emit: () => {},
      askApproval: async () => "allow",
      save: (c) => store.save(c),
    });
    await loop.runTurn(chat, "read a.txt");
    expect(requests).toHaveLength(2);
    expect(chat.messages.some((m) => m.role === "user" && m.content.includes("not parsed"))).toBe(true);
    expect(chat.messages.at(-1)?.content).toBe("Recovered.");
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  it("denies a write in plan mode and never calls the tool", async () => {
    const requests: any[] = [];
    const server = http.createServer((req, res) => {
      let raw = "";
      req.on("data", (c) => (raw += c));
      req.on("end", () => {
        if (req.url === "/apply-template") {
          res.writeHead(200, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ prompt: "" }));
          return;
        }
        if (req.url === "/tokenize") {
          res.writeHead(200, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ tokens: [] }));
          return;
        }
        const body = JSON.parse(raw || "{}");
        requests.push(body);
        res.writeHead(200, { "Content-Type": "text/event-stream" });
        res.end(
          `data: ${JSON.stringify({ choices: [{ index: 0, delta: { tool_calls: [{ index: 0, id: "c1", type: "function", function: { name: "write_file", arguments: "{\"path\":\"out.txt\",\"content\":\"x\"}" } }] }, finish_reason: null }] })}\n\n` +
            `data: ${JSON.stringify({ choices: [{ index: 0, delta: {}, finish_reason: "tool_calls" }] })}\n\n` +
            "data: [DONE]\n\n",
        );
      });
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const addr = server.address();
    const port = typeof addr === "object" && addr ? addr.port : 0;

    const workspace = fs.mkdtempSync(path.join(os.tmpdir(), "mcv-plan-"));
    const store = new ChatStore(fs.mkdtempSync(path.join(os.tmpdir(), "mcv-chats-")));
    const chat = store.create({ workspace, mode: "plan" });
    const loop = new AgentLoop({
      config: { ...defaultConfig(), workspaceRoot: workspace },
      logger,
      registry: createToolRegistry(),
      sessions: new SessionManager(),
      getClient: () => new BasaltClient(`http://127.0.0.1:${port}`, "", logger),
      getModel: () => "mock",
      emit: () => {},
      askApproval: async () => "allow",
      save: (c) => store.save(c),
    });
    await loop.runTurn(chat, "write out.txt");
    expect(chat.messages[2].content).toContain("refused");
    expect(fs.existsSync(path.join(workspace, "out.txt"))).toBe(false);
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  it("records a deliverable when the model writes a file", async () => {
    const requests: any[] = [];
    const server = http.createServer((req, res) => {
      let raw = "";
      req.on("data", (c) => (raw += c));
      req.on("end", () => {
        if (req.url === "/apply-template") {
          res.writeHead(200, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ prompt: "" }));
          return;
        }
        if (req.url === "/tokenize") {
          res.writeHead(200, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ tokens: [] }));
          return;
        }
        const body = JSON.parse(raw || "{}");
        requests.push(body);
        const sawToolResult = (body.messages as any[]).some((m) => m.role === "tool");
        res.writeHead(200, { "Content-Type": "text/event-stream" });
        res.end(
          sawToolResult
            ? chunkText("Wrote it.")
            : `data: ${JSON.stringify({ choices: [{ index: 0, delta: { tool_calls: [{ index: 0, id: "c1", type: "function", function: { name: "write_file", arguments: "{\"path\":\"deck.html\",\"content\":\"<h1>Hi</h1>\\n\"}" } }] }, finish_reason: null }] })}\n\n` +
                `data: ${JSON.stringify({ choices: [{ index: 0, delta: {}, finish_reason: "tool_calls" }] })}\n\n` +
                "data: [DONE]\n\n",
        );
      });
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const addr = server.address();
    const port = typeof addr === "object" && addr ? addr.port : 0;

    const workspace = fs.mkdtempSync(path.join(os.tmpdir(), "mcv-deliv-"));
    const store = new ChatStore(fs.mkdtempSync(path.join(os.tmpdir(), "mcv-chats-")));
    const chat = store.create({ workspace, mode: "manual" });
    const loop = new AgentLoop({
      config: { ...defaultConfig(), workspaceRoot: workspace },
      logger,
      registry: createToolRegistry(),
      sessions: new SessionManager(),
      getClient: () => new BasaltClient(`http://127.0.0.1:${port}`, "", logger),
      getModel: () => "mock",
      emit: () => {},
      askApproval: async () => "allow",
      save: (c) => store.save(c),
    });
    await loop.runTurn(chat, "write deck.html");
    const assistant = chat.messages.find((m) => m.role === "assistant" && m.toolCalls?.length);
    expect(assistant?.deliverables).toEqual([
      expect.objectContaining({ path: "deck.html", name: "deck.html", kind: "html", status: "created", added: 1, removed: 0 }),
    ]);
    expect(fs.existsSync(path.join(workspace, "deck.html"))).toBe(true);
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  it("finds a file a shell command created, not just write_file", async () => {
    const requests: any[] = [];
    const server = http.createServer((req, res) => {
      let raw = "";
      req.on("data", (c) => (raw += c));
      req.on("end", () => {
        if (req.url === "/apply-template") {
          res.writeHead(200, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ prompt: "" }));
          return;
        }
        if (req.url === "/tokenize") {
          res.writeHead(200, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ tokens: [] }));
          return;
        }
        const body = JSON.parse(raw || "{}");
        requests.push(body);
        const sawToolResult = (body.messages as any[]).some((m) => m.role === "tool");
        res.writeHead(200, { "Content-Type": "text/event-stream" });
        res.end(
          sawToolResult
            ? chunkText("Done.")
            : `data: ${JSON.stringify({ choices: [{ index: 0, delta: { tool_calls: [{ index: 0, id: "c1", type: "function", function: { name: "shell", arguments: "{\"command\":\"echo hi > out.txt\"}" } }] }, finish_reason: null }] })}\n\n` +
                `data: ${JSON.stringify({ choices: [{ index: 0, delta: {}, finish_reason: "tool_calls" }] })}\n\n` +
                "data: [DONE]\n\n",
        );
      });
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const addr = server.address();
    const port = typeof addr === "object" && addr ? addr.port : 0;

    const workspace = fs.mkdtempSync(path.join(os.tmpdir(), "mcv-shell-"));
    const store = new ChatStore(fs.mkdtempSync(path.join(os.tmpdir(), "mcv-chats-")));
    const chat = store.create({ workspace, mode: "bypass" });
    let deliverablesAtDone = -1;
    const loop = new AgentLoop({
      config: { ...defaultConfig(), workspaceRoot: workspace },
      logger,
      registry: createToolRegistry(),
      sessions: new SessionManager(),
      getClient: () => new BasaltClient(`http://127.0.0.1:${port}`, "", logger),
      getModel: () => "mock",
      emit: (_chatId, event) => {
        if (event.kind === "done") {
          deliverablesAtDone = chat.messages.filter((m) => (m.deliverables?.length ?? 0) > 0).length;
        }
      },
      askApproval: async () => "allow",
      save: (c) => store.save(c),
    });
    await loop.runTurn(chat, "make out.txt");
    expect(fs.existsSync(path.join(workspace, "out.txt"))).toBe(true);
    const assistant = chat.messages.find((m) => m.role === "assistant" && m.toolCalls?.length);
    expect(assistant?.deliverables?.some((d) => d.name === "out.txt")).toBe(true);
    // the client refreshes on "done", so the deliverable must already be attached then
    expect(deliverablesAtDone).toBe(1);
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });
});
