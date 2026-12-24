import fs from "node:fs";
import path from "node:path";
import type {
  AgentEvent,
  ApprovalDecision,
  ApprovalRequest,
  Attachment,
  Chat,
  ChatMessage,
  Deliverable,
  McvConfig,
  ToolCall,
  ToolResult,
} from "../types.js";
import type { Logger } from "../logger.js";
import type { BasaltClient } from "../basalt/client.js";
import type { ToolContext, ToolRegistry } from "./tools/registry.js";
import type { SessionManager } from "./sessions.js";
import { blockedMention, classifyName, decide, deniedResult } from "./gate.js";
import { cap } from "./tools/process.js";
import { mergeDeliverables, WorkspaceTracker } from "./deliverables.js";
import { newId } from "../store.js";
import { SseAssembler, parseSseBuffer } from "./sse.js";
import { maybeCompact } from "./compaction.js";

export const MAX_ROUNDS = 8;

export interface LoopDeps {
  config: McvConfig;
  logger: Logger;
  registry: ToolRegistry;
  sessions: SessionManager;
  getClient: () => BasaltClient | null;
  getModel: () => string;
  emit: (chatId: string, event: AgentEvent) => void;
  askApproval: (req: ApprovalRequest, signal: AbortSignal) => Promise<ApprovalDecision>;
  save: (chat: Chat) => void;
  /** Refresh dynamic tools (MCP) before a turn. */
  prepareTurn?: () => Promise<void>;
  /** Git checkpoint before a turn when enabled. */
  maybeCheckpoint?: (chat: Chat) => Promise<void>;
}

interface Streamed {
  content: string;
  reasoning: string;
  calls: ToolCall[];
  finish: string | null;
  deadMarkup: boolean;
}

function parseArgs(raw: string): { ok: true; args: Record<string, unknown> } | { ok: false } {
  try {
    const value = JSON.parse(raw);
    if (value && typeof value === "object" && !Array.isArray(value)) {
      return { ok: true, args: value as Record<string, unknown> };
    }
    return { ok: false };
  } catch {
    return { ok: false };
  }
}

function toFileUrl(file: string): string {
  const normalized = file.replace(/\\/g, "/");
  if (normalized.startsWith("/")) return "file://" + normalized;
  return "file:///" + normalized;
}

export function systemPrompt(chat: Chat, config: McvConfig): string {
  const blocked = (config.blockedFolders ?? []).join(", ") || "none";
  return [
    "You are MCV, a local agentic assistant talking to the Basalt inference server.",
    `Workspace: ${chat.workspace}`,
    `Approval mode: ${chat.mode}. Read-only tools run without asking; anything that changes state asks first.`,
    `Blocked folders (never read or write): ${blocked}`,
    `Attachments are copied to ${config.chat.attachmentsDir.trim() || `${chat.workspace}/attachments`} and can be read there with the file tools.`,
    `Today: ${new Date().toISOString().slice(0, 10)}.`,
    "Use the tools to inspect and change the workspace. Keep answers concise and factual.",
  ].join("\n");
}

export class AgentLoop {
  constructor(private deps: LoopDeps) {}

  async runTurn(chat: Chat, text: string, attachments: Attachment[] = []): Promise<void> {
    const session = this.deps.sessions.get(chat.id);
    if (session.busy) {
      this.deps.emit(chat.id, { kind: "error", message: "this chat is already running" });
      return;
    }
    const client = this.deps.getClient();
    if (!client) {
      this.deps.emit(chat.id, { kind: "error", message: "Basalt is not running" });
      return;
    }
    session.busy = true;
    session.abort = new AbortController();
    const signal = session.abort.signal;
    try {
      await this.deps.prepareTurn?.();
    } catch (e) {
      this.deps.logger.warn(`tool refresh failed: ${e instanceof Error ? e.message : String(e)}`);
    }
    chat.messages.push({ role: "user", content: text, attachments: attachments.length ? attachments : undefined, ts: Date.now() });
    chat.updatedAt = Date.now();
    this.deps.save(chat);
    try {
      await this.deps.maybeCheckpoint?.(chat);
    } catch (e) {
      this.deps.logger.warn(`checkpoint failed: ${e instanceof Error ? e.message : String(e)}`);
    }
    try {
      await maybeCompact(chat, this.deps.config, client, this.deps.logger, this.deps.save);
    } catch (e) {
      this.deps.logger.warn(`compaction failed: ${e instanceof Error ? e.message : String(e)}`);
    }
    const attachmentsDir = this.deps.config.chat.attachmentsDir.trim() || path.join(chat.workspace, "attachments");
    const tracker = new WorkspaceTracker(chat.workspace, [attachmentsDir]);
    tracker.snapshot();
    try {
      await this.runLoop(chat, client, signal, tracker);
    } catch (e) {
      if (!signal.aborted) {
        const message = e instanceof Error ? e.message : String(e);
        this.deps.logger.error(`turn failed: ${message}`);
        this.deps.emit(chat.id, { kind: "error", message });
      }
    } finally {
      session.busy = false;
      session.abort = null;
      chat.updatedAt = Date.now();
      const swept = tracker.sweep();
      if (swept.length) {
        const target =
          [...chat.messages].reverse().find((m) => m.role === "assistant" && m.toolCalls?.length) ?? chat.messages.at(-1);
        if (target && target.role === "assistant") target.deliverables = mergeDeliverables(target.deliverables, swept);
      }
      this.deps.save(chat);
    }
  }

  stop(chatId: string): void {
    const session = this.deps.sessions.get(chatId);
    session?.abort?.abort();
  }

  private buildMessages(chat: Chat): unknown[] {
    const messages: unknown[] = [{ role: "system", content: systemPrompt(chat, this.deps.config) }];
    for (const message of chat.messages) messages.push(this.toApiMessage(message));
    return messages;
  }

  private toApiMessage(message: ChatMessage): Record<string, unknown> {
    if (message.role === "assistant" && message.toolCalls?.length) {
      return {
        role: "assistant",
        content: message.content,
        tool_calls: message.toolCalls.map((call) => ({
          id: call.id,
          type: "function",
          function: {
            name: call.name,
            arguments: typeof call.arguments === "string" ? call.arguments : JSON.stringify(call.arguments),
          },
        })),
      };
    }
    if (message.role === "tool") {
      if (message.attachments?.length) {
        const content: Array<Record<string, unknown>> = [{ type: "text", text: message.content }];
        for (const attachment of message.attachments) {
          content.push({ type: "image_url", image_url: { url: toFileUrl(attachment.path) } });
        }
        return { role: "tool", tool_call_id: message.toolCallId, content };
      }
      return { role: "tool", tool_call_id: message.toolCallId, content: message.content };
    }
    if (message.role === "user" && message.attachments?.length) {
      this.deps.logger.info(
        `[attach] ${message.attachments.length} attachment(s): ${message.attachments
          .map((attachment) => `${attachment.kind}:${attachment.path}`)
          .join(", ")}`,
      );
      const content: Array<Record<string, unknown>> = [{ type: "text", text: message.content }];
      for (const attachment of message.attachments) {
        if (attachment.kind === "image") {
          content.push({ type: "image_url", image_url: { url: toFileUrl(attachment.path) } });
        } else if (attachment.kind === "file" && attachment.dataUrl) {
          content.push({
            type: "file",
            file: { file_data: attachment.dataUrl, filename: attachment.filename || path.basename(attachment.path) },
          });
        } else if (attachment.text !== undefined) {
          content.push({ type: "text", text: `\n[file: ${attachment.path}]\n${attachment.text}` });
        }
      }
      return { role: "user", content };
    }
    return { role: message.role, content: message.content };
  }

  private async runLoop(chat: Chat, client: BasaltClient, signal: AbortSignal, tracker: WorkspaceTracker): Promise<void> {
    let round = 0;
    let correctedMarkup = false;
    while (true) {
      if (signal.aborted) return;
      const useTools = chat.useTools && round < MAX_ROUNDS;
      const modelName = chat.model ?? this.deps.getModel();
      const modelConfig =
        this.deps.config.models.find((m) => (m.alias || path.basename(m.model)) === modelName) ??
        this.deps.config.models[0];
      const thinking = chat.thinking ?? "default";
      const enableThinking = thinking !== "none";
      let reasoningEffort: string | undefined;
      if (thinking !== "none" && thinking !== "default") reasoningEffort = thinking;
      else if (thinking === "default" && modelConfig?.effort && modelConfig.effort !== "none") {
        reasoningEffort = modelConfig.effort;
      }
      const res = await client.chatCompletion({
        model: modelName,
        messages: this.buildMessages(chat),
        tools: useTools ? this.deps.registry.schemas() : undefined,
        stream: true,
        session_id: chat.sessionId,
        reasoning_effort: reasoningEffort,
        chat_template_kwargs: { enable_thinking: enableThinking },
        signal,
      });
      const streamed = await this.consume(res, chat, signal);
      if (signal.aborted) return;
      chat.messages.push({
        role: "assistant",
        content: streamed.content,
        reasoning: streamed.reasoning || undefined,
        toolCalls: streamed.calls.length ? streamed.calls : undefined,
        ts: Date.now(),
      });
      this.deps.save(chat);

      if (streamed.finish === "tool_calls" && streamed.calls.length && useTools) {
        const assistantMessage = chat.messages[chat.messages.length - 1];
        const deliverables: Deliverable[] = [];
        for (const call of streamed.calls) {
          if (signal.aborted) return;
          const result = await this.executeCall(chat, call, signal, deliverables, tracker);
          this.deps.emit(chat.id, { kind: "tool_result", call, result });
          chat.messages.push({
            role: "tool",
            toolCallId: call.id,
            content: result.content,
            attachments: result.attachments,
            ts: Date.now(),
          });
          this.deps.save(chat);
        }
        if (deliverables.length && assistantMessage.role === "assistant") {
          assistantMessage.deliverables = mergeDeliverables(assistantMessage.deliverables, deliverables);
          this.deps.save(chat);
        }
        round++;
        continue;
      }
      if (!correctedMarkup && streamed.finish !== "tool_calls" && streamed.deadMarkup) {
        correctedMarkup = true;
        this.deps.logger.warn("answer carried unparsed tool markup; sending one correction");
        chat.messages.push({
          role: "user",
          content:
            "Your tool call was not parsed (it was returned as text). Call the tool again using the tool call format.",
          ts: Date.now(),
        });
        this.deps.save(chat);
        continue;
      }
      this.deps.emit(chat.id, { kind: "done", finish: streamed.finish ?? "stop", rounds: round });
      return;
    }
  }

  private async consume(res: Response, chat: Chat, signal: AbortSignal): Promise<Streamed> {
    const assembler = new SseAssembler();
    if (!res.body) return { content: "", reasoning: "", calls: [], finish: null, deadMarkup: false };
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    const emit = this.deps.emit;
    const chatId = chat.id;

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (signal.aborted) {
        try {
          await reader.cancel();
        } catch {
          /* already closed */
        }
        break;
      }
      buffer += decoder.decode(value, { stream: true }).replace(/\r\n/g, "\n");
      const parsed = parseSseBuffer(buffer);
      buffer = parsed.rest;
      for (const chunk of parsed.chunks) {
        for (const event of assembler.push(chunk)) emit(chatId, event);
      }
    }
    return assembler.result();
  }

  private async executeCall(
    chat: Chat,
    call: ToolCall,
    signal: AbortSignal,
    deliverables: Deliverable[] = [],
    tracker: WorkspaceTracker,
  ): Promise<ToolResult> {
    const tool = this.deps.registry.get(call.name);
    const parsed = typeof call.arguments === "string" ? parseArgs(call.arguments) : { ok: true as const, args: call.arguments };
    if (!parsed.ok) {
      return { ok: false, content: `${call.name}: arguments were not valid JSON` };
    }
    const args = parsed.args;
    const ctx: ToolContext = {
      workspace: chat.workspace,
      config: this.deps.config,
      logger: this.deps.logger,
      signal,
    };

    if (call.name === "shell") {
      const command = typeof args.command === "string" ? args.command : "";
      const blocked = blockedMention(command, ctx);
      if (blocked) return deniedResult(`the command mentions a blocked folder: ${blocked}`);
    }

    const classification = tool?.classify
      ? await tool.classify(args, ctx)
      : classifyName(call.name, tool?.readOnlyHint);
    const decision = decide(chat.mode, classification);
    if (decision.action === "deny") {
      return deniedResult(decision.reason);
    }
    if (decision.action === "ask") {
      const session = this.deps.sessions.get(chat.id);
      if (!session.allowAlways.has(call.name)) {
        const verdict = await this.deps.askApproval(
          {
            id: newId("appr"),
            chatId: chat.id,
            tool: call.name,
            callId: call.id,
            args,
            reason: decision.reason,
            readOnly: decision.readOnly,
          },
          signal,
        );
        if (verdict === "deny") return { ok: false, content: `user denied ${call.name}` };
        if (verdict === "allow_always") session.allowAlways.add(call.name);
      }
    }

    const result = await this.deps.registry.run(call.name, args, ctx);
    if (result.ok) {
      const deliverable = tracker.check(typeof args.path === "string" ? args.path : "");
      if (deliverable) deliverables.push(deliverable);
    }
    const body = cap(result.content ?? "");
    return { ok: result.ok, content: body.text, attachments: result.attachments };
  }
}

export function readTextAttachment(file: string): { ok: true; content: string } | { ok: false; error: string } {
  try {
    return { ok: true, content: fs.readFileSync(file, "utf8") };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}
