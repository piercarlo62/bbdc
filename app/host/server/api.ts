import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { WebSocketServer, WebSocket } from "ws";
import { isInside } from "./agent/tools/registry.js";
import { kindOfFile, mergeDeliverables, WorkspaceTracker } from "./agent/deliverables.js";
import type { McvConfig } from "./types.js";
import type { Logger } from "./logger.js";
import { normalizeConfig, publicConfig } from "./config.js";
import type { BasaltLifecycle } from "./basalt/lifecycle.js";
import { createToolRegistry, ToolRegistry } from "./agent/tools/index.js";
import type { AgentLoop } from "./agent/loop.js";
import type { SessionManager } from "./agent/sessions.js";
import type { ChatStore } from "./store.js";
import { newId } from "./store.js";
import type { McpHub } from "./agent/mcp/hub.js";
import { portPath, ensureDir } from "./paths.js";
import { availableModels, readCatalog } from "./models/catalog.js";
import { create as createCheckpoint, initRepo, list as listCheckpoints, restore as restoreCheckpoint, status as checkpointStatus } from "./agent/checkpoints.js";
import { findHf } from "./models/download.js";
import type { Downloads } from "./models/downloads.js";
import type { Attachment, ApprovalDecision, ApprovalRequest, Chat, GateMode, MonitorSnapshot, ThinkingLevel } from "./types.js";

function mediaTypeOf(path: string): string {
  const ext = path.split(".").pop()?.toLowerCase() ?? "";
  const types: Record<string, string> = {
    png: "image/png",
    jpg: "image/jpeg",
    jpeg: "image/jpeg",
    gif: "image/gif",
    webp: "image/webp",
    bmp: "image/bmp",
    svg: "image/svg+xml",
    pdf: "application/pdf",
    txt: "text/plain",
    md: "text/markdown",
    markdown: "text/markdown",
    json: "application/json",
    csv: "text/csv",
    tsv: "text/tab-separated-values",
    log: "text/plain",
    xml: "application/xml",
    yaml: "application/yaml",
    yml: "application/yaml",
    html: "text/html",
    css: "text/css",
    js: "text/javascript",
    ts: "text/javascript",
    py: "text/x-python",
    rs: "text/plain",
    docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
    xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  };
  return types[ext] ?? "application/octet-stream";
}

interface FileEntry {
  path: string;
  name: string;
  size: number;
  mtime: number;
  isDir: boolean;
}

const SKIP_DIRS = new Set(["node_modules", ".git", "target", "dist", ".cache", ".vscode", ".idea"]);

/** One directory level: folders first, then files, newest first. Hidden entries are skipped. */
function listFiles(dir: string): FileEntry[] {
  let entries: fs.Dirent[];
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return [];
  }
  const rows: FileEntry[] = [];
  for (const entry of entries) {
    if (entry.name.startsWith(".") || SKIP_DIRS.has(entry.name)) continue;
    const abs = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      rows.push({ path: entry.name, name: entry.name, size: 0, mtime: 0, isDir: true });
    } else if (entry.isFile()) {
      try {
        const stat = fs.statSync(abs);
        rows.push({ path: entry.name, name: entry.name, size: stat.size, mtime: stat.mtimeMs, isDir: false });
      } catch {
        /* unreadable */
      }
    }
  }
  return rows.sort((a, b) => (a.isDir === b.isDir ? b.mtime - a.mtime : a.isDir ? -1 : 1));
}

// Works both under tsx/ESM (import.meta.url) and the bundled CJS build (__dirname).
const here =
  typeof __dirname !== "undefined" ? __dirname : path.dirname(fileURLToPath(import.meta.url));

function findPublicDir(): string {
  const candidates = [
    path.resolve(here, "public"),
    path.resolve(here, "server", "public"),
    path.resolve(here, "..", "..", "server", "public"),
  ];
  for (const candidate of candidates) {
    if (fs.existsSync(path.join(candidate, "index.html"))) return candidate;
  }
  return candidates[0];
}

const PUBLIC_DIR = findPublicDir();

interface ClientMessage {
  type: string;
  [key: string]: unknown;
}

interface PendingApproval {
  req: ApprovalRequest;
  resolve: (decision: ApprovalDecision) => void;
}

export interface ApiOptions {
  config: McvConfig;
  logger: Logger;
  lifecycle: BasaltLifecycle;
  registry: ToolRegistry;
  loop: AgentLoop;
  sessions: SessionManager;
  store: ChatStore;
  hub: McpHub;
  downloads: Downloads;
  reloadConfig: (next: McvConfig) => McvConfig;
}

function send(ws: WebSocket, payload: unknown): void {
  if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(payload));
}

export class ApiServer {
  private server: http.Server;
  private wss: WebSocketServer;
  private clients = new Set<WebSocket>();
  private approvals = new Map<string, PendingApproval>();
  private backfilled = new Set<string>();
  private port = 0;

  constructor(private opts: ApiOptions) {
    this.server = http.createServer((req, res) => this.onRequest(req, res));
    this.wss = new WebSocketServer({ server: this.server, path: "/ws" });
    this.wss.on("connection", (ws) => this.onConnection(ws));
  }

  listen(): Promise<number> {
    return new Promise((resolve, reject) => {
      this.server.once("error", reject);
      this.server.listen(0, "127.0.0.1", () => {
        const addr = this.server.address();
        this.port = typeof addr === "object" && addr ? addr.port : 0;
        try {
          ensureDir(path.dirname(portPath()));
          fs.writeFileSync(portPath(), String(this.port), "utf8");
        } catch {
          /* the port file is a convenience */
        }
        this.opts.logger.info(`HTTP + WS listening on 127.0.0.1:${this.port}`);
        resolve(this.port);
      });
    });
  }

  getPort(): number {
    return this.port;
  }

  close(): Promise<void> {
    for (const ws of this.clients) ws.close();
    return new Promise((resolve) => this.wss.close(() => this.server.close(() => resolve())));
  }

  broadcast(payload: unknown): void {
    for (const ws of this.clients) send(ws, payload);
  }

  private onConnection(ws: WebSocket): void {
    this.clients.add(ws);
    send(ws, { type: "config", config: publicConfig(this.opts.config) });
    send(ws, { type: "basalt.state", state: this.opts.lifecycle.getState() });
    send(ws, { type: "downloads.status", downloads: this.opts.downloads.list() });
    send(ws, { type: "logs.tail", lines: this.opts.logger.tail(200) });
    ws.on("message", (data) => {
      let msg: ClientMessage;
      try {
        msg = JSON.parse(String(data)) as ClientMessage;
      } catch {
        return;
      }
      void this.onMessage(ws, msg);
    });
    ws.on("close", () => this.clients.delete(ws));
  }

  private async onMessage(ws: WebSocket, msg: ClientMessage): Promise<void> {
    const { type } = msg;
    try {
      switch (type) {
        case "config.get":
          send(ws, { type: "config", config: publicConfig(this.opts.config) });
          return;
        case "config.set": {
          const patch = (msg.config ?? {}) as Partial<McvConfig>;
          const merged = normalizeConfig({
            ...this.opts.config,
            ...patch,
            server: { ...this.opts.config.server, ...(patch.server ?? {}) },
            chat: { ...this.opts.config.chat, ...(patch.chat ?? {}) },
            web: { ...this.opts.config.web, ...(patch.web ?? {}) },
          });
          const apiKey = (patch.server as Record<string, unknown> | undefined)?.apiKey;
          if (typeof apiKey === "string" && apiKey && !apiKey.includes("…")) {
            merged.server.apiKey = apiKey;
          }
          this.opts.reloadConfig(merged);
          send(ws, { type: "config", config: publicConfig(merged) });
          return;
        }
        case "basalt.status":
          send(ws, { type: "basalt.state", state: this.opts.lifecycle.getState() });
          return;
        case "basalt.start": {
          const result = await this.opts.lifecycle.start({ load: msg.load !== false });
          send(ws, { type: "basalt.state", state: this.opts.lifecycle.getState(), result });
          return;
        }
        case "basalt.stop":
          await this.opts.lifecycle.stop();
          send(ws, { type: "basalt.state", state: this.opts.lifecycle.getState() });
          return;
        case "basalt.refresh":
          await this.opts.lifecycle.refresh();
          send(ws, { type: "basalt.state", state: this.opts.lifecycle.getState() });
          return;
        case "models.load":
          send(ws, { type: "basalt.state", state: await this.control("load", String(msg.model ?? "")) });
          return;
        case "models.unload":
          send(ws, { type: "basalt.state", state: await this.control("unload") });
          return;
        case "models.sleep":
          send(ws, { type: "basalt.state", state: await this.control("sleep") });
          return;
        case "models.wake":
          send(ws, { type: "basalt.state", state: await this.control("wake") });
          return;
        case "models.list": {
          const client = this.opts.lifecycle.getClient();
          if (!client) {
            send(ws, { type: "models.list", models: [], error: "server is not running" });
            return;
          }
          try {
            send(ws, { type: "models.list", models: await client.models() });
          } catch (e) {
            send(ws, { type: "models.list", models: [], error: e instanceof Error ? e.message : String(e) });
          }
          return;
        }
        case "models.available":
          send(ws, {
            type: "models.available",
            available: availableModels(this.opts.config),
            catalogKnown: readCatalog(this.opts.config.basaltRoot).length > 0,
            hfFound: findHf() !== null,
          });
          return;
        case "downloads.status":
          send(ws, { type: "downloads.status", downloads: this.opts.downloads.list() });
          return;
        case "downloads.start": {
          const id = String(msg.id ?? "");
          const entry = availableModels(this.opts.config).find((item) => item.id === id);
          if (!entry) {
            send(ws, { type: "error", message: `unknown model: ${id}` });
            return;
          }
          if (!entry.pack) {
            send(ws, { type: "error", message: `${id} has no published pack` });
            return;
          }
          const result = await this.opts.downloads.start(id, entry.pack, this.opts.config.modelsFolder);
          send(ws, { type: "downloads.status", downloads: this.opts.downloads.list() });
          if (!result.ok) send(ws, { type: "error", message: result.error });
          return;
        }
        case "downloads.resume": {
          const id = String(msg.id ?? "");
          const result = await this.opts.downloads.resume(id);
          send(ws, { type: "downloads.status", downloads: this.opts.downloads.list() });
          if (!result.ok) send(ws, { type: "error", message: result.error });
          return;
        }
        case "monitor.tick": {
          send(ws, { type: "monitor.tick", snapshot: await this.monitorSnapshot() });
          return;
        }
        case "chat.setModel": {
          const chat = this.opts.store.get(String(msg.chatId));
          if (chat) {
            chat.model = String(msg.model ?? "") || null;
            this.opts.store.save(chat);
            send(ws, { type: "chat.get", chat });
          }
          return;
        }
        case "chat.setThinking": {
          const chat = this.opts.store.get(String(msg.chatId));
          if (chat) {
            chat.thinking = String(msg.thinking ?? "default") as ThinkingLevel;
            this.opts.store.save(chat);
            send(ws, { type: "chat.get", chat });
          }
          return;
        }
        case "workspace.open": {
          const chat = this.opts.store.get(String(msg.chatId));
          const dir = chat?.workspace ?? this.opts.config.workspaceRoot;
          const command = process.platform === "win32" ? "explorer.exe" : process.platform === "darwin" ? "open" : "xdg-open";
          try {
            spawn(command, [dir], { detached: true, stdio: "ignore" }).unref();
            this.opts.logger.info(`opened ${dir} in the file manager`);
          } catch (e) {
            send(ws, { type: "error", message: `could not open the folder: ${e instanceof Error ? e.message : String(e)}` });
          }
          return;
        }
        case "checkpoints.status": {
          const chat = this.opts.store.get(String(msg.chatId));
          send(ws, {
            type: "checkpoints.status",
            chatId: String(msg.chatId),
            workspace: chat?.workspace ?? "",
            ...(chat ? await checkpointStatus(chat.workspace) : { repo: false, tracked: 0, modified: 0, untracked: 0 }),
          });
          return;
        }
        case "checkpoints.list": {
          const chat = this.opts.store.get(String(msg.chatId));
          send(ws, { type: "checkpoints.list", chatId: String(msg.chatId), checkpoints: chat ? await listCheckpoints(chat.workspace) : [] });
          return;
        }
        case "checkpoints.create": {
          const chat = this.opts.store.get(String(msg.chatId));
          if (!chat) {
            send(ws, { type: "error", message: "no such chat" });
            return;
          }
          const result = await createCheckpoint(chat.workspace, String(msg.label ?? ""));
          send(ws, { type: "checkpoints.created", chatId: chat.id, ...result });
          send(ws, { type: "checkpoints.list", chatId: chat.id, checkpoints: await listCheckpoints(chat.workspace) });
          return;
        }
        case "checkpoints.restore": {
          const chat = this.opts.store.get(String(msg.chatId));
          if (!chat) {
            send(ws, { type: "error", message: "no such chat" });
            return;
          }
          const result = await restoreCheckpoint(chat.workspace, String(msg.hash ?? ""));
          send(ws, { type: "checkpoints.restored", chatId: chat.id, ...result});
          return;
        }
        case "checkpoints.init": {
          const chat = this.opts.store.get(String(msg.chatId));
          if (!chat) {
            send(ws, { type: "error", message: "no such chat" });
            return;
          }
          const result = await initRepo(chat.workspace);
          send(ws, { type: "checkpoints.initialized", chatId: chat.id, ...result });
          return;
        }
        case "mcp.status":
          send(ws, { type: "mcp.status", servers: this.opts.hub.status() });
          return;
        case "mcp.restart": {
          const name = String(msg.name ?? "");
          if (name) await this.opts.hub.drop(name);
          await this.opts.hub.startAll();
          send(ws, { type: "mcp.status", servers: this.opts.hub.status() });
          return;
        }
        case "logs.tail":
          send(ws, { type: "logs.tail", lines: this.opts.logger.tail(Number(msg.count ?? 200)) });
          return;
        case "chat.list":
          send(ws, { type: "chat.list", chats: this.opts.store.list() });
          return;
        case "chat.get": {
          const chat = this.opts.store.get(String(msg.chatId));
          if (chat && this.backfillChat(chat)) this.opts.store.save(chat);
          send(ws, { type: "chat.get", chat });
          return;
        }
        case "chat.create": {
          const chat = this.opts.store.create({
            title: msg.title ? String(msg.title) : undefined,
            workspace: msg.workspace ? String(msg.workspace) : this.opts.config.workspaceRoot,
            mode: (msg.mode as GateMode) ?? this.opts.config.chat.mode,
            useTools: typeof msg.useTools === "boolean" ? msg.useTools : this.opts.config.chat.useTools,
            thinking: (typeof msg.thinking === "string" ? msg.thinking : this.opts.config.chat.thinking) as ThinkingLevel,
          });
          send(ws, { type: "chat.created", chat, chats: this.opts.store.list() });
          return;
        }
        case "chat.rename": {
          const chat = this.opts.store.get(String(msg.chatId));
          if (!chat) {
            send(ws, { type: "error", message: "no such chat" });
            return;
          }
          chat.title = String(msg.title ?? "").trim().slice(0, 80) || "New chat";
          chat.updatedAt = Date.now();
          this.opts.store.save(chat);
          send(ws, { type: "chat.get", chat });
          this.broadcast({ type: "chat.list", chats: this.opts.store.list() });
          return;
        }
        case "chat.editMessage": {
          const chat = this.opts.store.get(String(msg.chatId));
          if (!chat) {
            send(ws, { type: "error", message: "no such chat" });
            return;
          }
          const index = Number(msg.index);
          if (!Number.isInteger(index) || index < 0 || index >= chat.messages.length) {
            send(ws, { type: "error", message: "bad message index" });
            return;
          }
          chat.messages[index].content = String(msg.content ?? "");
          chat.messages = chat.messages.slice(0, index + 1);
          chat.updatedAt = Date.now();
          this.opts.store.save(chat);
          send(ws, { type: "chat.get", chat });
          return;
        }
        case "chat.branch": {
          const source = this.opts.store.get(String(msg.chatId));
          if (!source) {
            send(ws, { type: "error", message: "no such chat" });
            return;
          }
          const index = Number(msg.index);
          if (!Number.isInteger(index) || index < 0 || index >= source.messages.length) {
            send(ws, { type: "error", message: "bad message index" });
            return;
          }
          const rewind = msg.rewind === true;
          const upto = rewind ? index : index + 1;
          const now = Date.now();
          const branch: Chat = {
            ...source,
            id: newId("chat"),
            title: (msg.title ? String(msg.title) : `${source.title} (branch)`).slice(0, 80),
            sessionId: newId("mcv"),
            messages: source.messages.slice(0, upto).map((m) => ({ ...m })),
            createdAt: now,
            updatedAt: now,
          };
          this.opts.store.save(branch);
          send(ws, {
            type: "chat.created",
            chat: branch,
            chats: this.opts.store.list(),
            rewindPrompt: rewind ? source.messages[index].content : undefined,
          });
          return;
        }
        case "chat.delete":
          this.opts.sessions.remove(String(msg.chatId));
          this.opts.store.delete(String(msg.chatId));
          send(ws, { type: "chat.list", chats: this.opts.store.list() });
          return;
        case "chat.send":
          await this.onChatSend(ws, String(msg.chatId), String(msg.text ?? ""), Array.isArray(msg.attachments) ? msg.attachments : []);
          return;
        case "chat.stop":
          this.opts.loop.stop(String(msg.chatId));
          return;
        case "chat.prefs": {
          const chat = this.opts.store.get(String(msg.chatId));
          if (!chat) {
            send(ws, { type: "error", message: "no such chat" });
            return;
          }
          if (typeof msg.mode === "string") chat.mode = msg.mode as GateMode;
          if (typeof msg.useTools === "boolean") chat.useTools = msg.useTools;
          if (typeof msg.thinking === "string") chat.thinking = msg.thinking as ThinkingLevel;
          if (typeof msg.workspace === "string" && msg.workspace.trim()) chat.workspace = msg.workspace;
          this.opts.store.save(chat);
          send(ws, { type: "chat.get", chat });
          return;
        }
        case "approval.respond":
          this.resolveApproval(String(msg.approvalId), String(msg.decision) as ApprovalDecision);
          return;
        case "shutdown":
          send(ws, { type: "shutdown" });
          void this.shutdown();
          return;
        default:
          send(ws, { type: "error", message: `unknown message: ${type}` });
      }
    } catch (e) {
      send(ws, { type: "error", message: e instanceof Error ? e.message : String(e) });
    }
  }

  private async monitorSnapshot(): Promise<MonitorSnapshot> {
    const client = this.opts.lifecycle.getClient();
    const health = (await client?.health().catch(() => null)) ?? null;
    const status = client ? ((await client.status().catch(() => null)) as Record<string, unknown> | null) : null;
    const metricsRaw = await client?.metrics().catch(() => null);
    const metrics =
      metricsRaw == null
        ? null
        : typeof metricsRaw === "string"
          ? metricsRaw
          : JSON.stringify(metricsRaw, null, 2);
    const models = client ? ((await client.models().catch(() => null)) as { data?: unknown[] } | null)?.data ?? [] : [];
    return { health, status, metrics, models, logs: this.opts.logger.tail(200) };
  }

  private async control(kind: "load" | "unload" | "sleep" | "wake", model = ""): Promise<ReturnType<BasaltLifecycle["getState"]>> {
    if (kind === "load") await this.opts.lifecycle.load(model || undefined);
    else if (kind === "unload") await this.opts.lifecycle.unload();
    else if (kind === "sleep") await this.opts.lifecycle.sleep();
    else await this.opts.lifecycle.wake();
    return this.opts.lifecycle.getState();
  }

  /**
   * Chats from before the workspace tracker only have deliverables for write_file/edit_file. Give
   * their shell commands a bounded sweep so files a script created still show up. Once per chat.
   */
  private backfillChat(chat: Chat): boolean {
    if (this.backfilled.has(chat.id)) return false;
    this.backfilled.add(chat.id);
    const known = new Set(chat.messages.flatMap((m) => (m.deliverables ?? []).map((d) => d.abs)));
    const attachmentsDir = this.opts.config.chat.attachmentsDir.trim() || path.join(chat.workspace, "attachments");
    let changed = false;
    for (const message of chat.messages) {
      if (message.role !== "assistant" || !message.toolCalls?.length || message.deliverables?.length) continue;
      if (!message.toolCalls.some((call) => call.name === "shell")) continue;
      const ts = message.ts ?? chat.createdAt;
      if (Date.now() - ts > 2 * 3600_000) continue;
      const tracker = new WorkspaceTracker(chat.workspace, [attachmentsDir]);
      const found = tracker.sweepSince(ts).filter((d) => !known.has(d.abs));
      if (!found.length) continue;
      message.deliverables = mergeDeliverables(message.deliverables, found);
      for (const d of found) known.add(d.abs);
      changed = true;
    }
    return changed;
  }

  private async onChatSend(ws: WebSocket, chatId: string, text: string, attachments: unknown[] = []): Promise<void> {
    const chat = this.opts.store.get(chatId);
    if (!chat) {
      send(ws, { type: "error", message: "no such chat" });
      return;
    }
    if (!text.trim() && attachments.length === 0) return;
    if (!this.opts.lifecycle.getClient()) {
      send(ws, { type: "chat.event", chatId, event: { kind: "error", message: "Basalt is not running; start it in Settings" } });
      return;
    }
    const resolved: Attachment[] = [];
    const attachmentsDir = this.opts.config.chat.attachmentsDir.trim() || path.join(chat.workspace, "attachments");
    for (const raw of attachments) {
      if (!raw || typeof raw !== "object") continue;
      const item = raw as Record<string, unknown>;
      const name = String(item.name ?? path.basename(String(item.path ?? ""))) || "attachment";
      const media = String(item.mediaType ?? "application/octet-stream");
      const dataBase64 = typeof item.dataBase64 === "string" ? item.dataBase64 : "";
      const source = typeof item.path === "string" ? item.path : "";
      const ext = name.split(".").pop()?.toLowerCase() ?? "";
      const image = /\.(png|jpe?g|gif|webp|bmp|svg)$/i.test(name);
      const textLike = ["txt", "md", "markdown", "json", "csv", "tsv", "log", "xml", "yaml", "yml", "ini", "toml", "js", "ts", "py", "rs", "go", "java", "c", "cpp", "h", "sh", "ps1", "bat", "html", "css", "sql"].includes(ext);
      const kind: Attachment["kind"] = image ? "image" : textLike ? "text" : "file";
      try {
        fs.mkdirSync(attachmentsDir, { recursive: true });
        const dest = path.join(attachmentsDir, `${Date.now()}_${name}`);
        if (dataBase64) {
          fs.writeFileSync(dest, Buffer.from(dataBase64, "base64"));
        } else if (source) {
          fs.copyFileSync(source, dest);
        } else {
          continue;
        }
        if (kind === "image") {
          resolved.push({ kind, path: dest, mediaType: mediaTypeOf(dest) });
        } else if (kind === "text") {
          const content = fs.readFileSync(dest, "utf8");
          resolved.push({
            kind,
            path: dest,
            mediaType: "text/plain",
            text: content.length > 1_000_000 ? content.slice(0, 1_000_000) + "\n… [truncated]" : content,
          });
        } else {
          const bytes = fs.readFileSync(dest);
          resolved.push({
            kind,
            path: dest,
            mediaType: media || mediaTypeOf(dest),
            filename: path.basename(dest),
            dataUrl: `data:${media || mediaTypeOf(dest)};base64,${bytes.toString("base64")}`,
          });
        }
      } catch (e) {
        this.opts.logger.warn(`attachment ${name} could not be read: ${e instanceof Error ? e.message : String(e)}`);
      }
    }
    await this.opts.loop.runTurn(chat, text, resolved);
  }

  private resolveApproval(approvalId: string, decision: ApprovalDecision): void {
    const pending = this.approvals.get(approvalId);
    if (!pending) return;
    this.approvals.delete(approvalId);
    pending.resolve(decision);
    this.broadcast({ type: "approval.resolved", approvalId, decision });
  }

  /** Called by the agent loop; returns the promise the turn awaits. */
  requestApproval(req: ApprovalRequest, signal: AbortSignal): Promise<ApprovalDecision> {
    return new Promise((resolve) => {
      this.approvals.set(req.id, { req, resolve });
      this.broadcast({ type: "approval.request", approval: req });
      signal.addEventListener(
        "abort",
        () => {
          if (this.approvals.delete(req.id)) resolve("deny");
        },
        { once: true },
      );
    });
  }

  private async onRequest(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
    const url = new URL(req.url ?? "/", `http://127.0.0.1:${this.port}`);
    const pathname = url.pathname;
    res.setHeader("Access-Control-Allow-Origin", "*");
    res.setHeader("Access-Control-Allow-Headers", "*");
    res.setHeader("Access-Control-Allow-Methods", "GET,POST,OPTIONS");
    if (req.method === "OPTIONS") {
      res.writeHead(204);
      res.end();
      return;
    }

    if (pathname === "/api/health") {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ ok: true, port: this.port, service: "mcv-host" }));
      return;
    }

    if (pathname === "/api/config" && req.method === "GET") {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify(publicConfig(this.opts.config)));
      return;
    }

    if (pathname === "/api/basalt" && req.method === "GET") {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify(this.opts.lifecycle.getState()));
      return;
    }

    if (pathname === "/api/shutdown" && req.method === "POST") {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ ok: true }));
      void this.shutdown();
      return;
    }

    if (pathname === "/api/models/catalog" && req.method === "GET") {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ available: availableModels(this.opts.config), hfFound: findHf() !== null }));
      return;
    }

    if (pathname === "/api/files" && req.method === "GET") {
      const dir = path.resolve(url.searchParams.get("dir") || this.opts.config.workspaceRoot);
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify(listFiles(dir)));
      return;
    }

    if (pathname === "/api/file" && req.method === "GET") {
      const target = path.resolve(url.searchParams.get("path") || "");
      const root = path.resolve(url.searchParams.get("root") || this.opts.config.workspaceRoot);
      if (!target || !isInside(root, target)) {
        res.writeHead(403);
        res.end();
        return;
      }
      try {
        const stat = fs.statSync(target);
        if (!stat.isFile()) {
          res.writeHead(404);
          res.end();
          return;
        }
        res.writeHead(200, {
          "Content-Type": mediaTypeOf(target),
          "Content-Length": stat.size,
          "Cache-Control": "no-store",
        });
        fs.createReadStream(target).pipe(res);
      } catch {
        res.writeHead(404);
        res.end();
      }
      return;
    }

    if (pathname === "/api/files/preview" && req.method === "GET") {
      const target = path.resolve(url.searchParams.get("path") || "");
      const root = path.resolve(url.searchParams.get("root") || this.opts.config.workspaceRoot);
      if (!target || !isInside(root, target)) {
        res.writeHead(403);
        res.end();
        return;
      }
      try {
        const stat = fs.statSync(target);
        if (!stat.isFile()) {
          res.writeHead(404);
          res.end();
          return;
        }
        const kind = kindOfFile(target);
        const payload: Record<string, unknown> = {
          kind,
          name: path.basename(target),
          path: target,
          size: stat.size,
          mtime: stat.mtimeMs,
        };
        if (kind === "image" || kind === "pdf") {
          payload.rawUrl = `/api/file?path=${encodeURIComponent(target)}&root=${encodeURIComponent(root)}`;
        } else if (kind === "html" || kind === "markdown" || kind === "code" || kind === "text" || kind === "csv") {
          payload.text = fs.readFileSync(target, "utf8").slice(0, 500_000);
        }
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify(payload));
      } catch {
        res.writeHead(404);
        res.end();
      }
      return;
    }

    if (pathname === "/api/files/open" && req.method === "GET") {
      const target = path.resolve(url.searchParams.get("path") || "");
      const root = path.resolve(url.searchParams.get("root") || this.opts.config.workspaceRoot);
      const how = url.searchParams.get("how") === "folder" ? "folder" : "app";
      if (!target || !isInside(root, target)) {
        res.writeHead(403);
        res.end();
        return;
      }
      try {
        const stat = fs.statSync(target);
        const toOpen = how === "folder" ? path.dirname(target) : target;
        if (stat.isFile() || how === "folder") {
          spawn("cmd", ["/c", "start", "", toOpen], { detached: true, stdio: "ignore" }).unref();
        }
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ ok: true }));
      } catch {
        res.writeHead(404);
        res.end();
      }
      return;
    }

    if (pathname === "/api/downloads" && req.method === "GET") {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ downloads: this.opts.downloads.list() }));
      return;
    }

    if (pathname === "/api/monitor" && req.method === "GET") {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify(await this.monitorSnapshot()));
      return;
    }

    if (pathname === "/api/logs" && req.method === "GET") {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify(this.opts.logger.tail(Number(url.searchParams.get("count") ?? 200))));
      return;
    }

    this.serveStatic(pathname, res);
  }

  private serveStatic(pathname: string, res: http.ServerResponse): void {
    const index = path.join(PUBLIC_DIR, "index.html");
    if (!fs.existsSync(index)) {
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
      res.end(
        "<!doctype html><meta charset=\"utf-8\"><title>MCV</title>" +
          "<p>The MCV UI has not been built. Run <code>npm --prefix app/host run build</code>, or use the Vite dev server.</p>",
      );
      return;
    }
    const safe = pathname === "/" ? "index.html" : pathname.replace(/^\/+/, "");
    const file = path.resolve(PUBLIC_DIR, safe);
    if (!file.startsWith(PUBLIC_DIR)) {
      res.writeHead(403);
      res.end();
      return;
    }
    if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) {
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
      res.end(fs.readFileSync(index));
      return;
    }
    const ext = path.extname(file).toLowerCase();
    const types: Record<string, string> = {
      ".html": "text/html; charset=utf-8",
      ".js": "text/javascript; charset=utf-8",
      ".mjs": "text/javascript; charset=utf-8",
      ".css": "text/css; charset=utf-8",
      ".json": "application/json",
      ".svg": "image/svg+xml",
      ".png": "image/png",
      ".ico": "image/x-icon",
      ".woff2": "font/woff2",
      ".map": "application/json",
    };
    res.writeHead(200, { "Content-Type": types[ext] ?? "application/octet-stream" });
    fs.createReadStream(file).pipe(res);
  }

  private async shutdown(): Promise<void> {
    await this.opts.lifecycle.stop();
    await this.close();
    process.exit(0);
  }

  /** The registry is rebuilt when config changes (custom tools / groups). */
  rebuildRegistry(): ToolRegistry {
    return createToolRegistry(this.opts.config, this.opts.logger);
  }
}

export type { Chat };
