import path from "node:path";
import { cap, runProcess } from "./process.js";
import type { ToolContext } from "./registry.js";

export interface ShellArgs {
  command: string;
  shell?: "powershell" | "cmd" | "bash" | "sh";
  cwd?: string;
  timeoutMs?: number;
}

export interface Classification {
  readOnly: boolean;
  reason: string;
}

const READONLY = new Set([
  "get-childitem",
  "get-content",
  "get-item",
  "get-itemproperty",
  "get-location",
  "set-location",
  "push-location",
  "pop-location",
  "test-path",
  "get-filehash",
  "measure-object",
  "measure-command",
  "get-process",
  "get-service",
  "get-date",
  "get-help",
  "get-command",
  "get-member",
  "get-history",
  "get-variable",
  "get-drive",
  "get-acl",
  "get-childitem",
  "select-string",
  "select-object",
  "select-xml",
  "compare-object",
  "sort-object",
  "group-object",
  "where-object",
  "for-each-object",
  "tee-object",
  "format-table",
  "format-list",
  "format-wide",
  "out-string",
  "write-output",
  "write-host",
  "echo",
  "printf",
  "cat",
  "ls",
  "dir",
  "pwd",
  "type",
  "head",
  "tail",
  "wc",
  "find",
  "findstr",
  "grep",
  "which",
  "where",
  "where.exe",
  "printenv",
  "env",
  "tree",
  "stat",
  "file",
  "du",
  "df",
  "hostname",
  "whoami",
  "id",
  "uname",
  "date",
  "uptime",
  "ps",
  "tasklist",
  "systeminfo",
  "ipconfig",
  "ifconfig",
  "netstat",
  "git",
  "node",
  "npm",
  "npx",
  "python",
  "python3",
  "pip",
  "pip3",
  "uv",
  "cargo",
  "rustc",
  "go",
  "java",
  "dotnet",
  "ruby",
  "php",
]);

const WRITE = new Set([
  "set-content",
  "add-content",
  "clear-content",
  "out-file",
  "remove-item",
  "move-item",
  "copy-item",
  "rename-item",
  "new-item",
  "new-itemproperty",
  "remove-itemproperty",
  "set-itemproperty",
  "start-process",
  "stop-process",
  "wait-process",
  "invoke-webrequest",
  "invoke-restmethod",
  "curl",
  "wget",
  "start-service",
  "stop-service",
  "restart-service",
  "set-service",
  "new-service",
  "register-scheduledtask",
  "del",
  "erase",
  "rm",
  "rmdir",
  "mkdir",
  "md",
  "mv",
  "cp",
  "copy",
  "touch",
  "sed",
  "awk",
  "chmod",
  "chown",
  "ln",
  "mklink",
  "attrib",
  "cacls",
  "icacls",
  "takeown",
  "mount",
  "umount",
  "fdisk",
  "format",
  "diskpart",
  "shutdown",
  "restart-computer",
  "stop-computer",
  "new-localuser",
  "set-localuser",
  "remove-localuser",
  "net",
  "sc",
  "reg",
  "netsh",
  "sudo",
  "runas",
  "start",
  "ii",
  "explorer",
  "notepad",
  "code",
  "code-insiders",
  "vim",
  "nvim",
  "vi",
  "emacs",
  "nano",
  "pico",
  "atom",
  "subl",
]);

const ALIASES: Record<string, string> = {
  ls: "get-childitem",
  dir: "get-childitem",
  cat: "get-content",
  type: "get-content",
  pwd: "get-location",
  cd: "set-location",
  pushd: "push-location",
  popd: "pop-location",
  grep: "select-string",
  which: "get-command",
  where: "get-command",
  echo: "write-output",
  cp: "copy-item",
  mv: "move-item",
  rm: "remove-item",
  rmdir: "remove-item",
  mkdir: "new-item",
  md: "new-item",
  del: "remove-item",
  touch: "new-item",
};

const GIT_READONLY = new Set([
  "status",
  "log",
  "diff",
  "show",
  "rev-parse",
  "rev-list",
  "branch",
  "tag",
  "remote",
  "ls-files",
  "blame",
  "reflog",
  "shortlog",
  "describe",
  "grep",
  "cat-file",
  "whatchanged",
  "name-rev",
  "symbolic-ref",
  "for-each-ref",
  "config",
  "help",
  "version",
  "--version",
  "version",
]);

function splitSegments(command: string): string[] {
  const out: string[] = [];
  let cur = "";
  let quote: string | null = null;
  for (let i = 0; i < command.length; i++) {
    const c = command[i];
    if (quote) {
      cur += c;
      if (c === quote && command[i - 1] !== "\\") quote = null;
      continue;
    }
    if (c === '"' || c === "'" || c === "`") {
      quote = c;
      cur += c;
      continue;
    }
    if (c === "|" || c === ";" || c === "\n" || c === "&") {
      if (cur.trim()) out.push(cur);
      cur = "";
      if (c === "|" && command[i + 1] === "|") i++;
      if (c === "&" && command[i + 1] === "&") i++;
      continue;
    }
    cur += c;
  }
  if (cur.trim()) out.push(cur);
  return out;
}

function firstToken(segment: string): string {
  const m = segment.trim().match(/^(?:&\s*)?([^\s|;]+)/);
  if (!m) return "";
  const token = m[1].replace(/^"|"$/g, "");
  const base = path.basename(token).toLowerCase();
  return base.replace(/\.exe$/i, "");
}

function hasWriteRedirect(segment: string): boolean {
  for (let i = 0; i < segment.length; i++) {
    if (segment[i] !== ">") continue;
    const prev = segment[i - 1];
    if (prev && /[0-9]/.test(prev)) continue;
    if (prev === ">") continue;
    if (segment[i + 1] === ">") {
      i++;
      return true;
    }
    return true;
  }
  return false;
}

function classifySegment(segment: string): Classification {
  let s = segment.trim();
  s = s.replace(/^&\s*/, "");
  s = s.replace(/^(?:\$[\w:]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s]+)\s*)+/, "");
  const base = firstToken(s);
  if (!base) return { readOnly: true, reason: "empty command" };
  const normalized = ALIASES[base] ?? base;
  if (hasWriteRedirect(s)) return { readOnly: false, reason: `${base} redirects output to a file` };
  if (normalized === "git") {
    const words = s.split(/\s+/).slice(1).filter(Boolean);
    const sub = (words[0] ?? "").toLowerCase();
    if (!sub) return { readOnly: false, reason: "git needs a subcommand" };
    if (GIT_READONLY.has(sub)) {
      if (sub === "config") {
        const rest = words.slice(1).join(" ");
        if (/--(?:unset|replace-all|add|edit)/.test(rest)) {
          return { readOnly: false, reason: "git config writes" };
        }
      }
      return { readOnly: true, reason: `git ${sub}` };
    }
    return { readOnly: false, reason: `git ${sub} changes state` };
  }
  if (normalized === "npm" || normalized === "npx" || normalized === "pip" || normalized === "pip3"
      || normalized === "uv" || normalized === "cargo" || normalized === "go" || normalized === "dotnet") {
    const words = s.split(/\s+/).slice(1).filter(Boolean);
    const sub = (words[0] ?? "").toLowerCase();
    const readonlySubs = new Set([
      "--version", "version", "-v", "-V", "ls", "list", "outdated", "view", "show", "search",
      "info", "help", "-h", "--help", "run", "test", "build", "check", "tree", "why", "doctor",
      "config", "env", "init", "audit", "ping", "docs", "repo",
    ]);
    if (!sub || readonlySubs.has(sub)) return { readOnly: true, reason: `${base} ${sub || "".trim()}`.trim() };
    return { readOnly: false, reason: `${base} ${sub} changes state` };
  }
  if (READONLY.has(normalized)) return { readOnly: true, reason: normalized };
  if (WRITE.has(normalized)) return { readOnly: false, reason: `${normalized} changes state` };
  return { readOnly: false, reason: `unknown command ${base}` };
}

export function classifyCommand(command: string): Classification {
  const segments = splitSegments(command);
  if (segments.length === 0) return { readOnly: false, reason: "empty command" };
  for (const segment of segments) {
    const c = classifySegment(segment);
    if (!c.readOnly) return c;
  }
  return { readOnly: true, reason: "read-only pipeline" };
}

/**
 * The assistant must not stop processes by name: `Get-Process python | Stop-Process`
 * also kills the Python interpreter Basalt serves this chat from, which ends the turn
 * and unloads the model. Only a kill aimed at an exact PID is allowed.
 */
export function refusesProcessKill(command: string): boolean {
  const text = command.trim().toLowerCase();
  if (!/(stop-process|taskkill|pkill|killall|\bkill\b|\bterminate\b|\bkill\.exe\b)/.test(text)) return false;
  // Precise targets: Stop-Process -Id 12345, taskkill /PID 12345, kill 12345.
  if (/(?:-id|--pid|\/pid)\s*=?\s*\d{2,}/.test(text)) return false;
  if (/(^|[\s;&|(])kill\s+\d{2,}(\s|$)/.test(text)) return false;
  return true;
}

export const PROCESS_KILL_REFUSAL =
  "refused: this stops processes without naming an exact PID. Stopping python, basalt or node " +
  "by name also stops the Basalt server this chat runs on and unloads the model. Stop the exact " +
  "PID you started instead (Stop-Process -Id <pid>, taskkill /PID <pid>).";

export function defaultShell(): "powershell" | "cmd" | "bash" | "sh" {
  if (process.platform === "win32") return "powershell";
  if (process.platform === "darwin") return "bash";
  return "sh";
}

export function shellInvocation(shell: string, command: string): { cmd: string; args: string[] } {
  switch (shell) {
    case "cmd":
      return { cmd: process.env.COMSPEC || "cmd.exe", args: ["/d", "/c", command] };
    case "bash":
      return { cmd: "bash", args: ["-lc", command] };
    case "sh":
      return { cmd: "sh", args: ["-c", command] };
    case "powershell":
    default: {
      const ps = process.env.MCV_POWERSHELL || "powershell.exe";
      return {
        cmd: ps,
        args: ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-Command", command],
      };
    }
  }
}

export async function runShell(
  args: ShellArgs,
  ctx: ToolContext,
): Promise<{ ok: boolean; content: string; classification: Classification }> {
  const classification = classifyCommand(args.command);
  if (refusesProcessKill(args.command)) {
    return {
      ok: false,
      content: PROCESS_KILL_REFUSAL,
      classification: { readOnly: false, reason: "process kill refused" },
    };
  }
  const shell = args.shell ?? defaultShell();
  const { cmd, args: cmdArgs } = shellInvocation(shell, args.command);
  const cwd = args.cwd ? path.resolve(ctx.workspace, args.cwd) : ctx.workspace;
  const timeoutMs = Math.min(Math.max(args.timeoutMs ?? 120_000, 1000), 3_600_000);
  const result = await runProcess(cmd, cmdArgs, { cwd, timeoutMs, signal: ctx.signal, onOutput: ctx.onOutput });
  const stdout = cap(result.stdout);
  const stderr = cap(result.stderr);
  const parts: string[] = [];
  if (stdout.text) parts.push(stdout.text);
  if (stderr.text) parts.push(`[stderr]\n${stderr.text}`);
  if (result.timedOut) parts.push(`[timed out after ${timeoutMs} ms]`);
  else parts.push(`[exit ${result.code ?? "?"}]`);
  return { ok: result.code === 0 && !result.timedOut, content: parts.join("\n"), classification };
}
