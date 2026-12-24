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
  | { command: string; args?: string[]; env?: Record<string, string>; cwd?: string; disabled?: boolean }
  | { url: string; headers?: Record<string, string>; disabled?: boolean }
  | { disabled: boolean };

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
  web: { provider: string; key: string };
  checkpoints: { enabled: boolean };
  chat: {
    mode: GateMode;
    useTools: boolean;
    /** Per-chat thinking level; "default" follows the model's effort. */
    thinking: ThinkingLevel;
    defaultThinking: ThinkingLevel;
    askWorkspaceOnNewChat: boolean;
    compaction: CompactionSettings;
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
  | { kind: "tool_start"; call: ToolCall }
  | { kind: "tool_args"; call: ToolCall; text: string }
  | { kind: "tool_call"; call: ToolCall }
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

export interface ChatMessage {
  role: "system" | "user" | "assistant" | "tool";
  content: string;
  reasoning?: string;
  toolCalls?: ToolCall[];
  toolCallId?: string;
  attachments?: Attachment[];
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
