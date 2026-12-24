import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { configPath, dataDir, ensureDir, workspaceDefault } from "./paths.js";
import type {
  BasaltModelConfig,
  CompactionSettings,
  GateMode,
  McvConfig,
  McpServerConfig,
  CustomToolConfig,
  ThinkingLevel,
} from "./types.js";

export const CONFIG_VERSION = 1;

export function generateApiKey(): string {
  return "mcv_" + crypto.randomBytes(24).toString("hex");
}

const THINKING_LEVELS: ThinkingLevel[] = ["none", "default", "low", "medium", "high", "max"];

export function defaultConfig(): McvConfig {
  const home = workspaceDefault();
  return {
    version: CONFIG_VERSION,
    basaltRoot: "",
    modelsFolder: path.join(home, "BasaltModels"),
    models: [],
    server: {
      host: "127.0.0.1",
      port: 8091,
      apiKey: generateApiKey(),
      maxRunning: 1,
    },
    mcpServers: {},
    customTools: [],
    toolGroupsOff: [],
    blockedFolders: [path.join(os.homedir(), ".ssh"), path.join(os.homedir(), ".aws"), path.join(os.homedir(), ".config")],
    workspaceRoot: home,
    web: { provider: "duckduckgo", key: "" },
    checkpoints: { enabled: false },
    chat: {
      mode: "manual",
      useTools: true,
      thinking: "default",
      defaultThinking: "default",
      askWorkspaceOnNewChat: true,
      compaction: { enabled: true, thresholdPct: 70, keepLast: 6, mode: "summarize" },
      attachmentsDir: "",
    },
  };
}

const GATE_MODES: GateMode[] = ["manual", "plan", "bypass"];

function asString(value: unknown, fallback = ""): string {
  return typeof value === "string" ? value : fallback;
}

function asNumber(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

function asBool(value: unknown, fallback: boolean): boolean {
  return typeof value === "boolean" ? value : fallback;
}

function normalizeModel(raw: unknown): BasaltModelConfig | null {
  if (!raw || typeof raw !== "object") return null;
  const m = raw as Record<string, unknown>;
  const model = asString(m.model).trim();
  if (!model) return null;
  return {
    model,
    alias: asString(m.alias, path.basename(model).replace(/\.[^.]+$/, "")),
    gpu: asString(m.gpu, "0"),
    kv: asString(m.kv, "int8"),
    maxContext: asNumber(m.maxContext, 131072),
    vision: asString(m.vision, "dynamic"),
    pleIo: asString(m.pleIo, "ram"),
    mmapExperts: asBool(m.mmapExperts, false),
    effort: asString(m.effort, "").trim() || undefined,
    pack: asString(m.pack, "").trim() || undefined,
    selected: asBool(m.selected, true),
  };
}

function normalizeCompaction(raw: Record<string, unknown>, fallback: CompactionSettings): CompactionSettings {
  const pct = asNumber(raw.thresholdPct, fallback.thresholdPct);
  const keep = asNumber(raw.keepLast, fallback.keepLast);
  return {
    enabled: asBool(raw.enabled, fallback.enabled),
    thresholdPct: Math.min(100, Math.max(1, pct)),
    keepLast: Math.min(50, Math.max(0, Math.round(keep))),
    mode: raw.mode === "drop" ? "drop" : "summarize",
  };
}

function normalizeMcp(raw: unknown): McpServerConfig | null {
  if (!raw || typeof raw !== "object") return null;
  const m = raw as Record<string, unknown>;
  if (typeof m.url === "string" && m.url.trim()) {
    return {
      url: m.url.trim(),
      headers: m.headers && typeof m.headers === "object" ? (m.headers as Record<string, string>) : undefined,
      disabled: asBool(m.disabled, false),
    };
  }
  if (typeof m.command === "string" && m.command.trim()) {
    return {
      command: m.command.trim(),
      args: Array.isArray(m.args) ? m.args.map((a) => String(a)) : [],
      env: m.env && typeof m.env === "object" ? (m.env as Record<string, string>) : undefined,
      cwd: typeof m.cwd === "string" ? m.cwd : undefined,
      disabled: asBool(m.disabled, false),
    };
  }
  return null;
}

function normalizeCustomTool(raw: unknown): CustomToolConfig | null {
  if (!raw || typeof raw !== "object") return null;
  const m = raw as Record<string, unknown>;
  const name = asString(m.name).trim();
  if (!/^[A-Za-z0-9_-]{1,32}$/.test(name)) return null;
  const kind = m.kind === "command" ? "command" : "instruction";
  return {
    name,
    kind,
    description: asString(m.description),
    command: typeof m.command === "string" ? m.command : undefined,
    enabled: asBool(m.enabled, true),
  };
}

export function normalizeConfig(raw: unknown): McvConfig {
  const d = defaultConfig();
  if (!raw || typeof raw !== "object") return d;
  const r = raw as Record<string, unknown>;
  const server = (r.server && typeof r.server === "object" ? r.server : {}) as Record<string, unknown>;
  const chat = (r.chat && typeof r.chat === "object" ? r.chat : {}) as Record<string, unknown>;
  const web = (r.web && typeof r.web === "object" ? r.web : {}) as Record<string, unknown>;

  const mode = asString(chat.mode) as GateMode;
  const thinking = asString(chat.thinking, d.chat.thinking) as ThinkingLevel;
  const compactionRaw = (chat.compaction && typeof chat.compaction === "object" ? chat.compaction : {}) as Record<string, unknown>;
  const checkpoints = (r.checkpoints && typeof r.checkpoints === "object" ? r.checkpoints : {}) as Record<string, unknown>;
  const models = Array.isArray(r.models)
    ? r.models.map(normalizeModel).filter((m): m is BasaltModelConfig => m !== null)
    : [];
  const cfg: McvConfig = {
    version: CONFIG_VERSION,
    basaltRoot: asString(r.basaltRoot, d.basaltRoot),
    modelsFolder:
      asString(r.modelsFolder, "") ||
      (models[0] ? path.dirname(models[0].model) : path.join(workspaceDefault(), "BasaltModels")),
    models,
    server: {
      host: asString(server.host, d.server.host),
      port: asNumber(server.port, d.server.port),
      apiKey: asString(server.apiKey, "") || d.server.apiKey,
      maxRunning: Math.max(1, asNumber(server.maxRunning, d.server.maxRunning)),
    },
    mcpServers: {},
    customTools: [],
    toolGroupsOff: Array.isArray(r.toolGroupsOff) ? r.toolGroupsOff.map(String) : [],
    blockedFolders: Array.isArray(r.blockedFolders) && r.blockedFolders.length
      ? r.blockedFolders.map((f) => path.resolve(String(f)))
      : d.blockedFolders,
    workspaceRoot: asString(r.workspaceRoot, d.workspaceRoot),
    web: { provider: asString(web.provider, d.web.provider), key: asString(web.key, "") },
    checkpoints: { enabled: asBool(checkpoints.enabled, false) },
    chat: {
      mode: GATE_MODES.includes(mode) ? mode : "manual",
      useTools: asBool(chat.useTools, true),
      thinking: THINKING_LEVELS.includes(thinking) ? thinking : "default",
      defaultThinking: THINKING_LEVELS.includes(asString(chat.defaultThinking, "") as ThinkingLevel)
        ? (asString(chat.defaultThinking) as ThinkingLevel)
        : "default",
      askWorkspaceOnNewChat: asBool(chat.askWorkspaceOnNewChat, true),
      compaction: normalizeCompaction(compactionRaw, d.chat.compaction),
      attachmentsDir: asString(chat.attachmentsDir, "").trim(),
    },
  };

  if (r.mcpServers && typeof r.mcpServers === "object") {
    for (const [name, value] of Object.entries(r.mcpServers as Record<string, unknown>)) {
      if (!/^[A-Za-z0-9_-]{1,32}$/.test(name)) continue;
      const normalized = normalizeMcp(value);
      if (normalized) cfg.mcpServers[name] = normalized;
    }
  }
  if (Array.isArray(r.customTools)) {
    for (const value of r.customTools) {
      const tool = normalizeCustomTool(value);
      if (tool && !cfg.customTools.some((t) => t.name === tool.name)) cfg.customTools.push(tool);
    }
  }
  return cfg;
}

export function loadConfig(dir?: string): McvConfig {
  const file = configPath(dir);
  try {
    const raw = JSON.parse(fs.readFileSync(file, "utf8"));
    return normalizeConfig(raw);
  } catch {
    return defaultConfig();
  }
}

export function saveConfig(cfg: McvConfig, dir?: string): void {
  const target = dir ?? dataDir();
  ensureDir(target);
  const file = configPath(target);
  const tmp = file + ".tmp";
  fs.writeFileSync(tmp, JSON.stringify({ ...cfg, version: CONFIG_VERSION }, null, 2), "utf8");
  fs.renameSync(tmp, file);
}

/** The config as the UI sees it: secrets masked, never the real API key. */
export function publicConfig(cfg: McvConfig): Omit<McvConfig, "server"> & {
  server: Omit<McvConfig["server"], "apiKey"> & { apiKeyMasked: string; apiKeySet: boolean };
} {
  const key = cfg.server.apiKey;
  return {
    ...cfg,
    server: {
      host: cfg.server.host,
      port: cfg.server.port,
      maxRunning: cfg.server.maxRunning,
      apiKeyMasked: key ? key.slice(0, 7) + "…" + key.slice(-4) : "",
      apiKeySet: key.length > 0,
    },
  };
}

export function validateBasaltRoot(root: string): string | null {
  if (!root.trim()) return "Basalt root is empty";
  const exe = basaltBinary(root);
  if (!exe) return `No basalt binary under ${root}/bin`;
  return null;
}

export function basaltBinary(root: string): string | null {
  if (!root) return null;
  const names = process.platform === "win32" ? ["basalt.exe"] : ["basalt"];
  for (const name of names) {
    const candidate = path.join(root, "bin", name);
    if (fs.existsSync(candidate)) return candidate;
  }
  return null;
}

export function validateConfig(cfg: McvConfig): string[] {
  const errors: string[] = [];
  const rootError = validateBasaltRoot(cfg.basaltRoot);
  if (rootError) errors.push(rootError);
  if (cfg.models.length === 0) errors.push("No models configured");
  for (const m of cfg.models) {
    if (!fs.existsSync(m.model)) errors.push(`Model file not found: ${m.model}`);
  }
  if (!cfg.modelsFolder.trim()) errors.push("Models folder is not set");
  for (const folder of cfg.blockedFolders) {
    if (!fs.existsSync(folder)) errors.push(`Blocked folder does not exist: ${folder}`);
  }
  return errors;
}
