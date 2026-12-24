import { describe, expect, it } from "vitest";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { McpHub } from "../server/agent/mcp/hub.js";
import { defaultConfig } from "../server/config.js";
import type { Logger } from "../server/logger.js";
import type { McvConfig } from "../server/types.js";

const logger = {
  info() {}, warn() {}, error() {}, raw() {}, tail() { return []; }, subscribe() { return () => {}; },
} as unknown as Logger;

const here = path.dirname(fileURLToPath(import.meta.url));
const fixture = path.join(here, "fixtures", "mcp-stdio.mjs");

function configWith(server: Record<string, unknown>): McvConfig {
  return { ...defaultConfig(), mcpServers: { fixture: server as McvConfig["mcpServers"][string] } };
}

function tmpCache(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), "mcv-mcp-cache-"));
}

describe("MCP stdio hub", () => {
  it("starts a server, lists tools, calls one and caches an image", async () => {
    const config = configWith({ command: "node", args: [fixture] });
    const hub = new McpHub(logger, () => config, tmpCache());
    await hub.startAll();
    try {
      const status = hub.status();
      expect(status).toHaveLength(1);
      expect(status[0].ready).toBe(true);
      expect(status[0].tools).toBe(3);

      const names = hub.listTools().map((t) => t.qualified);
      expect(names).toContain("mcp__fixture__echo");
      expect(names).toContain("mcp__fixture__image");

      const echo = await hub.call("fixture", "echo", { text: "hello" }, 5000);
      expect(echo.ok).toBe(true);
      expect(echo.content).toBe("hello");

      const image = await hub.call("fixture", "image", {}, 5000);
      expect(image.ok).toBe(true);
      expect(image.attachments).toHaveLength(1);
      expect(image.attachments?.[0].mediaType).toBe("image/png");
      expect(fs.existsSync(image.attachments![0].path)).toBe(true);

      const boom = await hub.call("fixture", "boom", {}, 5000);
      expect(boom.ok).toBe(false);
    } finally {
      await hub.closeAll();
    }
  });

  it("names tools with the mcp__server__tool form", async () => {
    const config = configWith({ command: "node", args: [fixture] });
    const hub = new McpHub(logger, () => config, tmpCache());
    await hub.startAll();
    try {
      expect(hub.listTools()[0].qualified).toMatch(/^mcp__fixture__/);
    } finally {
      await hub.closeAll();
    }
  });
});

describe("MCP streamable HTTP hub", () => {
  it("initializes with a session and calls a tool", async () => {
    let sessionId = "";
    const server = http.createServer((req, res) => {
      let raw = "";
      req.on("data", (c) => (raw += c));
      req.on("end", () => {
        const body = JSON.parse(raw || "{}");
        if (req.method === "DELETE") {
          res.writeHead(200).end();
          return;
        }
        if (!sessionId) {
          sessionId = "sess-1";
          res.setHeader("mcp-session-id", sessionId);
        }
        res.setHeader("Content-Type", "application/json");
        if (body.method === "initialize") {
          res.end(JSON.stringify({ jsonrpc: "2.0", id: body.id, result: { protocolVersion: "2025-06-18", capabilities: {}, serverInfo: { name: "http-fixture" } } }));
        } else if (body.method === "tools/list") {
          res.end(JSON.stringify({ jsonrpc: "2.0", id: body.id, result: { tools: [{ name: "ping", description: "ping", inputSchema: { type: "object", properties: {} } }] } }));
        } else if (body.method === "tools/call") {
          res.end(JSON.stringify({ jsonrpc: "2.0", id: body.id, result: { content: [{ type: "text", text: "pong" }] } }));
        } else {
          res.end(JSON.stringify({ jsonrpc: "2.0", id: body.id, result: {} }));
        }
      });
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const addr = server.address();
    const port = typeof addr === "object" && addr ? addr.port : 0;
    const config = configWith({ url: `http://127.0.0.1:${port}` });
    const hub = new McpHub(logger, () => config, tmpCache());
    await hub.startAll();
    try {
      expect(hub.status()[0].ready).toBe(true);
      const result = await hub.call("fixture", "ping", {}, 5000);
      expect(result.ok).toBe(true);
      expect(result.content).toBe("pong");
      expect(sessionId).toBe("sess-1");
    } finally {
      await hub.closeAll();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});
