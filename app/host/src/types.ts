export type GateMode = "chat" | "manual" | "plan" | "bypass";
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
  /** The catalog's inputs; without image/video the model gets no --vision flag. */
  input?: string[];
  pack: string | null;
  maxContext: number;
  /** KV cache choices the catalog recommends for this model. */
  kvOptions: string[];
  /** Context sizes offered in the edit dialog, ending at the model's maximum. */
  contextOptions: number[];
}

export interface UpdateComponent {
  current: string;
  latest: string | null;
  status: "current" | "available" | "unavailable" | "error";
  message: string;
  releaseUrl?: string;
}

export interface UpdateCheck {
  checkedAt: string;
  mcv: UpdateComponent;
  basalt: UpdateComponent;
}

export interface GithubVersion {
  version: string;
  url: string;
  publishedAt: string;
}

export interface UpdateVersions {
  mcv: GithubVersion[];
  basalt: GithubVersion[];
}

export interface UpdateSettings {
  autoCheck: boolean;
  repo: string;
}

export interface StorageInfo {
  freeBytes: number;
  totalBytes: number;
  usedBytes: number;
  models: Array<{ name: string; sizeBytes: number }>;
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
  /** Bytes written so far, including partial files. */
  bytes: number;
  /** Size the pack advertises, when known — used for percent and ETA. */
  totalBytes?: number | null;
  baselineBytes?: number;
  rateBytesPerSec: number | null;
  /** How many times this download has been started. */
  attempts: number;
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
  /** One line that says what this server is for; the model reads it. */
  description?: string;
  disabled?: boolean;
}

export interface CustomToolConfig {
  name: string;
  kind: "instruction" | "command";
  description: string;
  command?: string;
  enabled?: boolean;
}

export interface AppearanceSettings {
  theme: "dark" | "light";
  font: string;
  readingSize: number;
  uiScale: number;
  replyWidth: "comfortable" | "wide" | "full";
  density: "comfortable" | "compact";
  motion: "full" | "reduced";
  transparency: "opaque" | "translucent";
  focusReading: boolean;
  whileBusy: "wait" | "queue";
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
  web: { provider: string; key: string; withoutAsking: boolean };
  browser: { enabled: boolean };
  checkpoints: { enabled: boolean };
  appearance: AppearanceSettings;
  update: UpdateSettings;
  debugTrace: { enabled: boolean; dir: string };
  chat: {
    mode: GateMode;
    useTools: boolean;
    thinking: ThinkingLevel;
    defaultThinking: ThinkingLevel;
    askWorkspaceOnNewChat: boolean;
    compaction: CompactionSettings;
    /** Ceiling for one answer's reasoning when the chat sets no budget (0 = unlimited). */
    maxReasoningTokens: number;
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
  /** Size and modified time make a dropped file identifiable, so the same drop cannot duplicate it. */
  size?: number;
  lastModified?: number;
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
  msgs: number | null;
}

export interface Skill {
  id: string;
  name: string;
  description: string;
  body: string;
  triggers: string[];
  enabled: boolean;
  onlyIn: string | null;
  /** Rule expression (terms joined by AND / OR, parentheses allowed); empty falls back to triggers. */
  triggerRule?: string;
  /** Infer from the current message only, without the chat history. */
  stateless?: boolean;
  source: "created" | "added";
  createdAt: number;
  updatedAt: number;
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

export interface ChatResponseSettings {
  temperature?: number;
  topP?: number;
  topK?: number;
  repetitionPenalty?: number;
  seed?: number;
  maxTokens?: number;
}

/** The timing figures of a turn's final answer: TTFT reported by the server, and the wall-clock time from the sent user message to that answer. */
export interface MessageMetrics {
  /** Server-side time to first token in milliseconds; null when the engine reported no timings. */
  ttftMs: number | null;
  /** Milliseconds from the user message being sent to the final answer arriving. */
  elapsedMs: number;
}

export interface ChatMessage {
  role: "system" | "user" | "assistant" | "tool";
  content: string;
  reasoning?: string;
  toolCalls?: ToolCall[];
  toolCallId?: string;
  attachments?: StoredAttachment[];
  deliverables?: Deliverable[];
  metrics?: MessageMetrics;
  /** Names of the saved skills whose instructions were injected for this answer. */
  skills?: string[];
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
  thinkingBudget?: number;
  response?: ChatResponseSettings;
  model: string | null;
  messages: ChatMessage[];
  /** Skill ids available to this chat; empty or missing means every globally enabled skill. */
  skills?: string[];
  /** Tool names available to this chat; empty or missing means every registered tool. */
  tools?: string[];
  /** Per-skill overrides for this chat: a custom trigger rule and/or the stateless switch. */
  skillSettings?: Record<string, { rule?: string; stateless?: boolean }>;
  createdAt: number;
  updatedAt: number;
}

export interface FfmpegStatus {
  exe: string | null;
  dllDir: string | null;
  basaltDir: string;
  ready: boolean;
  versions: number[];
  detail: string;
}

export interface BasaltStats {
  promptTokens: number;
  generated: number;
  tps: number | null;
  /** The server's own time to first token for that request, in milliseconds. */
  ttftMs: number | null;
  /** Prompt-reading speed of that request in tokens per second. */
  prefillTps: number | null;
  at: number;
}

export interface BasaltState {
  running: boolean;
  loaded: boolean;
  /** True while the weights are being read into memory. */
  loading: boolean;
  model: string | null;
  port: number | null;
  pid: number | null;
  health: Record<string, unknown> | null;
  lastError: string | null;
  stats: BasaltStats | null;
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
  /** Output streamed while the tool was running, so long commands show progress. */
  output?: string;
  startedAt?: number;
  /** Budget asked for by the command (shell), so the timer can show how much is left. */
  timeoutMs?: number;
}

export interface AgentEvent {
  kind: string;
  text?: string;
  /** The name of a saved skill whose instructions were injected for this turn. */
  skill?: string;
  call?: ToolCall;
  result?: { ok: boolean; content: string };
  finish?: string;
  rounds?: number;
  message?: string;
}

export interface MonitorMetrics {
  gpuUtil: number | null;
  gpuTemp: number | null;
  gpuPower: number | null;
  gpuClock: number | null;
  energyWh: number | null;
  vramUsedBytes: number | null;
  vramTotalBytes: number | null;
  ramUsedBytes: number | null;
  ramTotalBytes: number | null;
  cpuLoad: number | null;
  diskReadMbps: number | null;
  pcieRxMbps: number | null;
  pcieTxMbps: number | null;
  decodeTps: number | null;
  prefillTps: number | null;
  kvUsedTokens: number | null;
  maxContextTokens: number | null;
  modelState: number | null;
  requestsRunning: number | null;
  requestsWaiting: number | null;
  gpuName: string | null;
  cacheParked: number | null;
  cacheBytes: number | null;
  prefixHitTokens: number | null;
  prefixQueryTokens: number | null;
  /** The engine's finished requests, newest first. */
  recentRequests: RecentRequest[];
}

/** One finished request from the server's history. */
export interface RecentRequest {
  id: string | null;
  time: number | null;
  finish: string | null;
  promptTokens: number | null;
  outputTokens: number | null;
  tokPerS: number | null;
  durationS: number | null;
}

export interface MonitorSnapshot {
  health: Record<string, unknown> | null;
  status: Record<string, unknown> | null;
  metrics: string | null;
  prometheus?: MonitorMetrics | null;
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
