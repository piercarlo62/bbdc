export type GateMode = "manual" | "plan" | "bypass";
export type ThinkingLevel = "none" | "default" | "low" | "medium" | "high" | "max";

export interface BasaltModelConfig {
  model: string;
  alias: string;
  gpu: string;
  kv: string;
  maxContext: number;
  vision: string;
  pleIo?: string;
  mmapExperts?: boolean;
  effort?: string;
  pack?: string;
  selected?: boolean;
}

export interface AvailableModel {
  id: string;
  name: string;
  file: string | null;
  downloaded: boolean;
  pack: string | null;
  maxContext: number;
}

export interface DownloadEntry {
  id: string;
  pack: string;
  dir: string;
  pid: number | null;
  state: "running" | "interrupted" | "done";
  log: string;
  logTail: string;
  error: string | null;
  updated: number;
}

export interface CompactionSettings {
  enabled: boolean;
  thresholdPct: number;
  keepLast: number;
  mode: "summarize" | "drop";
}

export interface PublicServerConfig {
  host: string;
  port: number;
  maxRunning: number;
  apiKeyMasked: string;
  apiKeySet: boolean;
}

export interface McpServerConfig {
  command?: string;
  args?: string[];
  env?: Record<string, string>;
  cwd?: string;
  url?: string;
  headers?: Record<string, string>;
  disabled?: boolean;
}

export interface CustomToolConfig {
  name: string;
  kind: "instruction" | "command";
  description: string;
  command?: string;
  enabled?: boolean;
}

export interface Config {
  version: number;
  basaltRoot: string;
  modelsFolder: string;
  models: BasaltModelConfig[];
  server: PublicServerConfig;
  mcpServers: Record<string, McpServerConfig>;
  customTools: CustomToolConfig[];
  toolGroupsOff: string[];
  blockedFolders: string[];
  workspaceRoot: string;
  web: { provider: string; key: string };
  checkpoints: { enabled: boolean };
  chat: {
    mode: GateMode;
    useTools: boolean;
    thinking: ThinkingLevel;
    defaultThinking: ThinkingLevel;
    askWorkspaceOnNewChat: boolean;
    compaction: CompactionSettings;
    attachmentsDir: string;
  };
}

export interface ModelCatalogEntry {
  id: string;
  name: string;
  type: string;
  maxContext: number;
  input: string[];
  maxGpus: number;
  expertsInRam: boolean;
  pack: string | null;
  guide: string | null;
  downloaded: boolean;
  file: string | null;
}

/** A file staged in the composer, not yet sent. */
export interface FileEntry {
  path: string;
  name: string;
  size: number;
  mtime: number;
  isDir: boolean;
}

export interface PendingAttachment {
  name: string;
  mediaType: string;
  dataBase64: string;
  path?: string;
}

/** An attachment stored on a message (resolved by the host). */
export interface StoredAttachment {
  kind: "image" | "text" | "file";
  path: string;
  mediaType: string;
  text?: string;
  dataUrl?: string;
  filename?: string;
}

export interface Checkpoint {
  hash: string;
  subject: string;
  ts: number;
}

export interface CheckpointStatus {
  repo: boolean;
  tracked: number;
  modified: number;
  untracked: number;
}

export interface ToolCall {
  id: string;
  name: string;
  arguments: Record<string, unknown> | string;
}

export interface Deliverable {
  path: string;
  abs: string;
  name: string;
  kind: "html" | "markdown" | "pdf" | "csv" | "image" | "code" | "text" | "other";
  status: "created" | "changed";
  size: number;
  lines: number | null;
  added: number;
  removed: number;
}

export interface PreviewArtifact {
  id: string;
  kind: "website" | "markdown" | "pdf" | "image" | "code" | "table" | "text";
  title: string;
  url?: string;
  content?: string;
}

export interface ChatMessage {
  role: "system" | "user" | "assistant" | "tool";
  content: string;
  reasoning?: string;
  toolCalls?: ToolCall[];
  toolCallId?: string;
  attachments?: StoredAttachment[];
  deliverables?: Deliverable[];
  ts?: number;
}

export interface Chat {
  id: string;
  title: string;
  workspace: string;
  sessionId: string;
  mode: GateMode;
  useTools: boolean;
  thinking: ThinkingLevel;
  model: string | null;
  messages: ChatMessage[];
  createdAt: number;
  updatedAt: number;
}

export interface BasaltState {
  running: boolean;
  loaded: boolean;
  model: string | null;
  port: number | null;
  pid: number | null;
  health: Record<string, unknown> | null;
  lastError: string | null;
}

export interface LogLine {
  ts: number;
  level: "info" | "warn" | "error";
  text: string;
}

export interface ApprovalRequest {
  id: string;
  chatId: string;
  tool: string;
  callId: string;
  args: Record<string, unknown>;
  reason: string;
  readOnly: boolean;
}

export interface ToolCard {
  id: string;
  name: string;
  args: string;
  status: "running" | "done" | "error";
  result?: string;
}

export interface AgentEvent {
  kind: string;
  text?: string;
  call?: ToolCall;
  result?: { ok: boolean; content: string };
  finish?: string;
  rounds?: number;
  message?: string;
}

export interface MonitorSnapshot {
  health: Record<string, unknown> | null;
  status: Record<string, unknown> | null;
  metrics: string | null;
  models: unknown[];
  logs: LogLine[];
}

export interface McpStatus {
  name: string;
  transport: "stdio" | "http";
  disabled: boolean;
  ready: boolean;
  tools: number;
  error: string | null;
}
