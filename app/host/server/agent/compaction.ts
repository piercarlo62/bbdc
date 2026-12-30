import fs from "node:fs";
import path from "node:path";
import type { BasaltClient } from "../basalt/client.js";
import type { Chat, ChatMessage, McvConfig } from "../types.js";
import type { Logger } from "../logger.js";

export interface CompactionResult {
  compacted: boolean;
  tokens: number;
  limit: number;
  removed: number;
  /** Why nothing happened, or which route was taken. */
  reason?: string;
  method?: "summarize" | "drop" | "clip";
  /** Transcript length after the rewrite, when it happened. */
  after?: number;
}

export interface CompactionInput {
  /** Tokens of this chat's own last finished request, recorded when it answered. Preferred. */
  lastPromptTokens?: number | null;
  /** Process-global fallback: it may belong to another chat, so it is only a fallback. */
  globalPromptTokens?: number | null;
  /** Tokens taken by the system prompt and the tool schemas. */
  overheadTokens?: number | null;
  /** The engine's real KV capacity, when the monitor knows it. */
  engineMaxContext?: number | null;
  /** Compact even below the threshold (overflow recovery). */
  force?: boolean;
}

const SUMMARY_MARKER = "Summary of the earlier conversation:";
const CLIP_CHARS = 20_000;
const SUMMARY_CHUNK_CHARS = 120_000;
const MAX_SUMMARY_CHUNKS = 8;
/** Rough characters per token for the fallback estimate (prose ~4, code/JSON ~1.7). */
const CHARS_PER_TOKEN = 3.5;

function clamp(value: number, low: number, high: number): number {
  return Math.min(high, Math.max(low, value));
}

function maxContextFor(chat: Chat, config: McvConfig, input?: CompactionInput): number {
  const model = config.models.find((m) => (m.alias || path.basename(m.model)) === chat.model) ?? config.models[0];
  const configured = Math.max(1024, model?.maxContext ?? 8192);
  const engine = input?.engineMaxContext;
  if (typeof engine === "number" && engine >= 1024) return engine;
  return configured;
}

/** Keep the head and the tail of a long block; the tail usually holds the result or the error. */
export function clipText(text: string, limit = CLIP_CHARS): string {
  if (text.length <= limit) return text;
  const head = Math.ceil(limit * 0.6);
  const tail = Math.floor(limit * 0.4);
  const omitted = text.length - head - tail;
  return `${text.slice(0, head)}\n… [clipped ${omitted} characters] …\n${text.slice(-tail)}`;
}

function attachmentPlaceholder(name: string | undefined, mediaType: string): string {
  return `[Attached ${mediaType || "file"}${name ? `: ${name}` : ""}]`;
}

/** Render the chat to plain text for the summarizer (optionally clipped for the request copy). */
function toTranscript(messages: ChatMessage[], forRequest = false): string {
  return messages
    .map((message) => {
      const role = message.role.toUpperCase();
      const parts = [forRequest ? clipText(message.content || "") : message.content || ""];
      if (message.toolCalls?.length) {
        parts.push(
          ...message.toolCalls.map((call) =>
            forRequest
              ? clipText(`[tool call: ${call.name} ${JSON.stringify(call.arguments)}]`)
              : `[tool call: ${call.name} ${JSON.stringify(call.arguments)}]`,
          ),
        );
      }
      if (message.attachments?.length) {
        parts.push(
          ...message.attachments.map((file) =>
            attachmentPlaceholder(file.filename ?? path.basename(file.path), file.mediaType),
          ),
        );
      }
      return `${role}:\n${parts.filter(Boolean).join("\n")}`;
    })
    .join("\n\n");
}

function transcriptLength(messages: ChatMessage[]): number {
  return toTranscript(messages).length;
}

export async function estimatePromptTokens(
  chat: Chat,
  client: BasaltClient | null,
  logger: Logger,
  overheadTokens = 0,
): Promise<number> {
  if (chat.messages.length === 0) return overheadTokens;
  let tokens = 0;
  if (client) {
    try {
      const rendered = await client.applyTemplate(chat.messages.map(toApiMessage));
      tokens = (await client.tokenize(rendered)).length;
    } catch (e) {
      logger.warn(`token estimate failed: ${e instanceof Error ? e.message : String(e)}`);
    }
  }
  if (tokens === 0) tokens = Math.ceil(toTranscript(chat.messages).length / CHARS_PER_TOKEN);
  return tokens + overheadTokens;
}

function toApiMessage(message: ChatMessage): Record<string, unknown> {
  const content = message.attachments?.length
    ? [message.content || "", ...message.attachments.map((file) => attachmentPlaceholder(file.filename ?? path.basename(file.path), file.mediaType))]
        .filter(Boolean)
        .join("\n")
    : message.content;
  if (message.role === "assistant" && message.toolCalls?.length) {
    return {
      role: "assistant",
      content,
      tool_calls: message.toolCalls.map((call) => ({
        id: call.id,
        type: "function",
        function: { name: call.name, arguments: JSON.stringify(call.arguments) },
      })),
    };
  }
  if (message.role === "tool") return { role: "tool", tool_call_id: message.toolCallId, content };
  return { role: message.role, content };
}

/** The newest messages whose estimated size fits the tail budget, without splitting a tool call from its result. */
function chooseCut(messages: ChatMessage[], keepLast: number, keepTokens: number): number {
  let index = messages.length;
  let used = 0;
  let count = 0;
  while (index > 0) {
    const message = messages[index - 1];
    const size = Math.ceil(toTranscript([message]).length / CHARS_PER_TOKEN);
    if (count >= keepLast || used + size > keepTokens) break;
    used += size;
    count += 1;
    index -= 1;
  }
  // Never cut between a tool call and its result: if the kept tail would start with a tool result,
  // summarize that result (and its call) instead of leaving an orphan behind.
  while (index < messages.length && messages[index].role === "tool") index += 1;
  // Keep at least one message on each side, so there is always something to summarize.
  return Math.min(Math.max(index, messages.length > 1 ? 1 : 0), messages.length - 1);
}

function splitForSummary(old: ChatMessage[], budgetChars = SUMMARY_CHUNK_CHARS): ChatMessage[][] {
  const chunks: ChatMessage[][] = [];
  let current: ChatMessage[] = [];
  let size = 0;
  for (const message of old) {
    const messageSize = toTranscript([message], true).length;
    if (current.length > 0 && size + messageSize > budgetChars) {
      chunks.push(current);
      current = [];
      size = 0;
    }
    current.push(message);
    size += messageSize;
  }
  if (current.length) chunks.push(current);
  return chunks;
}

function previousSummaryOf(messages: ChatMessage[]): string {
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    const content = messages[index].content ?? "";
    if (messages[index].role === "system" && content.startsWith(SUMMARY_MARKER)) {
      return content.slice(SUMMARY_MARKER.length).trim();
    }
  }
  return "";
}

async function summarize(
  old: ChatMessage[],
  chat: Chat,
  config: McvConfig,
  client: BasaltClient,
  logger: Logger,
  terse: boolean,
): Promise<string> {
  const previous = previousSummaryOf(old);
  const chunks = splitForSummary(old).slice(0, MAX_SUMMARY_CHUNKS);
  let summary = "";
  for (const chunk of chunks) {
    const instruction = terse
      ? "Compress the conversation below to the essentials: unresolved tasks, decisions, file paths and commands. One short paragraph."
      : "Summarize the conversation below so the assistant can continue without it. Keep every decision, file path, command, tool result and open task; be terse.";
    const merge = previous
      ? `An earlier summary exists:\n${previous}\n\nMerge it with the conversation below: newer facts win, move finished work out, and carry every unresolved task forward.\n\n`
      : "";
    const result = await client.chatJson({
      model: chat.model ?? config.models[0]?.alias ?? "",
      messages: [{ role: "user", content: `${merge}${instruction}\n\n${toTranscript(chunk, true)}` }],
    });
    const choice = (result.choices as Array<{ message?: { content?: string } }> | undefined)?.[0];
    const text = choice?.message?.content?.trim() ?? "";
    if (!text) throw new Error("the model returned an empty summary");
    summary = text;
  }
  if (!summary) throw new Error("nothing to summarize");
  logger.info(`compaction summary ready (${old.length} messages, ${chunks.length} chunk(s))`);
  return summary;
}

function candidateFor(summary: string, recent: ChatMessage[]): ChatMessage[] {
  return [
    { role: "system", content: `${SUMMARY_MARKER}\n${summary}`, ts: Date.now() },
    ...recent,
  ];
}

function smaller(candidate: ChatMessage[], before: number): boolean {
  return transcriptLength(candidate) < before;
}

/** Clip a single oversized message when there is nothing to summarize. */
function clipSingle(message: ChatMessage, maxContext: number): ChatMessage {
  const budget = Math.max(2_000, Math.floor(maxContext * CHARS_PER_TOKEN));
  const content = message.content ?? "";
  return {
    ...message,
    content: clipText(content || "(no text)", budget) + `\n[message clipped to fit the model context]`,
  };
}

/**
 * Compact a chat that has grown past the configured share of the model context.
 *
 * History is only ever replaced once the replacement is known to be smaller, and a failed summary
 * leaves the chat untouched: losing the context is worse than a chat that stays over the limit.
 */
export async function maybeCompact(
  chat: Chat,
  config: McvConfig,
  client: BasaltClient | null,
  logger: Logger,
  save: (chat: Chat) => void,
  input: CompactionInput = {},
): Promise<CompactionResult> {
  const settings = config.chat.compaction;
  if (!settings.enabled && !input.force) {
    return { compacted: false, tokens: 0, limit: 0, removed: 0, reason: "compaction is disabled" };
  }
  const maxContext = maxContextFor(chat, config, input);
  if (input.engineMaxContext && Math.abs(input.engineMaxContext - maxContextFor(chat, config)) / maxContextFor(chat, config) > 0.25) {
    logger.info(
      `the configured context (${maxContextFor(chat, config)}) disagrees with the engine's ${input.engineMaxContext}; using the engine's`,
    );
  }
  const limit = Math.floor((maxContext * settings.thresholdPct) / 100);
  // Leave room for the answer: an unbounded reasoning turn can fill the rest of the window and come
  // back empty, which is exactly when compaction is needed most.
  const reserve = clamp(Math.ceil(maxContext * 0.12), 2_048, 65_536);
  if (reserve >= limit) {
    return { compacted: false, tokens: 0, limit, removed: 0, reason: "window too small to compact" };
  }
  const overhead = input.overheadTokens ?? 0;
  // This chat's own numbers first: its last request, then a fresh measurement of its prompt. The
  // process-global figure can belong to another chat, so it is only a last resort.
  let tokens = input.lastPromptTokens ?? 0;
  if (tokens === 0) {
    tokens = await estimatePromptTokens(chat, client, logger, overhead);
    if (tokens <= overhead) tokens = 0;
  }
  if (tokens === 0) tokens = input.globalPromptTokens ?? 0;
  if (!input.force && tokens + reserve < limit) {
    return { compacted: false, tokens, limit, removed: 0, reason: "under threshold" };
  }

  const before = transcriptLength(chat.messages);

  if (chat.messages.length <= 1) {
    // Nothing to summarize: shrink the one message instead of doing nothing forever.
    if (chat.messages.length === 1) {
      chat.messages = [clipSingle(chat.messages[0], maxContext)];
      chat.updatedAt = Date.now();
      save(chat);
      const after = transcriptLength(chat.messages);
      logger.info(`clipped the single oversized message (${tokens}/${limit} tokens)`);
      return { compacted: true, tokens, limit, removed: 0, method: "clip", after };
    }
    return { compacted: false, tokens, limit, removed: 0, reason: "no messages" };
  }

  const keepTokens = clamp(Math.ceil(maxContext * 0.15), 4_096, 65_536);
  const cut = chooseCut(chat.messages, settings.keepLast, keepTokens);
  const old = chat.messages.slice(0, cut);
  const recent = chat.messages.slice(cut);
  if (old.length === 0) {
    return { compacted: false, tokens, limit, removed: 0, reason: "nothing to compact" };
  }

  let summary: string;
  let method: CompactionResult["method"] = "summarize";
  if (settings.mode === "drop" || !client) {
    summary = `(compacted ${old.length} earlier messages; their content was dropped)`;
    method = "drop";
  } else {
    try {
      summary = await summarize(old, chat, config, client, logger, false);
    } catch (e) {
      // Never throw away history because the summary call failed.
      logger.warn(`compaction summary failed: ${e instanceof Error ? e.message : String(e)}`);
      return { compacted: false, tokens, limit, removed: 0, reason: "summary failed" };
    }
  }

  let candidate = candidateFor(summary, recent);
  if (!smaller(candidate, before) && settings.mode !== "drop") {
    // One retry with a terser instruction, then the guaranteed-to-shrink drop.
    try {
      const terser = await summarize(old, chat, config, client!, logger, true);
      candidate = candidateFor(terser, recent);
    } catch {
      // fall through to drop
    }
    if (!smaller(candidate, before)) {
      summary = `(compacted ${old.length} earlier messages; their content was dropped)`;
      method = "drop";
      candidate = candidateFor(summary, recent);
    }
  }
  if (!smaller(candidate, before)) {
    return { compacted: false, tokens, limit, removed: 0, reason: "no reduction possible" };
  }

  chat.messages = candidate;
  chat.updatedAt = Date.now();
  save(chat);
  const after = transcriptLength(chat.messages);
  logger.info(`compacted ${old.length} messages (${tokens}/${limit} tokens, transcript ${before}→${after})`);
  return { compacted: true, tokens, limit, removed: old.length, method, after };
}

export function ensureWorkspaceFolder(workspace: string): string {
  fs.mkdirSync(workspace, { recursive: true });
  return workspace;
}
