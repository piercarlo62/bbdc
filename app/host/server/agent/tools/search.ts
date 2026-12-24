import fs from "node:fs";
import path from "node:path";
import { isBinaryFile, matchGlob, toPosix, walkFiles } from "./fs.js";
import { resolveWorkspacePath, str, num, Tool, ToolError } from "./registry.js";

export const globTool: Tool = {
  name: "glob",
  description: "Find workspace files by glob pattern (** matches any depth, * one segment, ? one character).",
  parameters: {
    type: "object",
    properties: {
      pattern: { type: "string", description: "Glob pattern, e.g. \"src/**/*.ts\"" },
      path: { type: "string", description: "Folder to search (default the workspace root)" },
    },
    required: ["pattern"],
  },
  readOnlyHint: true,
  group: "search",
  async run(args, ctx) {
    const pattern = str(args.pattern);
    if (!pattern) throw new ToolError("pattern is empty");
    const resolved = resolveWorkspacePath(str(args.path) || ".", ctx);
    if (!resolved.ok) throw new ToolError(resolved.reason);
    const files = walkFiles(resolved.path);
    const matches = files.filter((rel) => matchGlob(pattern, rel)).slice(0, 2000);
    const suffix = matches.length === 2000 ? "\n… [capped at 2000]" : "";
    return { ok: true, content: matches.join("\n") + suffix || "no files matched" };
  },
};

export const grepTool: Tool = {
  name: "grep",
  description: "Search workspace file contents with a regular expression; returns path:line matches.",
  parameters: {
    type: "object",
    properties: {
      pattern: { type: "string", description: "Regular expression" },
      path: { type: "string", description: "Folder or file to search (default the workspace root)" },
      glob: { type: "string", description: "Only files matching this glob" },
      ignoreCase: { type: "boolean", description: "Case-insensitive match" },
      maxResults: { type: "number", description: "Maximum matches (default 500)" },
    },
    required: ["pattern"],
  },
  readOnlyHint: true,
  group: "search",
  async run(args, ctx) {
    const pattern = str(args.pattern);
    if (!pattern) throw new ToolError("pattern is empty");
    let re: RegExp;
    try {
      re = new RegExp(pattern, args.ignoreCase ? "i" : "");
    } catch (e) {
      throw new ToolError(`invalid regular expression: ${e instanceof Error ? e.message : String(e)}`);
    }
    const target = str(args.path) || ".";
    const resolved = resolveWorkspacePath(target, ctx);
    if (!resolved.ok) throw new ToolError(resolved.reason);
    let stat: fs.Stats;
    try {
      stat = fs.statSync(resolved.path);
    } catch {
      throw new ToolError(`no such path: ${target}`);
    }
    const globFilter = str(args.glob);
    const files = stat.isDirectory()
      ? walkFiles(resolved.path).filter((rel) => !globFilter || matchGlob(globFilter, rel))
      : [toPosix(path.relative(path.resolve(ctx.workspace), resolved.path))];
    const max = Math.min(Math.max(num(args.maxResults, 500), 1), 2000);
    const out: string[] = [];
    let total = 0;
    for (const rel of files) {
      if (total >= max) break;
      const abs = stat.isDirectory() ? path.join(resolved.path, rel) : resolved.path;
      if (!fs.existsSync(abs) || isBinaryFile(abs)) continue;
      let content: string;
      try {
        content = fs.readFileSync(abs, "utf8");
      } catch {
        continue;
      }
      const shown = stat.isDirectory() ? rel : target;
      for (const line of content.split(/\r?\n/)) {
        if (re.test(line)) {
          out.push(`${shown}:${line}`);
          total++;
          if (total >= max) break;
        }
      }
    }
    const suffix = total >= max ? `\n… [capped at ${max}]` : "";
    return { ok: true, content: out.join("\n") + suffix || "no matches" };
  },
};
