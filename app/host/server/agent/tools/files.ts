import fs from "node:fs";
import path from "node:path";
import { cap } from "./process.js";
import { isInside, resolveWorkspacePath, str, num, Tool, ToolError } from "./registry.js";
import { readLines, walkFiles } from "./fs.js";

const WORKSPACE_HINT = "Paths are relative to the chat workspace unless absolute; they may not escape it.";

export const readFileTool: Tool = {
  name: "read_file",
  description: `Read a text file from the workspace as numbered lines. ${WORKSPACE_HINT}`,
  parameters: {
    type: "object",
    properties: {
      path: { type: "string", description: "File path, relative to the workspace" },
      offset: { type: "number", description: "First line to read (1-based)" },
      limit: { type: "number", description: "Maximum lines to read (default 2000)" },
    },
    required: ["path"],
  },
  readOnlyHint: true,
  group: "files",
  async run(args, ctx) {
    const resolved = resolveWorkspacePath(str(args.path), ctx);
    if (!resolved.ok) throw new ToolError(resolved.reason);
    let stat: fs.Stats;
    try {
      stat = fs.statSync(resolved.path);
    } catch {
      throw new ToolError(`no such file: ${str(args.path)}`);
    }
    if (stat.isDirectory()) throw new ToolError(`${str(args.path)} is a directory; use list_files`);
    if (stat.size > 8 * 1024 * 1024) throw new ToolError(`${str(args.path)} is ${stat.size} bytes; too large to read whole`);
    const offset = Math.max(1, num(args.offset, 1));
    const limit = Math.min(Math.max(num(args.limit, 2000), 1), 20_000);
    const result = readLines(resolved.path, offset, limit);
    const body = cap(result.text);
    const note = result.truncated ? `\n… [truncated; ${result.total - offset - result.lines + 1} more lines]` : "";
    return { ok: true, content: body.text + note };
  },
};

export const writeFileTool: Tool = {
  name: "write_file",
  description: `Write (or overwrite) a text file in the workspace, creating parent folders. ${WORKSPACE_HINT}`,
  parameters: {
    type: "object",
    properties: {
      path: { type: "string", description: "File path, relative to the workspace" },
      content: { type: "string", description: "Full file contents" },
    },
    required: ["path", "content"],
  },
  readOnlyHint: false,
  group: "files",
  async run(args, ctx) {
    const resolved = resolveWorkspacePath(str(args.path), ctx);
    if (!resolved.ok) throw new ToolError(resolved.reason);
    if (fs.existsSync(resolved.path) && fs.statSync(resolved.path).isDirectory()) {
      throw new ToolError(`${str(args.path)} is a directory`);
    }
    fs.mkdirSync(path.dirname(resolved.path), { recursive: true });
    fs.writeFileSync(resolved.path, str(args.content), "utf8");
    const bytes = Buffer.byteLength(str(args.content), "utf8");
    return { ok: true, content: `wrote ${str(args.path)} (${bytes} bytes)` };
  },
};

export const editFileTool: Tool = {
  name: "edit_file",
  description: `Replace text in a workspace file. The old text must match exactly and be unique unless replaceAll is set. ${WORKSPACE_HINT}`,
  parameters: {
    type: "object",
    properties: {
      path: { type: "string", description: "File path, relative to the workspace" },
      oldText: { type: "string", description: "Exact text to replace" },
      newText: { type: "string", description: "Replacement text" },
      replaceAll: { type: "boolean", description: "Replace every occurrence" },
    },
    required: ["path", "oldText", "newText"],
  },
  readOnlyHint: false,
  group: "files",
  async run(args, ctx) {
    const resolved = resolveWorkspacePath(str(args.path), ctx);
    if (!resolved.ok) throw new ToolError(resolved.reason);
    const oldText = str(args.oldText);
    const newText = str(args.newText);
    if (!oldText) throw new ToolError("oldText is empty");
    let content: string;
    try {
      content = fs.readFileSync(resolved.path, "utf8");
    } catch {
      throw new ToolError(`no such file: ${str(args.path)}`);
    }
    const count = content.split(oldText).length - 1;
    if (count === 0) throw new ToolError(`oldText not found in ${str(args.path)}`);
    if (count > 1 && !args.replaceAll) {
      throw new ToolError(`oldText appears ${count} times in ${str(args.path)}; set replaceAll or make it unique`);
    }
    const updated = args.replaceAll ? content.split(oldText).join(newText) : content.replace(oldText, newText);
    fs.writeFileSync(resolved.path, updated, "utf8");
    return { ok: true, content: `edited ${str(args.path)} (${count} replacement${count === 1 ? "" : "s"})` };
  },
};

export const listFilesTool: Tool = {
  name: "list_files",
  description: `List files in a workspace folder. ${WORKSPACE_HINT}`,
  parameters: {
    type: "object",
    properties: {
      path: { type: "string", description: "Folder path (default the workspace root)" },
      recursive: { type: "boolean", description: "Walk subfolders (default false)" },
    },
    required: [],
  },
  readOnlyHint: true,
  group: "files",
  async run(args, ctx) {
    const target = str(args.path) || ".";
    const resolved = resolveWorkspacePath(target, ctx);
    if (!resolved.ok) throw new ToolError(resolved.reason);
    let stat: fs.Stats;
    try {
      stat = fs.statSync(resolved.path);
    } catch {
      throw new ToolError(`no such folder: ${target}`);
    }
    if (!stat.isDirectory()) {
      return { ok: true, content: `${target} is a file (${stat.size} bytes)` };
    }
    const entries = args.recursive
      ? walkFiles(resolved.path).map((rel) => `${rel}/`.replace(/\/$/, ""))
      : fs.readdirSync(resolved.path, { withFileTypes: true }).map((e) => (e.isDirectory() ? `${e.name}/` : e.name));
    const limited = entries.slice(0, 2000);
    const suffix = entries.length > limited.length ? `\n… [${entries.length - limited.length} more]` : "";
    return {
      ok: true,
      content: `${resolved.path}\n${limited.join("\n")}${suffix}`.slice(0, 20_000),
    };
  },
};

export function isWorkspacePathInside(workspace: string, target: string): boolean {
  return isInside(workspace, target);
}
