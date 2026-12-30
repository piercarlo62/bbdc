import type { McvConfig } from "../../types.js";
import type { Logger } from "../../logger.js";
import { ToolRegistry, str, type Tool } from "./registry.js";
import { classifyCommand, runShell, type ShellArgs } from "./shell.js";
import { editFileTool, listFilesTool, readFileTool, writeFileTool } from "./files.js";
import { globTool, grepTool } from "./search.js";
import { commandTool, instructionTool } from "./custom.js";
import { fetchPageTool, webSearchTool } from "./web.js";
import type { McpHub } from "../mcp/hub.js";

const SHELL_DESCRIPTION =
  "Run a shell command in the chat workspace. On Windows the default shell is PowerShell. " +
  "Read-only commands (Get-ChildItem, Get-Content, Select-String, git status/log/diff, …) run without asking; " +
  "anything that changes state asks for approval. Output is capped at 20000 characters. " +
  "Never stop or kill processes by name: stopping python, basalt or node also stops the server this chat " +
  "runs on and unloads the model. Kill only an exact PID you started.";

function registerBuiltins(registry: ToolRegistry): void {
  const shell: Tool = {
    name: "shell",
    description: SHELL_DESCRIPTION,
    parameters: {
      type: "object",
      properties: {
        command: { type: "string", description: "The command line to run" },
        shell: {
          type: "string",
          enum: ["powershell", "cmd", "bash", "sh"],
          description: "Shell to use (default: PowerShell on Windows, sh elsewhere)",
        },
        cwd: { type: "string", description: "Working directory, relative to the workspace" },
        timeoutMs: { type: "number", description: "Timeout in milliseconds (default 120000, max 3600000)" },
      },
      required: ["command"],
    },
    readOnlyHint: false,
    group: "shell",
    classify: (args) => classifyCommand(str(args.command)),
    async run(args, ctx) {
      const result = await runShell(
        {
          command: str(args.command),
          shell: args.shell as ShellArgs["shell"],
          cwd: str(args.cwd) || undefined,
          timeoutMs: typeof args.timeoutMs === "number" ? args.timeoutMs : undefined,
        },
        ctx,
      );
      return { ok: result.ok, content: result.content };
    },
  };

  registry.register(shell);
  registry.register(readFileTool);
  registry.register(writeFileTool);
  registry.register(editFileTool);
  registry.register(listFilesTool);
  registry.register(globTool);
  registry.register(grepTool);
  registry.register(webSearchTool((ctx) => ctx.config.web.provider));
  registry.register(fetchPageTool());
}

/** Rebuild the dynamic tools (custom + MCP) from the current config and hub cache. */
export function applyTools(
  registry: ToolRegistry,
  config: McvConfig,
  hub?: McpHub,
): void {
  registry.applyCustom(config, (tool) =>
    tool.kind === "command" ? commandTool(tool) : instructionTool(tool),
  );
  if (!hub) {
    registry.applyMcp([]);
    return;
  }
  const available = hub.listTools();
  // "Use a web browser" covers the Playwright/browser MCP servers; other servers stay available.
  const entries = config.browser?.enabled === false
    ? available.filter((entry) => !/playwright|browser|puppeteer/i.test(entry.server))
    : available;
  registry.applyMcp(
    entries.map((entry) => ({
      name: entry.qualified,
      // The person's own "what it does" comes first: it is how the model decides which server to use.
      description: withServerNote(config.mcpServers[entry.server]?.description, entry.description || entry.tool, entry.server),
      parameters: entry.parameters as Tool["parameters"],
      readOnlyHint: false,
      // Group by the server's own name, so the settings list shows Playwright/VectorCraft/PdfCraft
      // as one entry each instead of a single generic "mcp" bucket.
      group: entry.server,
      classify: () => ({ readOnly: false, reason: `mcp ${entry.server}/${entry.tool}` }),
      run: (args, ctx) => hub.call(entry.server, entry.tool, args, 120_000, ctx.signal),
    })),
  );
}

/** Prefix a tool's own description with the note written in Settings → Tools. */
function withServerNote(note: string | undefined, own: string, server: string): string {
  const trimmed = note?.trim();
  return trimmed ? `${trimmed} · ${own}` : `[mcp ${server}] ${own}`;
}
export function createToolRegistry(config?: McvConfig, logger?: Logger, hub?: McpHub): ToolRegistry {
  const registry = new ToolRegistry();
  registerBuiltins(registry);
  if (config) applyTools(registry, config, hub);
  void logger;
  return registry;
}

export { ToolRegistry } from "./registry.js";
export type { Tool, ToolContext, Classification } from "./registry.js";
