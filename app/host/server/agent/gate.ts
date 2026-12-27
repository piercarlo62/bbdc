import path from "node:path";
import type { GateMode, ToolResult } from "../types.js";
import { str, type ToolContext } from "./tools/registry.js";

export interface GateDecision {
  action: "allow" | "ask" | "deny";
  reason: string;
  readOnly: boolean;
}

const READONLY_TOOLS = new Set(["read_file", "list_files", "glob", "grep"]);
const WRITE_TOOLS = new Set(["write_file", "edit_file", "shell", "todo_write"]);

export function classifyName(name: string, readOnlyHint?: boolean): { readOnly: boolean; reason: string } {
  if (READONLY_TOOLS.has(name)) return { readOnly: true, reason: `${name} is read-only` };
  if (name.startsWith("mcp__")) {
    if (readOnlyHint) return { readOnly: true, reason: `${name} declares readOnlyHint` };
    return { readOnly: false, reason: `${name} is an MCP tool` };
  }
  if (WRITE_TOOLS.has(name)) return { readOnly: false, reason: `${name} changes state` };
  return { readOnly: false, reason: `${name} is not a known read-only tool` };
}

/** Blocked folders are refused in every mode, even bypass. */
export function blockedMention(text: string, ctx: ToolContext): string | null {
  const normalize = (value: string) => value.replace(/\\/g, "/").toLowerCase();
  const lower = normalize(text);
  for (const folder of ctx.config.blockedFolders ?? []) {
    const blocked = path.resolve(folder);
    if (lower.includes(normalize(blocked))) return blocked;
  }
  return null;
}

export function decide(
  mode: GateMode,
  classification: { readOnly: boolean; reason: string },
): GateDecision {
  if (mode === "chat") return { action: "deny", reason: "chat only: tools are off", readOnly: false };
  if (mode === "bypass") return { action: "allow", reason: "bypass mode", readOnly: classification.readOnly };
  if (mode === "plan") {
    if (classification.readOnly) return { action: "allow", reason: classification.reason, readOnly: true };
    return { action: "deny", reason: `plan mode: ${classification.reason}`, readOnly: false };
  }
  if (classification.readOnly) return { action: "allow", reason: classification.reason, readOnly: true };
  return { action: "ask", reason: classification.reason, readOnly: false };
}

export function deniedResult(reason: string): ToolResult {
  return { ok: false, content: `refused: ${reason}` };
}

export function shellCommand(args: Record<string, unknown>): string {
  return str(args.command);
}
