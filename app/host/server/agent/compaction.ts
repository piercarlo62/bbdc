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
}

function maxContextFor(chat: Chat, config: McvConfig): number {
  const model = config.models.find((m) => (m.alias || path.basename(m.model)) === chat.model) ?? config.models[0];
  return Math.max(1024, model?.maxContext ?? 8192);
}

/** Render the chat to plain text for the summarizer. */
function toTranscript(messages: ChatMessage[]): string {
  return messages
    .map((message) => {
      const role = message.role.toUpperCase();
      const parts = [message.content || ""];
      if (message.toolCalls?.length) {
        parts.push(...message.toolCalls.map((call) => `[tool call: ${call.name} ${JSON.stringify(call.arguments)}]`));
      }
      return `${role}:\n${parts.filter(Boolean).join("\n")}`;
    })
    .join("\n\n");
}

export async function estimatePromptTokens(
  chat: Chat,
  client: BasaltClient | null,
  logger: Logger,
): Promise<number> {
  if (!client) return 0;
  try {
    const rendered = await client.applyTemplate(chat.messages.map(toApiMessage));
    const tokens = await client.tokenize(rendered);
    if (tokens.length > 0) return tokens.length;
  } catch (e) {
    logger.warn(`token estimate failed: ${e instanceof Error ? e.message : String(e)}`);
  }
  // Fallback: roughly 4 characters per token.
  return Math.ceil(toTranscript(chat.messages).length / 4);
}

function toApiMessage(message: ChatMessage): Record<string, unknown> {
  if (message.role === "assistant" && message.toolCalls?.length) {
    return {
      role: "assistant",
      content: message.content,
      tool_calls: message.toolCalls.map((call) => ({
        id: call.id,
        type: "function",
        function: { name: call.name, arguments: JSON.stringify(call.arguments) },
      })),
    };
  }
  if (message.role === "tool") return { role: "tool", tool_call_id: message.toolCallId, content: message.content };
  return { role: message.role, content: message.content };
}

/** Optional exact numbers the caller already knows, so compaction need not re-measure a huge prompt. */
export interface CompactionInput {
  /** Tokens of the last finished request, from the server's own report. */
  lastPromptTokens?: number | null;
}

/**
 * Compact a chat that has grown past the configured share of the model context.
 * Keeps the most recent messages and replaces the rest with a summary (or drops them).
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
  const maxContext = maxContextFor(chat, config);
  const limit = Math.floor((maxContext * settings.thresholdPct) / 100);
  if (!settings.enabled) return { compacted: false, tokens: 0, limit, removed: 0 };
  // Leave room for the answer: an unbounded reasoning turn can fill the rest of the window and come
  // back empty, which is exactly when compaction is needed most.
  const reserve = Math.min(65_536, Math.max(8192, Math.ceil(maxContext * 0.12)));
  const measured = await estimatePromptTokens(chat, client, logger);
  const tokens =
    typeof input.lastPromptTokens === "number" && input.lastPromptTokens > 0 ? input.lastPromptTokens : measured;
  if (tokens + reserve < limit) return { compacted: false, tokens, limit, removed: 0 };

  const keep = Math.max(0, Math.min(settings.keepLast, chat.messages.length));
  const old = chat.messages.slice(0, chat.messages.length - keep);
  const recent = chat.messages.slice(chat.messages.length - keep);
  if (old.length === 0) return { compacted: false, tokens, limit, removed: 0 };

  let summary: string;
  if (settings.mode === "drop" || !client) {
    summary = `(compacted ${old.length} earlier messages; their content was dropped)`;
  } else {
    const prompt = [
      "Summarize the conversation below so the assistant can continue without it.",
      "Keep every decision, file path, command, tool result and open task; be terse.",
      "",
      toTranscript(old),
    ].join("\n");
    try {
      const result = await client.chatJson({
        model: chat.model ?? config.models[0]?.alias ?? "",
        messages: [{ role: "user", content: prompt }],
      });
      const choice = (result.choices as Array<{ message?: { content?: string } }> | undefined)?.[0];
      summary = choice?.message?.content?.trim() || "(compaction summary unavailable)";
    } catch (e) {
      logger.warn(`compaction summary failed: ${e instanceof Error ? e.message : String(e)}`);
      summary = `(compacted ${old.length} earlier messages; the summary failed)`;
    }
  }

  chat.messages = [
    { role: "user", content: `Summary of the earlier conversation:\n${summary}`, ts: Date.now() },
    ...recent,
  ];
  chat.updatedAt = Date.now();
  save(chat);
  logger.info(`compacted ${old.length} messages (${tokens}/${limit} tokens)`);
  return { compacted: true, tokens, limit, removed: old.length };
}

export function ensureWorkspaceFolder(workspace: string): string {
  fs.mkdirSync(workspace, { recursive: true });
  return workspace;
}
