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
    await loop.runTurn(chat, "make out.txt");
    expect(fs.existsSync(path.join(workspace, "out.txt"))).toBe(true);
    const assistant = chat.messages.find((m) => m.role === "assistant" && m.toolCalls?.length);
    expect(assistant?.deliverables?.some((d) => d.name === "out.txt")).toBe(true);
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });
});
