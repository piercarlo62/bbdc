import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import type { Attachment, McpServerConfig, McvConfig, ToolResult } from "../../types.js";
import { dataDir } from "../../paths.js";
import type { Logger } from "../../logger.js";
import { HttpTransport, StdioTransport, type Transport } from "./transport.js";

export const MCP_PROTOCOL = "2025-06-18";

export interface McpTool {
  name: string;
  description?: string;
  inputSchema?: Record<string, unknown>;
  annotations?: { readOnlyHint?: boolean } & Record<string, unknown>;
}

export interface McpToolEntry {
  server: string;
  tool: string;
  qualified: string;
  description: string;
  parameters: Record<string, unknown>;
  readOnlyHint: boolean;
}

export interface McpServerStatus {
  name: string;
  transport: "stdio" | "http";
  disabled: boolean;
  ready: boolean;
  tools: number;
  error: string | null;
}

interface Entry {
  name: string;
  transport: Transport;
  client: McpClient;
  tools: McpTool[];
}

class McpClient {
  constructor(private transport: Transport) {}

  async initialize(): Promise<unknown> {
    // A first run can spend tens of seconds resolving the package (npx downloading it), and a busy
    // machine can make a healthy server look dead; give the handshake room before giving up.
    const result = await this.transport.request(
      "initialize",
      {
        protocolVersion: MCP_PROTOCOL,
        capabilities: {},
        clientInfo: { name: "mcv", version: "0.1.0" },
      },
      90_000,
    );
    this.transport.notify("notifications/initialized", {});
    return result;
  }

  async listTools(): Promise<McpTool[]> {
    const tools: McpTool[] = [];
    let cursor: string | undefined;
    do {
      const response = (await this.transport.request(
        "tools/list",
        cursor ? { cursor } : {},
        30_000,
      )) as { tools?: McpTool[]; nextCursor?: string };
      tools.push(...(response.tools ?? []));
      cursor = response.nextCursor;
    } while (cursor);
    return tools;
  }

  call(name: string, args: Record<string, unknown>, timeoutMs: number, signal?: AbortSignal): Promise<unknown> {
    return this.transport.request("tools/call", { name, arguments: args }, timeoutMs, signal);
  }
}

function normalizeContent(result: unknown, cacheDir: string): ToolResult {
  const attachments: Attachment[] = [];
  const parts = (result as { content?: unknown[] })?.content ?? [];
  const texts: string[] = [];
  for (const part of parts) {
    if (!part || typeof part !== "object") continue;
    const item = part as Record<string, unknown>;
    if (item.type === "text" && typeof item.text === "string") {
      texts.push(item.text);
    } else if (item.type === "image" && typeof item.data === "string") {
      const mediaType = typeof item.mimeType === "string" ? item.mimeType : "image/png";
      const buffer = Buffer.from(item.data, "base64");
      const sha = crypto.createHash("sha256").update(buffer).digest("hex");
      const ext = (mediaType.split("/")[1] ?? "png").split("+")[0] || "png";
      const file = path.join(cacheDir, `${sha}.${ext}`);
      try {
        if (!fs.existsSync(file)) fs.writeFileSync(file, buffer);
        attachments.push({ kind: "image", path: file, mediaType });
      } catch {
        texts.push(`[image could not be cached: ${mediaType}]`);
      }
    }
  }
  const isError = (result as { isError?: boolean })?.isError === true;
  const text = texts.join("\n").trim();
  return {
    ok: !isError,
    content: text || (isError ? "the MCP tool reported an error" : "(the MCP tool returned no text)"),
    attachments: attachments.length ? attachments : undefined,
  };
}

/** `mcp__<server>__<tool>`, sanitized to OpenAI's tool-name alphabet and 64 characters. */
export function qualifiedName(server: string, tool: string): string {
  return `mcp__${server}__${tool}`.replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 64);
}

export class McpHub {
  private entries = new Map<string, Entry>();
  private cache: McpToolEntry[] = [];
  private cacheDir: string;
  private errors = new Map<string, string>();

  constructor(
    private logger: Logger,
    private getConfig: () => McvConfig,
    cacheDir?: string,
  ) {
    this.cacheDir = cacheDir ?? path.join(dataDir(), "cache", "mcp");
  }

  async startAll(): Promise<void> {
    const config = this.getConfig();
    for (const [name, server] of Object.entries(config.mcpServers ?? {})) {
      if (server.disabled) continue;
      try {
        await this.ensure(name);
      } catch (e) {
        const message = e instanceof Error ? e.message : String(e);
        this.errors.set(name, message);
        this.logger.warn(`mcp ${name} did not start: ${message}`);
      }
    }
    this.rebuildCache();
  }

  async ensure(name: string): Promise<Entry> {
    const existing = this.entries.get(name);
    if (existing) return existing;
    const config = this.getConfig().mcpServers[name] as McpServerConfig | undefined;
    if (!config || config.disabled) throw new Error(`mcp server ${name} is not configured`);

    let lastError: unknown;
    for (let attempt = 0; attempt < 2; attempt += 1) {
      let transport: Transport | null = null;
      try {
        if ("url" in config && config.url) {
          transport = new HttpTransport(config.url, config.headers ?? {}, this.logger);
        } else if ("command" in config && config.command) {
          const stdio = new StdioTransport(
            {
              command: config.command,
              args: config.args ?? [],
              env: config.env,
              cwd: config.cwd,
            },
            this.logger,
          );
          await stdio.start();
          transport = stdio;
        } else {
          throw new Error(`mcp server ${name} has neither a command nor a url`);
        }

        const client = new McpClient(transport);
        await client.initialize();
        const tools = await client.listTools();
        const entry: Entry = { name, transport, client, tools };
        this.entries.set(name, entry);
        this.errors.delete(name);
        this.rebuildCache();
        return entry;
      } catch (e) {
        await transport?.close().catch(() => {});
        lastError = e;
        if (attempt === 0) {
          const message = e instanceof Error ? e.message : String(e);
          this.logger.info(`mcp ${name}: first start attempt failed (${message}); trying once more`);
          await new Promise((resolve) => setTimeout(resolve, 1500));
        }
      }
    }
    throw lastError;
  }

  async call(
    server: string,
    tool: string,
    args: Record<string, unknown>,
    timeoutMs: number,
    signal?: AbortSignal,
  ): Promise<ToolResult> {
    let entry: Entry;
    try {
      entry = await this.ensure(server);
    } catch (e) {
      return { ok: false, content: `mcp ${server} is unavailable: ${e instanceof Error ? e.message : String(e)}` };
    }
    try {
      const result = await entry.client.call(tool, args, timeoutMs, signal);
      return normalizeContent(result, this.cacheDir);
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      await this.drop(server).catch(() => {});
      return { ok: false, content: `mcp ${server}/${tool} failed: ${message}` };
    }
  }

  async drop(name: string): Promise<void> {
    const entry = this.entries.get(name);
    if (!entry) return;
    this.entries.delete(name);
    await entry.transport.close().catch(() => {});
    this.rebuildCache();
  }

  listTools(): McpToolEntry[] {
    return this.cache;
  }

  status(): McpServerStatus[] {
    const config = this.getConfig();
    return Object.entries(config.mcpServers ?? {}).map(([name, server]) => {
      const entry = this.entries.get(name);
      return {
        name,
        transport: "url" in server && server.url ? "http" : "stdio",
        disabled: server.disabled === true,
        ready: !!entry,
        tools: entry?.tools.length ?? 0,
        error: this.errors.get(name) ?? null,
      };
    });
  }

  private rebuildCache(): void {
    const seen = new Map<string, number>();
    const cache: McpToolEntry[] = [];
    for (const entry of this.entries.values()) {
      for (const tool of entry.tools) {
        let name = qualifiedName(entry.name, tool.name);
        const count = seen.get(name) ?? 0;
        seen.set(name, count + 1);
        if (count > 0) name = `${name.slice(0, 61)}_${count + 1}`;
        cache.push({
          server: entry.name,
          tool: tool.name,
          qualified: name,
          description: tool.description ?? "",
          parameters: normaliseSchema(tool.inputSchema),
          readOnlyHint: tool.annotations?.readOnlyHint === true,
        });
      }
    }
    this.cache = cache;
  }

  async closeAll(): Promise<void> {
    for (const name of [...this.entries.keys()]) await this.drop(name);
    this.cache = [];
  }
}

function normaliseSchema(schema: Record<string, unknown> | undefined): Record<string, unknown> {
  if (!schema || typeof schema !== "object") return { type: "object", properties: {} };
  if (schema.type === "object" || schema.properties) return schema;
  return { type: "object", properties: {}, ...schema };
}

