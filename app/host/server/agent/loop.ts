import fs from "node:fs";
import path from "node:path";
import type {
  AgentEvent,
  ApprovalDecision,
  ApprovalRequest,
  Attachment,
  BasaltStats,
  Chat,
  ChatMessage,
  Deliverable,
  McvConfig,
  Skill,
  ToolCall,
  ToolResult,
} from "../types.js";
import type { Logger } from "../logger.js";
import { BasaltError } from "../basalt/client.js";
import type { BasaltClient } from "../basalt/client.js";
import type { ToolContext, ToolRegistry } from "./tools/registry.js";
import type { SessionManager } from "./sessions.js";
import { blockedMention, classifyName, decide, deniedResult } from "./gate.js";
import { listSkills } from "../skills.js";
import { cap } from "./tools/process.js";
import { mergeDeliverables, WorkspaceTracker } from "./deliverables.js";
import { newId } from "../store.js";
import { SseAssembler, extractToolMarkup, parseSseBuffer } from "./sse.js";
import { maybeCompact, type CompactionInput, type CompactionResult } from "./compaction.js";

export const MAX_ROUNDS = 100;

const REASONING_EFFORTS = new Set(["none", "low", "medium", "high", "max"]);

/** A reasoning effort Basalt accepts; null/undefined leaves the server's own default in place. */
function effortOf(value: string | undefined): string | undefined {
  const normalized = value?.trim().toLowerCase();
  return normalized && REASONING_EFFORTS.has(normalized) ? normalized : undefined;
}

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
  /** Git checkpoint around a turn when enabled. */
  maybeCheckpoint?: (chat: Chat, label: string) => Promise<void>;
  /** The server's last finished-request figures, used for the message's TTFT. */
  getStats?: () => BasaltStats | null;
  /** The last health payload, which carries the engine's real context capacity. */
  getHealth?: () => Record<string, unknown> | null;
}

interface Streamed {
  content: string;
  reasoning: string;
  calls: ToolCall[];
  finish: string | null;
  timings: Record<string, unknown> | null;
  usage: { promptTokens: number | null; completionTokens: number | null } | null;
  localTtftMs: number | null;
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

export function systemPrompt(
  chat: Chat,
  config: McvConfig,
  tools?: string[],
  text?: string,
): string {
  const blocked = (config.blockedFolders ?? []).join(", ") || "none";
  return [
    "You are MCV, a local agentic assistant talking to the Basalt inference server.",
    `Workspace: ${chat.workspace}`,
    `Approval mode: ${chat.mode}. Read-only tools run without asking; anything that changes state asks first.`,
    `Blocked folders (never read or write): ${blocked}`,
    `Attachments are copied to ${config.chat.attachmentsDir.trim() || `${chat.workspace}/attachments`} and can be read there with the file tools.`,
    `Today: ${new Date().toISOString().slice(0, 10)}.`,
    tools?.length
      ? `Available tools: ${tools.join(", ")}. Call them with the function-calling interface — never write a tool call as text.`
      : "No extra tools are connected right now.",
    skillLine(config, chat, text),
    "Use the tools to inspect and change the workspace. Keep answers concise and factual.",
  ].join("\n");
}

const SKILL_BODY_LIMIT = 16_000;

function samePath(left: string, right: string): boolean {
  const norm = (value: string) => value.replace(/\\/g, "/").replace(/\/+$/, "").toLowerCase();
  return norm(left) === norm(right);
}

/**
 * Evaluate a trigger rule: phrases joined by AND / OR, parentheses allowed, case-insensitive
 * substring matching (quote a phrase that contains a space). Empty or invalid rules never match.
 */
export function triggerMatches(rule: string, text: string): boolean {
  const expression = rule.trim();
  if (!expression) return false;
  const haystack = text.toLowerCase();
  const tokens: string[] = [];
  let index = 0;
  while (index < expression.length) {
    const character = expression[index];
    if (/\s/.test(character)) {
      index += 1;
      continue;
    }
    if (character === "(" || character === ")") {
      tokens.push(character);
      index += 1;
      continue;
    }
    if (character === '"' || character === "'") {
      const quote = character;
      index += 1;
      let phrase = "";
      while (index < expression.length && expression[index] !== quote) {
        phrase += expression[index];
        index += 1;
      }
      index += 1;
      if (phrase.trim()) tokens.push(phrase.trim().toLowerCase());
      continue;
    }
    let word = "";
    while (index < expression.length && !/[\s()]/.test(expression[index])) {
      word += expression[index];
      index += 1;
    }
    const upper = word.toUpperCase();
    tokens.push(upper === "AND" || upper === "OR" ? upper : word.toLowerCase());
  }

  let position = 0;
  const peek = (): string | undefined => tokens[position];
  const atom = (): boolean => {
    const token = peek();
    if (token === undefined) return false;
    if (token === "(") {
      position += 1;
      const value = or();
      if (peek() === ")") position += 1;
      return value;
    }
    position += 1;
    return haystack.includes(token);
  };
  const and = (): boolean => {
    let value = atom();
    while (peek() === "AND") {
      position += 1;
      const right = atom();
      value = value && right;
    }
    return value;
  };
  const or = (): boolean => {
    let value = and();
    while (peek() === "OR") {
      position += 1;
      const right = and();
      value = value || right;
    }
    return value;
  };
  return or();
}

/** A skill fires when its name is called out, or when its rule (or legacy triggers) match. */
export function skillMatches(skill: Skill, text: string, overrideRule?: string): boolean {
  const needle = text.toLowerCase();
  const name = skill.name.trim().toLowerCase();
  if (name && needle.includes(name)) return true;
  // A chat's own rule replaces the skill's global rule when it has one.
  const rule = (overrideRule ?? skill.triggerRule ?? "").trim();
  if (rule) return triggerMatches(rule, text);
  const triggers = (skill.triggers ?? []).map((trigger) => trigger.trim().toLowerCase()).filter(Boolean);
  return triggers.some((trigger) => needle.includes(trigger));
}

/** Stateless when a matched skill asks for it; a chat's own switch wins over the skill's. */
export function statelessForSkills(chat: Chat, skills: Skill[]): boolean {
  return skills.some((skill) => (chat.skillSettings?.[skill.id]?.stateless ?? skill.stateless) === true);
}

/** The skills usable for this message: chat selection, workspace, enablement and trigger rule. */
export function skillsForMessage(config: McvConfig, chat: Chat, text: string): Skill[] {
  if ((config.toolGroupsOff ?? []).includes("skills")) return [];
  const selected = chat.skills && chat.skills.length > 0 ? new Set(chat.skills) : null;
  return listSkills().filter((skill) => {
    if (skill.enabled === false || !skill.body.trim()) return false;
    if (selected && !selected.has(skill.id)) return false;
    if (skill.onlyIn && !samePath(skill.onlyIn, chat.workspace)) return false;
    return skillMatches(skill, text, chat.skillSettings?.[skill.id]?.rule);
  });
}

/**
 * The skill part of the system prompt. Matched skills arrive here in full, because the model cannot
 * read them itself: they live in BBDC's data folder, not in the workspace.
 */
function skillLine(config: McvConfig, chat: Chat, text = ""): string {
  if ((config.toolGroupsOff ?? []).includes("skills")) return "";
  const available = listSkills().filter((skill) => skill.enabled !== false && skill.body.trim());
  if (!available.length) return "";
  const matched = skillsForMessage(config, chat, text);
  const lines: string[] = [];
  if (matched.length) {
    lines.push(
      "Saved skill instructions for this message — follow them exactly. They are already provided here; do not look for a skill file.",
    );
    for (const skill of matched) {
      lines.push(`# Skill: ${skill.name}`, skill.body.slice(0, SKILL_BODY_LIMIT), "");
    }
  }
  const rest = available.filter((skill) => !matched.includes(skill)).slice(0, 20);
  if (rest.length) {
    const list = rest.map((skill) => `${skill.name} — ${skill.description}`).join("; ");
    lines.push(`Other saved skills (their instructions are added when their trigger phrase appears): ${list}.`);
  }
  return lines.join("\n");
}

export class AgentLoop {
  constructor(private deps: LoopDeps) {}

  async runTurn(chat: Chat, text: string, attachments: Attachment[] = []): Promise<void> {
    const session = this.deps.sessions.get(chat.id);
    if (session.busy) {
      // A turn the person stopped must never block the chat for good.
      if (session.abort?.signal.aborted) {
        this.deps.logger.warn(`chat ${chat.id}: clearing a busy flag left by a stopped turn`);
        session.busy = false;
        session.abort = null;
      } else {
        this.deps.logger.warn(`chat ${chat.id}: refused a new turn while one is running`);
        this.deps.emit(chat.id, { kind: "error", message: "this chat is already running" });
        return;
      }
    }
    const client = this.deps.getClient();
    if (!client) {
      this.deps.emit(chat.id, { kind: "error", message: "Basalt is not running" });
      return;
    }
    // Total elapsed time is measured from the moment the message was sent, before any preparation.
    const turnStartedAt = Date.now();
    session.busy = true;
    session.abort = new AbortController();
    const signal = session.abort.signal;
    const tracker = new WorkspaceTracker(chat.workspace);
    try {
      try {
        await this.deps.prepareTurn?.();
      } catch (e) {
        this.deps.logger.warn(`tool refresh failed: ${e instanceof Error ? e.message : String(e)}`);
      }
      chat.messages.push({ role: "user", content: text, attachments: attachments.length ? attachments : undefined, ts: Date.now() });
      chat.updatedAt = Date.now();
      this.deps.save(chat);
      try {
        await this.deps.maybeCheckpoint?.(chat, "before");
      } catch (e) {
        this.deps.logger.warn(`checkpoint failed: ${e instanceof Error ? e.message : String(e)}`);
      }
      try {
        const compaction = await maybeCompact(
          chat,
          this.deps.config,
          client,
          this.deps.logger,
          this.deps.save,
          await this.compactionInput(chat, text, client),
        );
        this.reportCompaction(chat.id, compaction);
      } catch (e) {
        this.deps.logger.warn(`compaction failed: ${e instanceof Error ? e.message : String(e)}`);
      }
      tracker.snapshot();
      // Which saved skills apply is known before the first token: announce them while the answer streams.
      const matchedSkills = skillsForMessage(this.deps.config, chat, text);
      const turnSkills = matchedSkills.map((skill) => skill.name);
      for (const name of turnSkills) this.deps.emit(chat.id, { kind: "skill", skill: name });
      // A stateless skill infers from this message only: the request drops everything before it.
      const stateless = statelessForSkills(chat, matchedSkills);
      let failure: unknown = null;
      try {
        await this.runLoop(chat, client, signal, tracker, turnStartedAt, text, turnSkills, stateless);
      } catch (e) {
        failure = e;
      }
      if (failure !== null && !signal.aborted && this.isContextOverflow(failure) && this.deps.config.chat.compaction.enabled) {
        // The engine refused the prompt: compact this chat and try once more rather than losing the turn.
        try {
          const result = await maybeCompact(
            chat,
            this.deps.config,
            client,
            this.deps.logger,
            this.deps.save,
            { ...(await this.compactionInput(chat, text, client)), force: true },
          );
          this.reportCompaction(chat.id, result);
          if (result.compacted) {
            this.deps.emit(chat.id, { kind: "compaction", message: "Context overflow: compacted the chat and retrying" });
            failure = null;
            try {
              await this.runLoop(chat, client, signal, tracker, turnStartedAt, text, turnSkills, stateless);
            } catch (e) {
              failure = e;
            }
          }
        } catch (e) {
          this.deps.logger.warn(`overflow compaction failed: ${e instanceof Error ? e.message : String(e)}`);
        }
      }
      if (failure !== null && !signal.aborted) {
        const message = failure instanceof Error ? failure.message : String(failure);
        this.deps.logger.error(`turn failed: ${message}`);
        this.deps.emit(chat.id, { kind: "error", message });
      }
    } finally {
      session.busy = false;
      session.abort = null;
      chat.updatedAt = Date.now();
      try {
        await this.deps.maybeCheckpoint?.(chat, "after");
      } catch (e) {
        this.deps.logger.warn(`checkpoint failed: ${e instanceof Error ? e.message : String(e)}`);
      }
      this.sweepDeliverables(chat, tracker);
      try {
        this.deps.save(chat);
      } catch (e) {
        this.deps.logger.error(`could not save the chat: ${e instanceof Error ? e.message : String(e)}`);
      }
    }
  }

  stop(chatId: string): void {
    const session = this.deps.sessions.get(chatId);
    session?.abort?.abort();
  }

  /** Names of the tools this chat may use: everything registered, or just the chat's selection. */
  private toolNames(chat: Chat): string[] {
    const all = this.deps.registry.list().map((tool) => tool.name);
    const selected = chat.tools && chat.tools.length > 0 ? new Set(chat.tools) : null;
    return selected ? all.filter((name) => selected.has(name)) : all;
  }

  private toolSchemas(chat: Chat): Array<{ type: "function"; function: { name: string } }> {
    const selected = chat.tools && chat.tools.length > 0 ? new Set(chat.tools) : null;
    const schemas = this.deps.registry.schemas();
    return selected ? schemas.filter((schema) => selected.has(schema.function.name)) : schemas;
  }

  private isToolSelected(chat: Chat, name: string): boolean {
    return !chat.tools || chat.tools.length === 0 || chat.tools.includes(name);
  }

  private buildMessages(chat: Chat, text: string, statelessStart: number | null = null): unknown[] {
    const tools = this.toolNames(chat);
    const messages: unknown[] = [
      { role: "system", content: systemPrompt(chat, this.deps.config, tools, text) },
    ];
    const history = statelessStart === null ? chat.messages : chat.messages.slice(Math.max(0, statelessStart));
    for (const message of history) messages.push(this.toApiMessage(message));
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

  /** Token counts this chat's own requests reported, so compaction measures the chat, not the process. */
  private lastPromptTokens = new Map<string, number>();

  /** Everything compaction needs to decide, measured for this chat and this model. */
  private async compactionInput(chat: Chat, text: string, client: BasaltClient): Promise<CompactionInput> {
    let overheadTokens: number | null = null;
    try {
      // The fixed part of every request: system prompt, skills and the full tool schemas. Tool
      // schemas alone can be tens of thousands of tokens, so measuring without them under-counts.
      const tools = chat.useTools && chat.mode !== "chat" ? JSON.stringify(this.toolSchemas(chat)) : "";
      const prompt = `${systemPrompt(chat, this.deps.config, this.toolNames(chat), text)}\n${tools}`;
      overheadTokens = (await client.tokenize(prompt)).length;
    } catch {
      overheadTokens = null;
    }
    const stats = this.deps.getStats?.();
    const health = this.deps.getHealth?.() ?? null;
    const engine =
      (typeof health?.max_context === "number" && health.max_context > 0
        ? health.max_context
        : undefined) ??
      (health?.engine as Record<string, unknown> | undefined)?.max_context;
    return {
      lastPromptTokens: this.lastPromptTokens.get(chat.id) ?? null,
      globalPromptTokens: typeof stats?.promptTokens === "number" ? stats.promptTokens : null,
      overheadTokens,
      engineMaxContext: typeof engine === "number" && engine > 0 ? engine : null,
    };
  }

  /** Engine refusals that mean the prompt no longer fits the window. */
  private isContextOverflow(error: unknown): boolean {
    const body = error instanceof BasaltError ? error.body : "";
    const text = `${error instanceof Error ? error.message : String(error)} ${body}`.toLowerCase();
    return /context|too long|maximum|token|length/.test(text);
  }

  /** Tell the UI that history was replaced, and log the reasons it was not. */
  private reportCompaction(chatId: string, result: CompactionResult): void {
    if (result.compacted) {
      this.deps.emit(chatId, { kind: "compaction", message: `Compacted ${result.removed} earlier messages` });
      return;
    }
    if (result.reason && result.reason !== "under threshold" && result.reason !== "compaction is disabled") {
      this.deps.logger.info(`compaction skipped: ${result.reason}`);
    }
  }

  private async runLoop(
    chat: Chat,
    client: BasaltClient,
    signal: AbortSignal,
    tracker: WorkspaceTracker,
    turnStartedAt: number,
    text: string,
    turnSkills: string[],
    stateless: boolean,
  ): Promise<void> {
    // Stateless skills infer from the current message plus this turn's tool traffic, not the history.
    const turnStartIndex = (): number | null => {
      if (!stateless) return null;
      for (let index = chat.messages.length - 1; index >= 0; index -= 1) {
        if (chat.messages[index].role === "user") return index;
      }
      return 0;
    };
    let round = 0;
    let correctedMarkup = false;
    let lastRefusedKey = "";
    while (true) {
      if (signal.aborted) return;
      const roundStartedAt = Date.now();
      // Tools stay available for the whole turn; MAX_ROUNDS only bounds how long a runaway may go.
      const allowTools = chat.useTools && chat.mode !== "chat";
      const useTools = allowTools && round < MAX_ROUNDS;
      // A very long turn can outgrow the context on its own, so compact inside the loop too.
      if (round > 0 && this.deps.config.chat.compaction.enabled) {
        try {
          const compaction = await maybeCompact(
            chat,
            this.deps.config,
            client,
            this.deps.logger,
            this.deps.save,
            await this.compactionInput(chat, text, client),
          );
          this.reportCompaction(chat.id, compaction);
        } catch (e) {
          this.deps.logger.warn(`compaction failed: ${e instanceof Error ? e.message : String(e)}`);
        }
      }
      this.deps.logger.info(`request tools: ${useTools ? this.toolNames(chat).join(", ") : "(off)"}`);
      const modelName = chat.model ?? this.deps.getModel();
      const modelConfig =
        this.deps.config.models.find((m) => (m.alias || path.basename(m.model)) === modelName) ??
        this.deps.config.models[0];
      const thinking = chat.thinking ?? "default";
      const enableThinking = thinking !== "none";
      // Basalt takes only these tiers: anything else (a stored "default", a typo) is a 400. An unset
      // effort lets the server use its own default.
      let reasoningEffort: string | undefined;
      if (thinking !== "none" && thinking !== "default") reasoningEffort = effortOf(thinking);
      else if (thinking === "default") reasoningEffort = effortOf(modelConfig?.effort);
      // Reasoning that has no ceiling can eat the whole context and return an empty answer; a chat
      // budget wins, otherwise the configured default applies (0 in the config = no ceiling).
      const chatBudget = chat.thinkingBudget && chat.thinkingBudget > 0 ? chat.thinkingBudget : 0;
      const configuredCap = Math.max(0, this.deps.config.chat.maxReasoningTokens ?? 0);
      const reasoningBudget = enableThinking
        ? chatBudget > 0
          ? chatBudget
          : configuredCap
        : 0;
      const res = await client.chatCompletion({
        model: modelName,
        messages: this.buildMessages(chat, text, turnStartIndex()),
        tools: useTools ? this.toolSchemas(chat) : undefined,
        stream: true,
        session_id: chat.sessionId,
        reasoning_effort: reasoningEffort,
        reasoning_budget_tokens: reasoningBudget,
        temperature: chat.response?.temperature,
        top_p: chat.response?.topP,
        top_k: chat.response?.topK,
        repetition_penalty: chat.response?.repetitionPenalty,
        seed: chat.response?.seed,
        max_tokens: chat.response?.maxTokens,
        chat_template_kwargs: { enable_thinking: enableThinking },
        signal,
      });
      const assembled = await this.consume(res, chat, signal);
      if (signal.aborted) return;
      // This request's own token count: the number the next compaction will trust.
      if (assembled.usage?.promptTokens) this.lastPromptTokens.set(chat.id, assembled.usage.promptTokens);
      // A model that writes its tool call as text instead of a native tool_call gets parsed here,
      // so a long run does not stop on "your tool call was not parsed".
      const markup = extractToolMarkup(assembled.content);
      const streamed: Streamed = markup.calls.length
        ? {
            ...assembled,
            content: markup.content,
            calls: [...assembled.calls, ...markup.calls],
            finish: "tool_calls",
            deadMarkup: /<tool_call>|<function=/.test(markup.content),
          }
        : assembled;
      chat.messages.push({
        role: "assistant",
        content: streamed.content,
        reasoning: streamed.reasoning || undefined,
        toolCalls: streamed.calls.length ? streamed.calls : undefined,
        ts: Date.now(),
      });
      this.deps.save(chat);

      // Basalt sometimes reports finish_reason "stop" while the delta still carried tool calls:
      // execute them anyway, otherwise a long run stops dead and needs a manual "continue".
      if (streamed.calls.length && allowTools) {
        const assistantMessage = chat.messages[chat.messages.length - 1];
        const deliverables: Deliverable[] = [];
        let repeatedDenial: string | null = null;
        for (const call of streamed.calls) {
          if (signal.aborted) return;
          // Announce the call before running it: a long MCP command must show up as
          // "running" right away, not only once it has finished.
          this.deps.emit(chat.id, { kind: "tool_start", call });
          this.deps.emit(chat.id, { kind: "tool_call", call });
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
          const key = `${call.name}:${typeof call.arguments === "string" ? call.arguments : JSON.stringify(call.arguments)}`;
          const denied = !result.ok && /denied|not allowed|blocked|refus/i.test(result.content);
          if (denied && key === lastRefusedKey) repeatedDenial = key;
          lastRefusedKey = denied ? key : "";
        }
        if (
          deliverables.length &&
          assistantMessage.role === "assistant" &&
          !(this.deps.config.toolGroupsOff ?? []).includes("present")
        ) {
          assistantMessage.deliverables = mergeDeliverables(assistantMessage.deliverables, deliverables);
          this.deps.save(chat);
        }
        if (repeatedDenial) {
          // The model is repeating an action the user or the gate refused: stop instead of looping.
          this.deps.logger.warn(`tool call was refused twice (${repeatedDenial}); ending the turn`);
          this.sweepDeliverables(chat, tracker);
          this.deps.emit(chat.id, { kind: "done", finish: "stop", rounds: round });
          return;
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
      // The final answer carries the turn's timing figures. TTFT comes from the server when its done
      // line has arrived; otherwise from this client's own first-token time (the engine's prompt_ms
      // only covers uncached tokens, so it reads implausibly small on a reused context).
      const answer = chat.messages[chat.messages.length - 1];
      if (answer.role === "assistant") {
        const stats = this.deps.getStats?.();
        const serverTtft = stats && stats.at >= roundStartedAt ? stats.ttftMs : null;
        const promptMs = streamed.timings?.prompt_ms;
        const enginePromptMs =
          typeof promptMs === "number" && Number.isFinite(promptMs) ? Math.round(promptMs) : null;
        answer.metrics = {
          ttftMs: serverTtft ?? streamed.localTtftMs ?? enginePromptMs,
          elapsedMs: Math.max(0, Date.now() - turnStartedAt),
        };
        if (turnSkills.length) answer.skills = [...turnSkills];
        this.deps.save(chat);
      }
      // Files a script wrote are swept before "done" so the client's refresh sees them.
      this.sweepDeliverables(chat, tracker);
      this.deps.emit(chat.id, { kind: "done", finish: streamed.finish ?? "stop", rounds: round });
      if (streamed.finish === "length" && !streamed.content.trim() && !streamed.calls.length) {
        this.deps.logger.warn("the answer hit the output limit and produced no text");
        this.deps.emit(chat.id, {
          kind: "error",
          message: "The answer hit the output limit and produced no text. Lower the thinking effort or raise the reasoning budget.",
        });
      }
      return;
    }
  }

  /** Files the tools did not announce (a script wrote them) belong to the turn's last tool message. */
  private sweepDeliverables(chat: Chat, tracker: WorkspaceTracker): boolean {
    if ((this.deps.config.toolGroupsOff ?? []).includes("present")) return false;
    const swept = tracker.sweep();
    if (!swept.length) return false;
    const target =
      [...chat.messages].reverse().find((m) => m.role === "assistant" && m.toolCalls?.length) ?? chat.messages.at(-1);
    if (!target || target.role !== "assistant") return false;
    target.deliverables = mergeDeliverables(target.deliverables, swept);
    this.deps.save(chat);
    return true;
  }

  private async consume(res: Response, chat: Chat, signal: AbortSignal): Promise<Streamed> {
    const assembler = new SseAssembler();
    const startedAt = Date.now();
    // Time to the first token as this client sees it: a fallback when the server's own figure for
    // the request has not arrived yet (and the engine's prompt_ms only covers uncached tokens).
    let localTtftMs: number | null = null;
    if (!res.body) {
      return {
        content: "",
        reasoning: "",
        calls: [],
        finish: null,
        timings: null,
        usage: null,
        localTtftMs,
        deadMarkup: false,
      };
    }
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
        for (const event of assembler.push(chunk)) {
          if (localTtftMs === null && (event.kind === "delta" || event.kind === "reasoning")) {
            localTtftMs = Date.now() - startedAt;
          }
          emit(chatId, event);
        }
      }
    }
    return { ...assembler.result(), localTtftMs };
  }

  private async executeCall(
    chat: Chat,
    call: ToolCall,
    signal: AbortSignal,
    deliverables: Deliverable[] = [],
    tracker: WorkspaceTracker,
  ): Promise<ToolResult> {
    if (!this.isToolSelected(chat, call.name)) {
      return { ok: false, content: `${call.name} is not available in this chat` };
    }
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
      // Stream output so a long command shows life in the chat instead of looking stuck.
      onOutput: (chunk) => {
        if (signal.aborted || chunk.length === 0) return;
        this.deps.emit(chat.id, { kind: "tool_output", call, text: chunk });
      },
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
      // Settings → Tools → Web search: skip the once-per-chat question when the person asked for it.
      const skipAsk =
        (call.name === "web_search" || call.name === "fetch_page") && !!this.deps.config.web?.withoutAsking;
      if (!skipAsk) {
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
