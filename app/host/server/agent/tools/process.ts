import { spawn, type ChildProcess } from "node:child_process";

export interface RunOptions {
  cwd?: string;
  timeoutMs?: number;
  signal?: AbortSignal;
  env?: Record<string, string>;
  input?: string;
  /** Kill the whole tree on timeout/abort (Windows taskkill /T, POSIX group). */
  tree?: boolean;
  /** Live chunks of output, so a long command shows progress instead of looking stuck. */
  onOutput?: (chunk: string, stream: "stdout" | "stderr") => void;
}

export interface RunResult {
  code: number | null;
  stdout: string;
  stderr: string;
  timedOut: boolean;
  signal: NodeJS.Signals | null;
}

export function killProcessTree(child: ChildProcess): void {
  killTree(child);
}

function killTree(child: ChildProcess): void {
  if (!child.pid) return;
  if (process.platform === "win32") {
    const killer = spawn("taskkill", ["/T", "/F", "/PID", String(child.pid)], { windowsHide: true });
    killer.on("error", () => {
      try {
        child.kill("SIGKILL");
      } catch {
        /* gone */
      }
    });
  } else {
    try {
      process.kill(-child.pid, "SIGKILL");
    } catch {
      try {
        child.kill("SIGKILL");
      } catch {
        /* gone */
      }
    }
  }
}

export function runProcess(command: string, args: string[], options: RunOptions = {}): Promise<RunResult> {
  return new Promise((resolve) => {
    const timeoutMs = Math.min(Math.max(options.timeoutMs ?? 120_000, 1000), 3_600_000);
    const child = spawn(command, args, {
      cwd: options.cwd,
      env: options.env ? { ...process.env, ...options.env } : process.env,
      windowsHide: true,
      stdio: ["pipe", "pipe", "pipe"],
    });
    let stdout = "";
    let stderr = "";
    let timedOut = false;
    let settled = false;
    let timer: NodeJS.Timeout | null = null;

    const done = (code: number | null, signal: NodeJS.Signals | null) => {
      if (settled) return;
      settled = true;
      if (timer) clearTimeout(timer);
      if (options.signal) options.signal.removeEventListener("abort", onAbort);
      resolve({ code, stdout, stderr, timedOut, signal });
    };

    const onAbort = () => {
      timedOut = true;
      killTree(child);
    };

    child.stdout?.on("data", (buf: Buffer) => {
      const text = buf.toString("utf8");
      stdout += text;
      options.onOutput?.(text, "stdout");
    });
    child.stderr?.on("data", (buf: Buffer) => {
      const text = buf.toString("utf8");
      stderr += text;
      options.onOutput?.(text, "stderr");
    });
    child.on("error", (err) => {
      stderr += `\n${err.message}\n`;
      done(null, null);
    });
    child.on("close", (code, signal) => done(code, signal));

    if (options.input !== undefined) {
      child.stdin?.write(options.input);
      child.stdin?.end();
    } else {
      child.stdin?.end();
    }

    timer = setTimeout(() => {
      timedOut = true;
      killTree(child);
    }, timeoutMs);

    if (options.signal) {
      if (options.signal.aborted) onAbort();
      else options.signal.addEventListener("abort", onAbort, { once: true });
    }
  });
}

/**
 * Keep the head and the tail of long output: the end usually holds the result, the diff tail or the
 * error, which is exactly what a later summary needs. The middle is what goes.
 */
export function cap(text: string, limit = 20_000): { text: string; capped: boolean } {
  if (text.length <= limit) return { text, capped: false };
  const head = Math.ceil(limit * 0.6);
  const tail = Math.floor(limit * 0.4);
  const omitted = text.length - head - tail;
  return {
    text: `${text.slice(0, head)}\n… [output truncated: ${omitted} characters omitted] …\n${text.slice(-tail)}`,
    capped: true,
  };
}
