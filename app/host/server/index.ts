import { loadConfig, saveConfig } from "./config.js";
import { logger } from "./logger.js";
import { BasaltLifecycle } from "./basalt/lifecycle.js";
import { applyTools, createToolRegistry } from "./agent/tools/index.js";
import { McpHub } from "./agent/mcp/hub.js";
import { Downloads } from "./models/downloads.js";
import { create as createCheckpoint } from "./agent/checkpoints.js";
import { AgentLoop } from "./agent/loop.js";
import { SessionManager } from "./agent/sessions.js";
import { ChatStore } from "./store.js";
import { ApiServer } from "./api.js";
import type { ApprovalDecision, ApprovalRequest, BasaltState, LogLine, McvConfig } from "./types.js";

let config: McvConfig = loadConfig();
logger.info(`basalt root: ${config.basaltRoot || "(not found)"} · models folder: ${config.modelsFolder}`);
logger.setTrace(config.debugTrace?.enabled && config.debugTrace?.dir ? config.debugTrace.dir : null);
const lifecycle = new BasaltLifecycle(config, logger);

// Safety net for the desktop shell being killed instead of closed: when the app that owns this host
// disappears, stop Basalt (with its process tree) so nothing is left holding the GPU or the port.
if (process.env.MCV_HOST_WATCHDOG === "1") {
  const parentPid = process.ppid;
  const watchdog = setInterval(() => {
    let alive = true;
    try {
      process.kill(parentPid, 0);
    } catch {
      alive = false;
    }
    if (alive) return;
    clearInterval(watchdog);
    logger.warn("the desktop app went away; stopping Basalt and exiting");
    void lifecycle.stop().finally(() => process.exit(0));
  }, 2000);
  watchdog.unref?.();
}
const hub = new McpHub(logger, () => config);
const downloads = new Downloads(logger);
downloads.startMonitoring();
let registry = createToolRegistry(config, logger, hub);
const sessions = new SessionManager();
const store = new ChatStore();

let broadcast: (payload: unknown) => void = () => {};
let requestApproval: (req: ApprovalRequest, signal: AbortSignal) => Promise<ApprovalDecision> = () =>
  Promise.resolve("deny");

const loop = new AgentLoop({
  get config() {
    return config;
  },
  logger,
  get registry() {
    return registry;
  },
  sessions,
  getClient: () => lifecycle.getClient(),
  getStats: () => lifecycle.getState().stats,
  getHealth: () => lifecycle.getState().health,
  getModel: () => lifecycle.getState().model ?? config.models[0]?.alias ?? "",
  emit: (chatId, event) => broadcast({ type: "chat.event", chatId, event }),
  askApproval: (req, signal) => requestApproval(req, signal),
  save: (chat) => store.save(chat),
  prepareTurn: async () => {
    await hub.startAll();
    applyTools(registry, config, hub);
    const names = registry.list().map((tool) => tool.name);
    logger.info(`tools for turn (${names.length}): ${names.join(", ")}`);
  },
  maybeCheckpoint: async (chat, label) => {
    if (!config.checkpoints.enabled) return;
    const result = await createCheckpoint(chat.id, chat.workspace, label, chat.messages.length);
    if (result.ok) logger.info(`checkpoint ${result.hash?.slice(0, 8) ?? "?"} (${label}) for chat ${chat.id}`);
  },
});

const api = new ApiServer({
  get config() {
    return config;
  },
  logger,
  lifecycle,
  get registry() {
    return registry;
  },
  loop,
  sessions,
  store,
  hub,
  downloads,
  reloadConfig: (next: McvConfig) => {
    config = next;
    saveConfig(next);
    logger.setTrace(next.debugTrace?.enabled && next.debugTrace?.dir ? next.debugTrace.dir : null);
    lifecycle.setConfig(next);
    registry = createToolRegistry(next, logger, hub);
    // A server added or edited here comes up by itself; Restart MCP stays for forcing a re-read.
    void hub
      .startAll()
      .then(() => {
        applyTools(registry, next, hub);
        broadcast({ type: "mcp.status", servers: hub.status() });
      })
      .catch((e: unknown) => logger.warn(`mcp start after config change failed: ${e instanceof Error ? e.message : String(e)}`));
    logger.info("configuration saved");
    return next;
  },
});

broadcast = (payload) => api.broadcast(payload);
requestApproval = (req, signal) => api.requestApproval(req, signal);
downloads.onChange = () => broadcast({ type: "downloads.status", downloads: downloads.list() });

logger.subscribe((line: LogLine) => broadcast({ type: "logs.line", line }));
lifecycle.subscribe((state: BasaltState) => broadcast({ type: "basalt.state", state }));

// The configured tool servers start with the app, so nothing waits for the first chat message.
void (async () => {
  try {
    await hub.startAll();
    applyTools(registry, config, hub);
    const summary = hub
      .status()
      .map((server) => `${server.name}${server.ready ? "" : ` (${server.error ?? "not started"})`}`)
      .join(", ");
    logger.info(`mcp servers: ${summary || "none configured"}`);
    broadcast({ type: "mcp.status", servers: hub.status() });
  } catch (e) {
    logger.warn(`mcp start failed: ${e instanceof Error ? e.message : String(e)}`);
  }
})();

let shuttingDown = false;
async function shutdown(code = 0): Promise<void> {
  if (shuttingDown) return;
  shuttingDown = true;
  logger.info("shutting down");
  try {
    await lifecycle.stop();
  } catch (e) {
    logger.warn(`basalt stop: ${e instanceof Error ? e.message : String(e)}`);
  }
  try {
    await hub.closeAll();
  } catch {
    /* the hub is already down */
  }
  downloads.stopMonitoring();
  try {
    await api.close();
  } catch {
    /* already closed */
  }
  process.exit(code);
}

process.on("SIGINT", () => void shutdown(0));
process.on("SIGTERM", () => void shutdown(0));
process.on("uncaughtException", (err) => {
  logger.error(`uncaught: ${err.stack ?? err.message}`);
});
process.on("unhandledRejection", (reason) => {
  logger.error(`unhandled rejection: ${reason instanceof Error ? reason.stack : String(reason)}`);
});

async function main(): Promise<void> {
  const port = await api.listen();
  logger.info(`MCV host ready at http://127.0.0.1:${port}`);
  console.log(`MCV_PORT=${port}`);
}

void main();
