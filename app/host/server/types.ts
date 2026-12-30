export type GateMode = "chat" | "manual" | "plan" | "bypass";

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

export interface UpdateSettings {
  autoCheck: boolean;
  /** owner/name of the MCV GitHub repository; empty disables the app update check. */
  repo: string;
  lastCheck?: UpdateCheck | null;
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
  /** Default thinking level for this model (Basalt reasoning effort). */
  effort?: string;
  /** Hugging Face pack repository, for the download action. */
  pack?: string;
  /** Selected models are loaded when Basalt starts (multiple allowed). */
  selected?: boolean;
}

export interface CompactionSettings {
  enabled: boolean;
  /** Compact when the estimated prompt passes this share of the model context (1-100). */
  thresholdPct: number;
  /** Recent messages left untouched. */
  keepLast: number;
  /** summarize: ask the model for a summary; drop: discard the old messages. */
  mode: "summarize" | "drop";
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

export interface MonitorSnapshot {
  health: Record<string, unknown> | null;
  status: Record<string, unknown> | null;
  metrics: string | null;
  prometheus?: import("./monitor.js").MonitorMetrics | null;
  models: unknown[];
  logs: LogLine[];
}

export interface McvServerConfig {
  host: string;
  port: number;
  apiKey: string;
  maxRunning: number;
}

export type McpServerConfig =
  | { command: string; args?: string[]; env?: Record<string, string>; cwd?: string; description?: string; disabled?: boolean }
  | { url: string; headers?: Record<string, string>; description?: string; disabled?: boolean }
  | { description?: string; disabled: boolean };

export interface CustomToolConfig {
  name: string;
  kind: "instruction" | "command";
  description: string;
  command?: string;
  enabled?: boolean;
}

export interface McvConfig {
  version: number;
  basaltRoot: string;
  /** Folder scanned for downloaded .basalt packs. */
  modelsFolder: string;
  models: BasaltModelConfig[];
  server: McvServerConfig;
  mcpServers: Record<string, McpServerConfig>;
  customTools: CustomToolConfig[];
  toolGroupsOff: string[];
  blockedFolders: string[];
  workspaceRoot: string;
  web: { provider: string; key: string; withoutAsking: boolean };
  /** Browser automation. MCV drives the Playwright MCP server when one is configured. */
  browser: { enabled: boolean };
  checkpoints: { enabled: boolean };
  appearance: AppearanceSettings;
  update: UpdateSettings;
  /** Detailed step-by-step trace written to a file when enabled. */
  debugTrace: { enabled: boolean; dir: string };
  chat: {
    mode: GateMode;
    useTools: boolean;
    /** Per-chat thinking level; "default" follows the model's effort. */
    thinking: ThinkingLevel;
    defaultThinking: ThinkingLevel;
    askWorkspaceOnNewChat: boolean;
    compaction: CompactionSettings;
    /**
     * Ceiling for one answer's reasoning when the chat does not set a budget itself. 0 means no
     * ceiling; a runaway answer can otherwise spend the whole context and come back empty.
     */
    maxReasoningTokens: number;
    /** Where attachments are copied so the model can always reach them. */
    attachmentsDir: string;
  };
}

export type ToolName =
  | "shell"
  | "read_file"
  | "write_file"
  | "edit_file"
  | "list_files"
  | "glob"
  | "grep"
  | "web_search"
  | "fetch_page"
  | "todo_write";

export interface ToolSchema {
  name: string;
  description: string;
  parameters: {
    type: "object";
    properties: Record<string, unknown>;
    required?: string[];
  };
  readOnlyHint?: boolean;
  group?: string;
}

export interface ToolCall {
  id: string;
  name: string;
  arguments: Record<string, unknown> | string;
}

export type AgentEvent =
  | { kind: "reasoning"; text: string }
  | { kind: "delta"; text: string }
  | { kind: "skill"; skill: string }
  | { kind: "compaction"; message: string }
  | { kind: "tool_start"; call: ToolCall }
  | { kind: "tool_args"; call: ToolCall; text: string }
  | { kind: "tool_call"; call: ToolCall }
  | { kind: "tool_output"; call: ToolCall; text: string }
  | { kind: "tool_result"; call: ToolCall; result: ToolResult }
  | { kind: "done"; finish: string; rounds: number }
  | { kind: "error"; message: string };

export interface ToolResult {
  ok: boolean;
  content: string;
  attachments?: Attachment[];
}

export interface Attachment {
  kind: "image" | "text" | "file";
  path: string;
  mediaType: string;
  /** For text attachments, the file contents read by the host. */
  text?: string;
  /** For document attachments, a data: URL with the file's bytes. */
  dataUrl?: string;
  filename?: string;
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

export type ApprovalDecision = "allow" | "deny" | "allow_always";

export type DeliverableKind = "html" | "markdown" | "pdf" | "csv" | "image" | "code" | "text" | "other";

export interface Deliverable {
  path: string;
  abs: string;
  name: string;
  kind: DeliverableKind;
  status: "created" | "changed";
  size: number;
  lines: number | null;
  added: number;
  removed: number;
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
  ttftMs: number | null;
  elapsedMs: number;
}

export interface ChatMessage {
  role: "system" | "user" | "assistant" | "tool";
  content: string;
  reasoning?: string;
  toolCalls?: ToolCall[];
  toolCallId?: string;
  attachments?: Attachment[];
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

/** The last request's own numbers, as printed by the server (`s1 done pp=… tg=… 17.9t/s`). */
export interface BasaltStats {
  promptTokens: number;
  generated: number;
  tps: number | null;
  /** The server's own time to first token for that request, in milliseconds. */
  ttftMs: number | null;
  /** Prompt-reading speed of that request in tokens per second (the server's "s1 read" rate). */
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
