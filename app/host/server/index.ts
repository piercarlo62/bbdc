import { loadConfig, saveConfig } from "./config.js";
import { logger } from "./logger.js";
import { BasaltLifecycle } from "./basalt/lifecycle.js";
import { applyTools, createToolRegistry } from "./agent/tools/index.js";
import { McpHub } from "./agent/mcp/hub.js";
import { Downloads } from "./models/downloads.js";
import { create as createCheckpoint, status as checkpointStatus } from "./agent/checkpoints.js";
import { AgentLoop } from "./agent/loop.js";
import { SessionManager } from "./agent/sessions.js";
import { ChatStore } from "./store.js";
import { ApiServer } from "./api.js";
import type { ApprovalDecision, ApprovalRequest, BasaltState, LogLine, McvConfig } from "./types.js";

let config: McvConfig = loadConfig();
const lifecycle = new BasaltLifecycle(config, logger);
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
  getModel: () => lifecycle.getState().model ?? config.models[0]?.alias ?? "",
  emit: (chatId, event) => broadcast({ type: "chat.event", chatId, event }),
  askApproval: (req, signal) => requestApproval(req, signal),
  save: (chat) => store.save(chat),
  prepareTurn: async () => {
    await hub.startAll();
    applyTools(registry, config, hub);
  },
  maybeCheckpoint: async (chat) => {
    if (!config.checkpoints.enabled) return;
    const status = await checkpointStatus(chat.workspace);
    if (!status.repo || status.tracked === 0) return;
    const result = await createCheckpoint(chat.workspace, "");
    if (result.ok) logger.info(`checkpoint ${result.hash?.slice(0, 8) ?? "?"} in ${chat.workspace}`);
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
    lifecycle.setConfig(next);
    registry = createToolRegistry(next, logger, hub);
    logger.info("configuration saved");
    return next;
  },
});

broadcast = (payload) => api.broadcast(payload);
requestApproval = (req, signal) => api.requestApproval(req, signal);
downloads.onChange = () => broadcast({ type: "downloads.status", downloads: downloads.list() });

logger.subscribe((line: LogLine) => broadcast({ type: "logs.line", line }));
lifecycle.subscribe((state: BasaltState) => broadcast({ type: "basalt.state", state }));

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
