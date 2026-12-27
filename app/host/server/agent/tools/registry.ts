import path from "node:path";
import type { Logger } from "../../logger.js";
import type { CustomToolConfig, McvConfig, ToolResult, ToolSchema } from "../../types.js";

export interface ToolContext {
  workspace: string;
  config: McvConfig;
  logger: Logger;
  signal?: AbortSignal;
  /** Live output chunks while a tool runs (used to show progress in the chat). */
  onOutput?: (chunk: string, stream: "stdout" | "stderr") => void;
}

export interface Classification {
  readOnly: boolean;
  reason: string;
}

export interface Tool {
  name: string;
  description: string;
  parameters: ToolSchema["parameters"];
  readOnlyHint?: boolean;
  group?: string;
  classify?: (args: Record<string, unknown>, ctx: ToolContext) => Classification | Promise<Classification>;
  run: (args: Record<string, unknown>, ctx: ToolContext) => Promise<ToolResult>;
}

export class ToolError extends Error {
  constructor(
    message: string,
    public readonly userFacing = true,
  ) {
    super(message);
    this.name = "ToolError";
  }
}

export class ToolRegistry {
  private base = new Map<string, Tool>();
  private custom: Tool[] = [];
  private mcp: Tool[] = [];
  private groupsOff = new Set<string>();

  register(tool: Tool): void {
    this.base.set(tool.name, tool);
  }

  /** Rebuild the user's custom tools and the group filter from the config. */
  applyCustom(config: McvConfig, build: (tool: CustomToolConfig) => Tool): void {
    this.groupsOff = new Set(config.toolGroupsOff ?? []);
    this.custom = (config.customTools ?? [])
      .filter((tool) => tool.enabled !== false)
      .map(build);
  }

  /** Replace the MCP tools from the hub's current cache. */
  applyMcp(tools: Tool[]): void {
    this.mcp = tools;
  }

  has(name: string): boolean {
    return this.get(name) !== undefined;
  }

  get(name: string): Tool | undefined {
    return (
      this.base.get(name) ??
      this.custom.find((tool) => tool.name === name) ??
      this.mcp.find((tool) => tool.name === name)
    );
  }

  list(): Tool[] {
    const all = [...this.base.values(), ...this.custom, ...this.mcp];
    if (this.groupsOff.size === 0) return all;
    return all.filter((tool) => !tool.group || !this.groupsOff.has(tool.group));
  }

  schemas(): Array<{ type: "function"; function: { name: string; description: string; parameters: unknown } }> {
    return this.list().map((tool) => ({
      type: "function" as const,
      function: {
        name: tool.name,
        description: tool.description,
        parameters: tool.parameters,
      },
    }));
  }

  async run(name: string, args: Record<string, unknown>, ctx: ToolContext): Promise<ToolResult> {
    const tool = this.get(name);
    if (!tool) return { ok: false, content: `unknown tool: ${name}` };
    try {
      return await tool.run(args, ctx);
    } catch (e) {
      if (e instanceof ToolError) return { ok: false, content: e.message };
      const message = e instanceof Error ? e.message : String(e);
      ctx.logger.error(`tool ${name} failed: ${message}`);
      return { ok: false, content: `${name} failed: ${message}` };
    }
  }
}

export function isInside(parent: string, child: string): boolean {
  const rel = path.relative(path.resolve(parent), path.resolve(child));
  return rel === "" || (!rel.startsWith(".." + path.sep) && rel !== ".." && !path.isAbsolute(rel));
}

/** Resolve a user-supplied path inside the workspace, refusing escapes and blocked folders. */
export function resolveWorkspacePath(
  target: string,
  ctx: ToolContext,
): { ok: true; path: string } | { ok: false; reason: string } {
  if (typeof target !== "string" || !target.trim()) return { ok: false, reason: "path is empty" };
  const workspace = path.resolve(ctx.workspace);
  const resolved = path.resolve(workspace, target);
  if (!isInside(workspace, resolved)) {
    return { ok: false, reason: `${target} is outside the workspace ${workspace}` };
  }
  for (const folder of ctx.config.blockedFolders ?? []) {
    const blocked = path.resolve(folder);
    if (isInside(blocked, resolved)) {
      return { ok: false, reason: `${target} is inside a blocked folder (${blocked})` };
    }
  }
  return { ok: true, path: resolved };
}

export function str(value: unknown, fallback = ""): string {
  return typeof value === "string" ? value : fallback;
}

export function num(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}
