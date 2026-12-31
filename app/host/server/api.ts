import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { WebSocketServer, WebSocket } from "ws";
import { isInside } from "./agent/tools/registry.js";
import { kindOfFile, mergeDeliverables, WorkspaceTracker } from "./agent/deliverables.js";
import { parseMetrics, sampleGpuSensors, sampleSystemSensors } from "./monitor.js";
import { addSkillFolder, createSkill, deleteSkill, listSkills, toggleSkill, updateSkill } from "./skills.js";
import { APP_REPO, BASALT_REPO, checkUpdates, ghReleases, installAppUpdate, updateBasalt } from "./updates.js";
import { ensureVideoDlls, findBasaltBinary, probeFfmpeg } from "./ffmpeg.js";
import type { McvConfig } from "./types.js";
import type { Logger } from "./logger.js";
import { normalizeConfig, publicConfig } from "./config.js";

/** Tool calls that can leave a new or changed file behind. */
const WRITING_TOOLS = new Set(["shell", "write_file", "edit_file"]);
import type { BasaltLifecycle } from "./basalt/lifecycle.js";
import { createToolRegistry, ToolRegistry } from "./agent/tools/index.js";
import { groupToolsForClient } from "./agent/tools/groups.js";
import type { AgentLoop } from "./agent/loop.js";
import type { SessionManager } from "./agent/sessions.js";
import type { ChatStore } from "./store.js";
import { newId } from "./store.js";
import type { McpHub } from "./agent/mcp/hub.js";
import { dataDir, portPath, ensureDir } from "./paths.js";
import { availableModels, readCatalog } from "./models/catalog.js";
import {
  boundaryForMessages,
  create as createCheckpoint,
  ensureRepo,
  info as checkpointInfo,
  findForMessages,
  list as listCheckpoints,
  remove as removeCheckpoints,
  restore as restoreCheckpoint,
  status as checkpointStatus,
} from "./agent/checkpoints.js";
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
        case "debug.trace":
          this.opts.logger.trace(String(msg.label ?? ""), msg.detail ?? "");
          return;
        case "basalt.status":
          send(ws, { type: "basalt.state", state: this.opts.lifecycle.getState() });
          return;
        case "basalt.start": {
          // A cold pack on a slow disk can take well over ten minutes; do not give up on it.
          const result = await this.opts.lifecycle.start({
            load: msg.load !== false,
            timeoutMs: typeof msg.timeoutMs === "number" ? msg.timeoutMs : 30 * 60_000,
          });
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
        case "debug.read": {
          const file = this.opts.logger.traceFile();
          if (!file) {
            send(ws, { type: "debug.log", enabled: false, path: null, text: "", lines: 0 });
            return;
          }
          try {
            const stat = fs.statSync(file);
            const all = fs.readFileSync(file, "utf8");
            const text = all.length > 200_000 ? all.slice(-200_000) : all;
            send(ws, {
              type: "debug.log",
              enabled: true,
              path: file,
              text,
              lines: all.split("\n").length,
              size: stat.size,
            });
          } catch (e) {
            send(ws, {
              type: "debug.log",
              enabled: true,
              path: file,
              text: "",
              lines: 0,
              error: e instanceof Error ? e.message : String(e),
            });
          }
          return;
        }
        case "ffmpeg.probe":        case "ffmpeg.status":
          send(ws, { type: "ffmpeg.status", status: probeFfmpeg(this.basaltBinDir()) });
          return;
        case "ffmpeg.install": {
          this.broadcast({ type: "ffmpeg.progress", phase: "download", loaded: 0, total: null });
          const result = await ensureVideoDlls(this.basaltBinDir(), this.opts.logger, (progress) => {
            this.broadcast({ type: "ffmpeg.progress", ...progress });
          });
          // Broadcast the outcome: the socket that started the install may have gone away.
          this.broadcast({ type: "ffmpeg.result", result, status: probeFfmpeg(this.basaltBinDir()) });
          send(ws, {
            type: "ffmpeg.result",
            result,
            status: probeFfmpeg(this.basaltBinDir()),
          });
          return;
        }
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
        case "models.available": {
          // A pack that is still being fetched (or was interrupted) is not downloaded.
          // Completeness comes from the file on disk, so a half-written pack never reads as ready.
          const inFlight = new Set(
            this.opts.downloads
              .list()
              .filter((entry) => entry.state !== "done")
              .map((entry) => entry.id),
          );
          send(ws, {
            type: "models.available",
            available: availableModels(this.opts.config).map((entry) => ({
              ...entry,
              downloaded: entry.downloaded && !inFlight.has(entry.id),
            })),
            catalogKnown: readCatalog(this.opts.config.basaltRoot).length > 0,
            hfFound: findHf() !== null,
          });
          return;
        }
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
        case "basalt.update":
        case "basalt.install": {
          const version = msg.type === "basalt.install" && msg.version ? String(msg.version) : undefined;
          const started = Date.now();
          const result = await updateBasalt(
            this.opts.config.basaltRoot,
            version,
            (received, total) => {
              const elapsed = Math.max(0.5, (Date.now() - started) / 1000);
              const rate = received / elapsed;
              const etaSeconds = total > 0 ? Math.max(0, Math.round((total - received) / Math.max(1, rate))) : null;
              this.broadcast({ type: "basalt.progress", received, total, etaSeconds });
            },
            this.opts.logger,
          );
          if (result.ok && result.path) {
            this.opts.reloadConfig({ ...this.opts.config, basaltRoot: result.path });
            this.opts.logger.info(`basalt ${result.version} installed at ${result.path}`);
            send(ws, { type: "config.get", config: publicConfig(this.opts.config) });
          }
          send(ws, { type: "basalt.updated", ...result });
          return;
        }
        case "app.install": {
          const version = msg.version ? String(msg.version) : undefined;
          const repo = this.opts.config.update?.repo?.trim() || APP_REPO;
          const started = Date.now();
          this.broadcast({ type: "app.progress", received: 0, total: 0, etaSeconds: null });
          const result = await installAppUpdate(repo, version, (received, total) => {
            const elapsed = Math.max(0.5, (Date.now() - started) / 1000);
            const rate = received / elapsed;
            const etaSeconds = total > 0 ? Math.max(0, Math.round((total - received) / Math.max(1, rate))) : null;
            this.broadcast({ type: "app.progress", received, total, etaSeconds });
          });
          if (result.ok && result.path && result.kind) {
            // The installer replaces the running exe, so it must start only once the app is gone.
            // It waits for that itself, then puts the app back. The flag makes the quit reliable
            // even if the page cannot call a command; the message lets a healthy page do it at once.
            this.launchAppInstaller(result.path, result.kind);
            try {
              fs.writeFileSync(path.join(dataDir(), "quit.flag"), String(Date.now()), "utf8");
            } catch {
              /* the page's own quit still applies */
            }
            this.opts.logger.info(`app ${result.version} installer ready at ${result.path}; quitting`);
            this.broadcast({ type: "app.quit" });
          } else {
            this.opts.logger.warn(`app update failed: ${result.error ?? "unknown"}`);
          }
          send(ws, { type: "app.installed", ok: result.ok, version: result.version, asset: result.asset, error: result.error });
          this.broadcast({ type: "app.installed", ok: result.ok, version: result.version, asset: result.asset, error: result.error });
          return;
        }
        case "updates.versions": {
          const repo = this.opts.config.update?.repo?.trim() ?? "";
          const [mcv, basalt] = await Promise.all([
            repo ? ghReleases(repo) : Promise.resolve([]),
            ghReleases(BASALT_REPO),
          ]);
          send(ws, { type: "updates.versions", mcv, basalt });
          return;
        }
        case "updates.check":
          send(ws, {
            type: "updates.checked",
            check: await checkUpdates(this.opts.config.update?.repo ?? "", this.opts.config.basaltRoot),
          });
          return;
        case "storage.info":
          send(ws, { type: "storage.info", ...(await this.storageInfo()) });
          return;
        case "storage.delete": {
          const result = this.deleteModel(String(msg.name ?? ""));
          send(ws, { type: "storage.deleted", ...result });
          send(ws, { type: "storage.info", ...(await this.storageInfo()) });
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
            ...(chat ? await checkpointStatus(chat.id) : { repo: false, tracked: 0, modified: 0, untracked: 0 }),
          });
          return;
        }
        case "checkpoints.list": {
          const chat = this.opts.store.get(String(msg.chatId));
          send(ws, { type: "checkpoints.list", chatId: String(msg.chatId), checkpoints: chat ? await listCheckpoints(chat.id) : [] });
          return;
        }
        case "checkpoints.create": {
          const chat = this.opts.store.get(String(msg.chatId));
          if (!chat) {
            send(ws, { type: "error", message: "no such chat" });
            return;
          }
          const result = await createCheckpoint(chat.id, chat.workspace, String(msg.label ?? ""), chat.messages.length);
          send(ws, { type: "checkpoints.created", chatId: chat.id, ...result });
          send(ws, { type: "checkpoints.list", chatId: chat.id, checkpoints: await listCheckpoints(chat.id) });
          return;
        }
        case "checkpoints.restore": {
          const chat = this.opts.store.get(String(msg.chatId));
          if (!chat) {
            send(ws, { type: "error", message: "no such chat" });
            return;
          }
          const hash = String(msg.hash ?? "");
          const result = await restoreCheckpoint(chat.id, hash);
          const checkpoint = result.ok ? await checkpointInfo(chat.id, hash) : null;
          const msgs = checkpoint ? boundaryForMessages(checkpoint, chat.messages) : null;
          if (result.ok && msgs !== null && msgs <= chat.messages.length) {
            chat.messages = chat.messages.slice(0, msgs);
            chat.updatedAt = Date.now();
            this.opts.store.save(chat);
            send(ws, { type: "chat.get", chat });
            send(ws, { type: "chat.list", chats: this.opts.store.list() });
          }
          send(ws, { type: "checkpoints.restored", chatId: chat.id, ...result });
          return;
        }
        case "checkpoints.init": {
          const chat = this.opts.store.get(String(msg.chatId));
          if (!chat) {
            send(ws, { type: "error", message: "no such chat" });
            return;
          }
          const result = await ensureRepo(chat.id, chat.workspace);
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
        case "skills.list":
          send(ws, { type: "skills.list", skills: listSkills() });
          return;
        case "tools.list": {
          const tools = this.opts.registry.list().map((tool) => ({
            name: tool.name,
            description: tool.description,
            group: tool.group,
          }));
          send(ws, {
            type: "tools.list",
            tools,
            groups: groupToolsForClient(tools),
            servers: this.opts.hub?.status() ?? [],
          });
          return;
        }
        case "skills.save": {
          const saved = msg.id ? updateSkill(String(msg.id), msg.patch ?? {}) : createSkill(msg.patch ?? {});
          send(ws, { type: "skills.list", skills: listSkills() });
          send(ws, { type: "skills.saved", skill: saved });
          return;
        }
        case "skills.toggle": {
          const skill = toggleSkill(String(msg.id), msg.enabled !== false);
          send(ws, { type: "skills.list", skills: listSkills() });
          send(ws, { type: "skills.saved", skill });
          return;
        }
        case "skills.delete":
          deleteSkill(String(msg.id));
          send(ws, { type: "skills.list", skills: listSkills() });
          return;
        case "skills.add": {
          const result = addSkillFolder(String(msg.dir ?? ""));
          send(ws, { type: "skills.list", skills: listSkills() });
          send(ws, { type: "skills.added", ...result });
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
          // Whether the host is still generating for this chat, so the client keeps the composer
          // locked when it comes back from another view mid-answer.
          send(ws, { type: "chat.get", chat, busy: this.opts.sessions.isBusy(String(msg.chatId)) });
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
          if (rewind) {
            if (this.opts.sessions.get(source.id).busy) {
              send(ws, { type: "error", message: "wait for the answer to stop before rewinding" });
              return;
            }
            // Rewind stays in this chat: drop everything from that message on and put
            // the workspace back to how it was just before it.
            const rewound = source.messages[index];
            const prompt =
              rewound?.role === "user" && typeof rewound.content === "string" ? rewound.content : "";
            const target = await findForMessages(source.id, index, source.messages);
            let restored = false;
            if (target) restored = (await restoreCheckpoint(source.id, target.hash)).ok;
            source.messages = source.messages.slice(0, index);
            source.updatedAt = Date.now();
            this.opts.store.save(source);
            try {
              await createCheckpoint(source.id, source.workspace, `rewind to message ${index + 1}`, source.messages.length);
            } catch (e) {
              this.opts.logger.warn(`checkpoint after rewind failed: ${e instanceof Error ? e.message : String(e)}`);
            }
            send(ws, {
              type: "chat.rewound",
              chat: source,
              chats: this.opts.store.list(),
              restored,
              // Put the rewound question back in the composer so it can be re-sent or edited.
              prompt,
            });
            return;
          }
          const upto = index + 1;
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
          await removeCheckpoints(String(msg.chatId));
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
          if (typeof msg.thinkingBudget === "number" && msg.thinkingBudget >= 0) chat.thinkingBudget = Math.round(msg.thinkingBudget);
          if (msg.response && typeof msg.response === "object") chat.response = { ...chat.response, ...(msg.response as Record<string, unknown>) };
          if (typeof msg.workspace === "string" && msg.workspace.trim()) chat.workspace = msg.workspace;
          // Per-chat scopes: an empty array means "everything", so null clears the selection too.
          if (Array.isArray(msg.tools) || msg.tools === null) {
            chat.tools = Array.isArray(msg.tools) ? msg.tools.map(String).filter(Boolean) : undefined;
          }
          if (Array.isArray(msg.skills) || msg.skills === null) {
            chat.skills = Array.isArray(msg.skills) ? msg.skills.map(String).filter(Boolean) : undefined;
          }
          if (msg.skillSettings && typeof msg.skillSettings === "object") {
            const next: Record<string, { rule?: string; stateless?: boolean }> = {};
            for (const [id, value] of Object.entries(
              msg.skillSettings as Record<string, { rule?: unknown; stateless?: unknown }>,
            )) {
              next[String(id)] = {
                rule: typeof value?.rule === "string" ? value.rule : undefined,
                stateless: typeof value?.stateless === "boolean" ? value.stateless : undefined,
              };
            }
            chat.skillSettings = next;
          }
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
          // Unknown requests are ignored (an older client can send types this host
          // does not know); replying would only toast "unknown message: …".
          this.opts.logger.warn(`ignored unknown ws message: ${type}`);
          return;
      }
    } catch (e) {
      send(ws, { type: "error", message: e instanceof Error ? e.message : String(e) });
    }
  }

  /** How much of the models folder's drive is free, and the .basalt files in it. */
  private async storageInfo(): Promise<{
    freeBytes: number;
    totalBytes: number;
    usedBytes: number;
    models: Array<{ name: string; sizeBytes: number }>;
  }> {
    const target = path.resolve(this.opts.config.modelsFolder);
    let freeBytes = 0;
    let totalBytes = 0;
    try {
      const stat = (fs as typeof fs & { statfsSync?: (p: string) => { bavail: number; blocks: number; bsize: number } }).statfsSync?.(target);
      if (stat) {
        freeBytes = stat.bavail * stat.bsize;
        totalBytes = stat.blocks * stat.bsize;
      }
    } catch {
      /* the drive may not be reachable */
    }
    const models: Array<{ name: string; sizeBytes: number }> = [];
    let usedBytes = 0;
    try {
      for (const entry of fs.readdirSync(target)) {
        if (!entry.toLowerCase().endsWith(".basalt")) continue;
        try {
          const stat = fs.statSync(path.join(target, entry));
          models.push({ name: entry.replace(/\.basalt$/i, ""), sizeBytes: stat.size });
          usedBytes += stat.size;
        } catch {
          /* a file that vanished */
        }
      }
    } catch {
      /* the folder may not exist */
    }
    models.sort((a, b) => b.sizeBytes - a.sizeBytes);
    return { freeBytes, totalBytes, usedBytes, models };
  }

  private deleteModel(name: string): { ok: boolean; error?: string } {
    const target = path.resolve(this.opts.config.modelsFolder);
    try {
      const matches = fs.readdirSync(target).filter(
        (entry) => entry.toLowerCase().endsWith(".basalt") && entry.replace(/\.basalt$/i, "") === name,
      );
      for (const entry of matches) fs.rmSync(path.join(target, entry), { force: true });
      return { ok: matches.length > 0 };
    } catch (e) {
      return { ok: false, error: e instanceof Error ? e.message : String(e) };
    }
  }

  private async monitorSnapshot(): Promise<MonitorSnapshot> {
    const client = this.opts.lifecycle.getClient();
    const health = (await client?.health().catch(() => null)) ?? null;
    const status = client ? ((await client.status().catch(() => null)) as Record<string, unknown> | null) : null;
    const metricsRaw = await client?.metrics().catch(() => null);
    let metricsJson: unknown = null;
    if (typeof metricsRaw === "string") {
      try {
        metricsJson = JSON.parse(metricsRaw);
      } catch {
        metricsJson = null;
      }
    } else if (metricsRaw != null) {
      metricsJson = metricsRaw;
    }
    const [sensors, system] = await Promise.all([sampleGpuSensors(), sampleSystemSensors()]);
    const prometheus = parseMetrics(metricsJson);
    // The engine's own numbers are authoritative when the server is up; the OS and nvidia-smi fill in
    // (or replace) them so the cards keep reading while no model is running.
    prometheus.gpuClock = prometheus.gpuClock ?? sensors.gpuClock;
    prometheus.energyWh = sensors.energyWh;
    prometheus.gpuPower = prometheus.gpuPower ?? sensors.power;
    prometheus.gpuUtil = prometheus.gpuUtil ?? sensors.util;
    prometheus.gpuTemp = prometheus.gpuTemp ?? sensors.temp;
    prometheus.vramUsedBytes = prometheus.vramUsedBytes ?? sensors.memUsedBytes;
    prometheus.vramTotalBytes = prometheus.vramTotalBytes ?? sensors.memTotalBytes;
    prometheus.cpuLoad = prometheus.cpuLoad ?? system.cpuLoad;
    prometheus.diskReadMbps = prometheus.diskReadMbps ?? system.diskReadMbps;
    prometheus.ramUsedBytes = prometheus.ramUsedBytes ?? system.ramUsedBytes;
    prometheus.ramTotalBytes = prometheus.ramTotalBytes ?? system.ramTotalBytes;
    const metrics = metricsJson == null ? null : JSON.stringify(metricsJson);
    const models = client ? ((await client.models().catch(() => null)) as { data?: unknown[] } | null)?.data ?? [] : [];
    return {
      health,
      status,
      metrics,
      prometheus,
      models,
      logs: this.opts.logger.tail(200),
    };
  }

  /**
   * Run the downloaded installer once the app is gone: it replaces the running exe. The wrapper
   * waits for the app process to disappear, installs silently, then starts the app again. It runs
   * detached, so the app quitting (which takes the host process tree with it) leaves it alone.
   */
  private launchAppInstaller(installer: string, kind: "nsis" | "msi" | "ps1"): void {
    const appExe = (process.env.MCV_APP_EXE ?? "").trim();
    const script = path.join(
      path.dirname(installer),
      `install-${Date.now()}.ps1`,
    );
    // Run the installer with Start-Process -Wait: calling it with `&` from this hidden shell
    // leaves the installer without an exit code and it never actually installs.
    const run =
      kind === "msi"
        ? String.raw`Start-Process msiexec -ArgumentList '/i',"$installer",'/quiet','/norestart' -Wait`
        : kind === "ps1"
          ? String.raw`Start-Process powershell -ArgumentList '-NoProfile','-ExecutionPolicy','Bypass','-File',"$installer" -Wait`
          : String.raw`Start-Process -FilePath "$installer" -ArgumentList '/S' -Wait`;
    const lines = [
      `$installer = ${JSON.stringify(installer)}`,
      `$app = ${JSON.stringify(appExe)}`,
      `$deadline = (Get-Date).AddSeconds(180)`,
      `while ((Get-Process -Name bbdc -ErrorAction SilentlyContinue) -and (Get-Date) -lt $deadline) { Start-Sleep -Milliseconds 400 }`,
      `Start-Sleep -Seconds 2`,
      run,
      `if ($app -and (Test-Path $app)) { Start-Process $app }`,
    ];
    try {
      fs.writeFileSync(script, lines.join("\n"), "utf8");
      // `start` puts the wrapper in its own session: it must outlive the app (and the host tree).
      const child = spawn(
        "cmd",
        ["/c", "start", "", "/b", "powershell", "-NoProfile", "-ExecutionPolicy", "Bypass", "-WindowStyle", "Hidden", "-File", script],
        { stdio: "ignore", windowsHide: true },
      );
      child.on("error", () => {
        this.opts.logger.warn("could not start the app installer wrapper");
      });
    } catch (e) {
      this.opts.logger.warn(`could not schedule the app installer: ${e instanceof Error ? e.message : String(e)}`);
    }
  }

  /** Folder that holds basalt.exe: where Basalt looks for the FFmpeg DLLs. */
  private basaltBinDir(): string {
    const binary = findBasaltBinary(this.opts.config.basaltRoot);
    return binary ? path.dirname(binary) : path.join(this.opts.config.basaltRoot, "bin");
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
    let changed = false;
    for (const message of chat.messages) {
      if (message.role !== "assistant" || !message.toolCalls?.length || message.deliverables?.length) continue;
      if (!message.toolCalls.some((call) => WRITING_TOOLS.has(call.name))) continue;
      const ts = message.ts ?? chat.createdAt;
      if (Date.now() - ts > 2 * 3600_000) continue;
      const tracker = new WorkspaceTracker(chat.workspace);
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

    // The page asks the host to hand a web address to the default browser. Doing it here (same origin) avoids
    // relying on a Tauri command from remote-served content.
    if (pathname === "/api/open" && req.method === "GET") {
      const target = url.searchParams.get("url") ?? "";
      if (!/^https?:\/\//i.test(target)) {
        res.writeHead(400, { "Content-Type": "text/plain" });
        res.end("only http(s) links can be opened");
        return;
      }
      this.opts.logger.info(`opening in the browser: ${target}`);
      const child = spawn("cmd", ["/c", "start", "", target], { stdio: "ignore", windowsHide: true });
      child.on("error", () => {
        this.opts.logger.warn(`could not open ${target}`);
      });
      res.writeHead(204);
      res.end();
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
        res.writeHead(403, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ error: "outside-root" }));
        return;
      }
      let stat: fs.Stats;
      try {
        stat = fs.statSync(target);
      } catch {
        res.writeHead(404, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ error: "not-found" }));
        return;
      }
      if (!stat.isFile()) {
        res.writeHead(404, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ error: "not-found" }));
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
        try {
          payload.text = fs.readFileSync(target, "utf8").slice(0, 500_000);
        } catch {
          res.writeHead(500, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ error: "unreadable" }));
          return;
        }
      } else {
        // A binary file: say so instead of answering as if it had no preview at all.
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ ...payload, error: "binary" }));
        return;
      }
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify(payload));
      return;
    }

    if (pathname === "/api/files/open" && req.method === "GET") {
      const target = path.resolve(url.searchParams.get("path") || "");
      const root = path.resolve(url.searchParams.get("root") || this.opts.config.workspaceRoot);
      const how = url.searchParams.get("how") === "folder" ? "folder" : url.searchParams.get("how") === "directory" ? "directory" : "app";
      if (!target || !isInside(root, target)) {
        res.writeHead(403);
        res.end();
        return;
      }
      try {
        const stat = fs.statSync(target);
        const toOpen = how === "directory" ? target : how === "folder" ? path.dirname(target) : target;
        if (stat.isFile() || how !== "app") {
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

    if (pathname.startsWith("/api/chats/") && pathname.endsWith("/export") && req.method === "GET") {
      const id = pathname.slice("/api/chats/".length, -"/export".length);
      const chat = this.opts.store.get(id);
      if (!chat) {
        res.writeHead(404);
        res.end();
        return;
      }
      const payload = JSON.stringify(
        { schema: "mcv.session-log/1", exportedAt: new Date().toISOString(), session: chat },
        null,
        2,
      );
      const name = (chat.title || "chat").replace(/[^\p{L}\p{N}._-]+/gu, "-").slice(0, 80) || "chat";
      res.writeHead(200, {
        "Content-Type": "application/json; charset=utf-8",
        "Content-Disposition": `attachment; filename="${name}-session-log.json"`,
        "Content-Length": Buffer.byteLength(payload),
        "Cache-Control": "no-store",
      });
      res.end(payload);
      return;
    }

    if (pathname === "/api/monitor/export" && req.method === "GET") {
      const snapshot = await this.monitorSnapshot();
      const payload = JSON.stringify({ schema: "mcv.monitor-snapshot/1", exportedAt: new Date().toISOString(), snapshot }, null, 2);
      res.writeHead(200, {
        "Content-Type": "application/json; charset=utf-8",
        "Content-Disposition": 'attachment; filename="monitor-snapshot.json"',
        "Content-Length": Buffer.byteLength(payload),
        "Cache-Control": "no-store",
      });
      res.end(payload);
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
    return createToolRegistry(this.opts.config, this.opts.logger, this.opts.hub);
  }
}

export type { Chat };
