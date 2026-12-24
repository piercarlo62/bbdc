import { spawn } from "node:child_process";
import net from "node:net";
import path from "node:path";
import type { McvConfig, BasaltState } from "../types.js";
import { basaltBinary } from "../config.js";
import { writeBasaltConfig } from "./configWriter.js";
import { BasaltClient, sanitizeApiKey } from "./client.js";
import type { Logger } from "../logger.js";

type Listener = (state: BasaltState) => void;

export interface StartOptions {
  /** Load the first configured model after the server answers. Default true. */
  load?: boolean;
  /** Override the port (0 picks a free one). */
  port?: number;
  timeoutMs?: number;
}

function emptyState(): BasaltState {
  return { running: false, loaded: false, model: null, port: null, pid: null, health: null, lastError: null };
}

export async function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on("error", reject);
    srv.listen(0, "127.0.0.1", () => {
      const addr = srv.address();
      const port = typeof addr === "object" && addr ? addr.port : 0;
      srv.close(() => resolve(port));
    });
  });
}

export class BasaltLifecycle {
  private state: BasaltState = emptyState();
  private child: ReturnType<typeof spawn> | null = null;
  private client: BasaltClient | null = null;
  private listeners = new Set<Listener>();
  private poll: NodeJS.Timeout | null = null;
  private stopping: Promise<void> | null = null;

  constructor(
    private config: McvConfig,
    private logger: Logger,
  ) {}

  setConfig(config: McvConfig): void {
    const wasRunning = this.state.running;
    this.config = config;
    if (wasRunning && this.client) {
      this.client = new BasaltClient(this.baseUrl() ?? "", sanitizeApiKey(config.server.apiKey), this.logger);
    }
  }

  subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    listener(this.state);
    return () => this.listeners.delete(listener);
  }

  getState(): BasaltState {
    return { ...this.state };
  }

  private emit(): void {
    const snapshot = this.getState();
    for (const listener of this.listeners) {
      try {
        listener(snapshot);
      } catch {
        /* listener errors are ignored */
      }
    }
  }

  private patch(partial: Partial<BasaltState>): void {
    this.state = { ...this.state, ...partial };
    this.emit();
  }

  baseUrl(): string | null {
    if (!this.state.running || !this.state.port) return null;
    return `http://${this.config.server.host || "127.0.0.1"}:${this.state.port}`;
  }

  getClient(): BasaltClient | null {
    return this.client;
  }

  async start(options: StartOptions = {}): Promise<{ ok: boolean; error?: string }> {
    if (this.child && this.child.exitCode === null) {
      this.logger.warn("Basalt is already running");
      return { ok: true };
    }
    const binary = basaltBinary(this.config.basaltRoot);
    if (!binary) {
      const error = `No basalt binary under ${this.config.basaltRoot}/bin`;
      this.patch({ lastError: error });
      return { ok: false, error };
    }
    const port = options.port ?? this.config.server.port ?? 0;

    const written = writeBasaltConfig({ ...this.config, server: { ...this.config.server, port } });
    if (written.error) {
      this.patch({ lastError: written.error });
      return { ok: false, error: written.error };
    }
    this.logger.info(`Wrote ${written.path} (port ${port})`);
    this.patch({ running: false, loaded: false, model: null, port, pid: null, lastError: null });

    const apiKey = sanitizeApiKey(this.config.server.apiKey);
    const args = ["serve", "--config", written.path, "--api-key", apiKey];
    this.logger.info(`spawn ${binary} ${args.filter((a) => !a.startsWith("mcv_")).join(" ")}`);
    const child = spawn(binary, args, {
      cwd: path.dirname(binary),
      detached: process.platform !== "win32",
      windowsHide: true,
      stdio: ["ignore", "pipe", "pipe"],
      env: { ...process.env },
    });
    this.child = child;

    child.stdout?.on("data", (buf: Buffer) => {
      for (const line of buf.toString("utf8").split(/\r?\n/)) this.logger.raw(line, "info");
    });
    child.stderr?.on("data", (buf: Buffer) => {
      for (const line of buf.toString("utf8").split(/\r?\n/)) this.logger.raw(line, "warn");
    });
    child.on("exit", (code, signal) => {
      this.logger.warn(`basalt exited code=${code} signal=${signal}`);
      this.child = null;
      this.client = null;
      this.stopPoll();
      if (this.state.running) {
        this.patch({ running: false, loaded: false, health: null, lastError: `exited (${code ?? signal})` });
      }
    });
    child.on("error", (err) => {
      this.logger.error(`basalt spawn failed: ${err.message}`);
      this.patch({ lastError: err.message });
    });

    const base = `http://${this.config.server.host || "127.0.0.1"}:${port}`;
    this.client = new BasaltClient(base, apiKey, this.logger);
    this.patch({ running: true, pid: child.pid ?? null, port });

    const healthTimeout = options.timeoutMs ?? 60_000;
    const up = await this.waitForHealth(healthTimeout);
    if (!up.ok) {
      await this.stop();
      return { ok: false, error: up.error };
    }
    this.startPoll();
    this.patch({ running: true });

    if (options.load !== false) {
      const selected = this.config.models.filter((m) => m.selected !== false);
      const targets = selected.length > 0 ? selected : this.config.models.slice(0, 1);
      for (const model of targets) {
        const alias = model.alias || model.model;
        const loaded = await this.load(alias, options.timeoutMs ?? 600_000);
        if (!loaded.ok) this.logger.warn(`load ${alias} failed: ${loaded.error ?? "unknown"}`);
      }
    }
    return { ok: true };
  }

  private async waitForHealth(timeoutMs: number): Promise<{ ok: boolean; error?: string }> {
    const deadline = Date.now() + timeoutMs;
    let last = "";
    while (Date.now() < deadline) {
      if (!this.child || this.child.exitCode !== null) {
        return { ok: false, error: last || "basalt exited before it became ready" };
      }
      const base = this.baseUrl();
      if (!base) return { ok: false, error: "no server port" };
      try {
        const res = await fetch(`${base}/health`, { signal: AbortSignal.timeout(3000) });
        if (res.ok) {
          const body = (await res.json()) as Record<string, unknown>;
          this.patch({ health: body, loaded: body.loaded === true, model: (body.model as string) ?? null });
          return { ok: true };
        }
        last = `health ${res.status}`;
      } catch (e) {
        last = e instanceof Error ? e.message : String(e);
      }
      await sleep(1000);
    }
    return { ok: false, error: `basalt did not become ready: ${last}` };
  }

  private startPoll(): void {
    this.stopPoll();
    this.poll = setInterval(() => {
      void this.refresh();
    }, 5000);
    if (typeof this.poll.unref === "function") this.poll.unref();
  }

  private stopPoll(): void {
    if (this.poll) {
      clearInterval(this.poll);
      this.poll = null;
    }
  }

  async refresh(): Promise<BasaltState> {
    if (!this.client || !this.state.running) return this.state;
    try {
      const health = (await this.client.health()) as Record<string, unknown>;
      this.patch({ health, loaded: health.loaded === true, model: (health.model as string) ?? this.state.model });
    } catch (e) {
      this.logger.warn(`health refresh failed: ${e instanceof Error ? e.message : String(e)}`);
    }
    return this.state;
  }

  async load(model?: string, timeoutMs = 600_000): Promise<{ ok: boolean; error?: string }> {
    if (!this.client) return { ok: false, error: "server is not running" };
    try {
      const body = (await this.withTimeout(this.client.control("load", model, timeoutMs), timeoutMs)) as Record<string, unknown>;
      this.patch({ loaded: true, model: (body.model as string) ?? model ?? this.state.model });
      return { ok: true };
    } catch (e) {
      const error = e instanceof Error ? e.message : String(e);
      this.patch({ lastError: error });
      return { ok: false, error };
    }
  }

  async unload(): Promise<{ ok: boolean; error?: string }> {
    if (!this.client) return { ok: false, error: "server is not running" };
    try {
      await this.client.control("unload");
      this.patch({ loaded: false, model: null });
      return { ok: true };
    } catch (e) {
      return { ok: false, error: e instanceof Error ? e.message : String(e) };
    }
  }

  async sleep(): Promise<{ ok: boolean; error?: string }> {
    return this.controlSimple("sleep", { loaded: false });
  }

  async wake(): Promise<{ ok: boolean; error?: string }> {
    return this.controlSimple("wake", { loaded: true });
  }

  private async controlSimple(
    kind: "sleep" | "wake",
    patch: Partial<BasaltState>,
  ): Promise<{ ok: boolean; error?: string }> {
    if (!this.client) return { ok: false, error: "server is not running" };
    try {
      await this.client.control(kind);
      this.patch(patch);
      return { ok: true };
    } catch (e) {
      return { ok: false, error: e instanceof Error ? e.message : String(e) };
    }
  }

  private withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), ms);
    return Promise.race([
      promise,
      new Promise<T>((_, reject) => {
        controller.signal.addEventListener("abort", () => reject(new Error(`timed out after ${ms} ms`)), { once: true });
      }),
    ]).finally(() => clearTimeout(timer));
  }

  async stop(): Promise<void> {
    if (this.stopping) return this.stopping;
    this.stopping = this.doStop().finally(() => {
      this.stopping = null;
    });
    return this.stopping;
  }

  private async doStop(): Promise<void> {
    this.stopPoll();
    const child = this.child;
    this.child = null;
    const client = this.client;
    this.client = null;
    const wasLoaded = this.state.loaded;
    this.patch({ running: false, loaded: false, model: null, pid: null, health: null });
    // Unload the model first so the server frees the weights before the process goes.
    if (client && wasLoaded) {
      try {
        await this.withTimeout(client.control("unload"), 20_000);
        this.logger.info("model unloaded before shutdown");
      } catch (e) {
        this.logger.warn(`unload before shutdown failed: ${e instanceof Error ? e.message : String(e)}`);
      }
    }
    if (!child || child.exitCode !== null) return;
    await this.killTree(child);
  }

  private killTree(child: ReturnType<typeof spawn>): Promise<void> {
    return new Promise((resolve) => {
      let done = false;
      const finish = () => {
        if (!done) {
          done = true;
          resolve();
        }
      };
      child.once("exit", finish);
      if (process.platform === "win32") {
        const killer = spawn("taskkill", ["/T", "/F", "/PID", String(child.pid)], { windowsHide: true });
        killer.on("error", () => {
          try {
            child.kill("SIGKILL");
          } catch {
            /* already gone */
          }
          finish();
        });
        killer.on("close", finish);
      } else {
        try {
          process.kill(-child.pid!, "SIGKILL");
        } catch {
          try {
            child.kill("SIGKILL");
          } catch {
            /* already gone */
          }
        }
        setTimeout(finish, 5000);
      }
    });
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
