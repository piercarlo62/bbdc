import { spawn, type ChildProcess } from "node:child_process";
import type { Logger } from "../../logger.js";
import { killProcessTree } from "../tools/process.js";

export interface Transport {
  request(method: string, params: unknown, timeoutMs: number, signal?: AbortSignal): Promise<unknown>;
  notify(method: string, params: unknown): void;
  close(): Promise<void>;
}

export interface Pending {
  resolve: (value: unknown) => void;
  reject: (error: Error) => void;
  timer: NodeJS.Timeout;
}

function timeoutSignal(timeoutMs: number, signal?: AbortSignal): { signal: AbortSignal; cleanup: () => void } {
  if (!signal) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    return { signal: controller.signal, cleanup: () => clearTimeout(timer) };
  }
  const controller = new AbortController();
  const onAbort = () => controller.abort();
  if (signal.aborted) controller.abort();
  else signal.addEventListener("abort", onAbort, { once: true });
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  return {
    signal: controller.signal,
    cleanup: () => {
      clearTimeout(timer);
      signal.removeEventListener("abort", onAbort);
    },
  };
}

interface JsonRpcError {
  code: number;
  message: string;
}

function isRpcError(value: unknown): value is JsonRpcError {
  return !!value && typeof value === "object" && "code" in value && "message" in value;
}

/** MCP stdio transport: newline-delimited JSON-RPC over a child's stdin/stdout. */
export class StdioTransport implements Transport {
  private child: ChildProcess | null = null;
  private buffer = "";
  private nextId = 1;
  private pending = new Map<number, Pending>();
  private closed = false;

  constructor(
    private spec: { command: string; args: string[]; env?: Record<string, string>; cwd?: string },
    private logger: Logger,
  ) {}

  async start(): Promise<void> {
    // On Windows a bare `npx`/`node` shim cannot be spawned without a shell (`spawn npx` → ENOENT).
    const isWindows = process.platform === "win32";
    const child = spawn(this.spec.command, this.spec.args ?? [], {
      cwd: this.spec.cwd,
      env: this.spec.env ? { ...process.env, ...this.spec.env } : process.env,
      windowsHide: true,
      shell: isWindows,
      stdio: ["pipe", "pipe", "pipe"],
    });
    this.child = child;
    child.stdout?.setEncoding("utf8");
    child.stdout?.on("data", (data: string) => this.onData(data));
    child.stderr?.setEncoding("utf8");
    child.stderr?.on("data", (data: string) => this.logger.raw(data, "warn"));
    child.on("error", (err) => this.failAll(new Error(`mcp stdio failed: ${err.message}`)));
    child.on("exit", () => this.failAll(new Error("mcp server exited")));
    await new Promise<void>((resolve, reject) => {
      child.once("spawn", () => resolve());
      child.once("error", (err) => reject(err));
    });
  }

  private onData(data: string): void {
    this.buffer += data;
    let index: number;
    while ((index = this.buffer.indexOf("\n")) >= 0) {
      const line = this.buffer.slice(0, index).trim();
      this.buffer = this.buffer.slice(index + 1);
      if (!line) continue;
      let message: Record<string, unknown>;
      try {
        message = JSON.parse(line) as Record<string, unknown>;
      } catch {
        continue;
      }
      if (message.id !== undefined && (message.result !== undefined || message.error !== undefined)) {
        this.settle(message);
      }
    }
  }

  private settle(message: Record<string, unknown>): void {
    const pending = this.pending.get(message.id as number);
    if (!pending) return;
    this.pending.delete(message.id as number);
    clearTimeout(pending.timer);
    if (isRpcError(message.error)) pending.reject(new Error(message.error.message));
    else pending.resolve(message.result);
  }

  private failAll(error: Error): void {
    for (const pending of this.pending.values()) {
      clearTimeout(pending.timer);
      pending.reject(error);
    }
    this.pending.clear();
  }

  request(method: string, params: unknown, timeoutMs: number, signal?: AbortSignal): Promise<unknown> {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`mcp ${method} timed out after ${timeoutMs} ms`));
      }, timeoutMs);
      this.pending.set(id, { resolve, reject, timer });
      if (signal) {
        signal.addEventListener(
          "abort",
          () => {
            if (this.pending.delete(id)) {
              clearTimeout(timer);
              reject(new Error("cancelled"));
            }
            this.notify("notifications/cancelled", { requestId: id, reason: "stopped by the user" });
          },
          { once: true },
        );
      }
      try {
        this.send({ jsonrpc: "2.0", id, method, params });
      } catch (e) {
        this.pending.delete(id);
        clearTimeout(timer);
        reject(e instanceof Error ? e : new Error(String(e)));
      }
    });
  }

  notify(method: string, params: unknown): void {
    try {
      this.send({ jsonrpc: "2.0", method, params });
    } catch {
      /* a closing transport drops notifications */
    }
  }

  private send(message: Record<string, unknown>): void {
    if (this.closed || !this.child || !this.child.stdin || this.child.stdin.destroyed) {
      throw new Error("mcp transport is closed");
    }
    this.child.stdin.write(JSON.stringify(message) + "\n");
  }

  async close(): Promise<void> {
    if (this.closed) return;
    this.closed = true;
    this.failAll(new Error("mcp transport closed"));
    const child = this.child;
    this.child = null;
    if (child && child.exitCode === null) {
      killProcessTree(child);
      await new Promise<void>((resolve) => {
        const timer = setTimeout(() => resolve(), 3000);
        child.once("exit", () => {
          clearTimeout(timer);
          resolve();
        });
      });
    }
  }
}

function parseSseJson(text: string): unknown {
  for (const line of text.split(/\r?\n/)) {
    if (!line.startsWith("data:")) continue;
    const data = line.slice(5).trim();
    if (!data || data === "[DONE]") continue;
    try {
      return JSON.parse(data);
    } catch {
      /* not JSON */
    }
  }
  throw new Error("mcp http response carried no JSON");
}

/** MCP Streamable HTTP transport (protocol 2025-06-18). */
export class HttpTransport implements Transport {
  private sessionId: string | null = null;
  private nextId = 1;

  constructor(
    private url: string,
    private headers: Record<string, string>,
    private logger: Logger,
  ) {}

  request(method: string, params: unknown, timeoutMs: number, signal?: AbortSignal): Promise<unknown> {
    const { signal: merged, cleanup } = timeoutSignal(timeoutMs, signal);
    const id = this.nextId++;
    const headers: Record<string, string> = {
      ...this.headers,
      "Content-Type": "application/json",
      Accept: "application/json, text/event-stream",
    };
    if (this.sessionId) headers["Mcp-Session-Id"] = this.sessionId;
    return fetch(this.url, {
      method: "POST",
      headers,
      body: JSON.stringify({ jsonrpc: "2.0", id, method, params }),
      signal: merged,
    })
      .then(async (res) => {
        const sid = res.headers.get("mcp-session-id");
        if (sid) this.sessionId = sid;
        const text = await res.text();
        if (!res.ok) throw new Error(`mcp http ${res.status}: ${text.slice(0, 200)}`);
        const contentType = res.headers.get("content-type") ?? "";
        const payload = contentType.includes("text/event-stream") ? parseSseJson(text) : JSON.parse(text);
        if (isRpcError((payload as Record<string, unknown>).error)) {
          throw new Error(((payload as Record<string, unknown>).error as JsonRpcError).message);
        }
        return (payload as Record<string, unknown>).result;
      })
      .catch((e) => {
        if (e instanceof Error && /aborted|timed out/i.test(e.message)) {
          throw new Error(`mcp ${method} timed out after ${timeoutMs} ms`);
        }
        throw e;
      })
      .finally(cleanup);
  }

  notify(method: string, params: unknown): void {
    const headers: Record<string, string> = {
      ...this.headers,
      "Content-Type": "application/json",
      Accept: "application/json, text/event-stream",
    };
    if (this.sessionId) headers["Mcp-Session-Id"] = this.sessionId;
    fetch(this.url, {
      method: "POST",
      headers,
      body: JSON.stringify({ jsonrpc: "2.0", method, params }),
    }).catch((e) => this.logger.warn(`mcp notify ${method} failed: ${e instanceof Error ? e.message : String(e)}`));
  }

  async close(): Promise<void> {
    if (!this.sessionId) return;
    try {
      await fetch(this.url, {
        method: "DELETE",
        headers: { ...this.headers, "Mcp-Session-Id": this.sessionId },
      });
    } catch {
      /* the session is gone */
    }
    this.sessionId = null;
  }
}
