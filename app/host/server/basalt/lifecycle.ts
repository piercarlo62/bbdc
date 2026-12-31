import { spawn } from "node:child_process";
import http from "node:http";
import net from "node:net";
import path from "node:path";
import type { McvConfig, BasaltState } from "../types.js";
import { basaltBinary } from "../config.js";
import { writeBasaltConfig } from "./configWriter.js";
import { BasaltClient, sanitizeApiKey } from "./client.js";
import { ensureBasaltEnvironment } from "./environment.js";
import { runProcess } from "../agent/tools/process.js";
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
  return { running: false, loaded: false, loading: false, model: null, port: null, pid: null, health: null, lastError: null, stats: null };
}

/** What one server log line says about weight loading; null when it says nothing. */
export function serverLineLoading(text: string): boolean | null {
  const line = text.trim();
  if (!line) return null;
  if (/loading model weights/i.test(line)) return true;
  // "placed cuda0 19.1GiB 362.3s" / "placed gpu0 8.5GiB". A "placed ram …" shard is not the end.
  if (/(?:^|\s)placed\s+(?:cuda|gpu)\d*\s+[\d.]+\s*GiB\b/i.test(line)) return false;
  return null;
}

/** The prefill (prompt reading) figures of a request, as printed while it reads ("s1 read pp=71680/326530 15133t/s 6s"). */
export function serverPrefillStats(
  text: string,
): { promptTokens: number; totalPromptTokens: number; tokensPerSec: number } | null {
  const match = /\bs1 read\s+pp=(\d+)\/(\d+)\s+([\d.]+)\s*t\/s\b/i.exec(text);
  if (!match) return null;
  const tokensPerSec = Number(match[3]);
  return {
    promptTokens: Number(match[1]),
    totalPromptTokens: Number(match[2]),
    tokensPerSec: Number.isFinite(tokensPerSec) ? tokensPerSec : 0,
  };
}

/** The numbers of a finished request, as printed by the server ("s1 done pp=76394/… tg=96 331.6t/s … ttft=0.5s …"). */
export function serverDoneStats(
  text: string,
): { promptTokens: number; generated: number; tps: number; ttftMs: number | null } | null {
  if (!/s1 done/i.test(text)) return null;
  const match = /\bpp=(\d+)(?:\/\d+c)?\b[^\n]*?\btg=(\d+)\s+([\d.]+)\s*t\/s\b/i.exec(text);
  if (!match) return null;
  const ttft = /\bttft=([\d.]+)\s*s\b/i.exec(text);
  return {
    promptTokens: Number(match[1]),
    generated: Number(match[2]),
    tps: Number(match[3]),
    ttftMs: ttft ? Math.round(Number(ttft[1]) * 1000) : null,
  };
}

/** Health checks that may fail in a row before the log says so (a busy server misses a few). */
const HEALTH_FAILS_BEFORE_WARNING = 3;

/** True when something accepts TCP connections on the port. */
export function portListening(host: string, port: number): Promise<boolean> {
  return new Promise((resolve) => {
    if (!port) return resolve(false);
    const socket = net.connect({ host, port });
    const done = (open: boolean) => {
      socket.destroy();
      resolve(open);
    };
    socket.setTimeout(1500, () => done(false));
    socket.once("connect", () => done(true));
    socket.once("error", () => done(false));
  });
}

/** True when a healthy Basalt answers on the port (a second window or an orphaned server). */
export function basaltOnPort(host: string, port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const request = http.get({ host, port, path: "/health", timeout: 2000 }, (response) => {
      response.resume();
      resolve(response.statusCode === 200);
    });
    request.once("timeout", () => {
      request.destroy();
      resolve(false);
    });
    request.once("error", () => resolve(false));
  });
}

/** The PID column of a `netstat -ano` line when it is the listener for this port. */
export function netstatListenerPid(line: string, port: number): number | null {
  const parts = line.trim().split(/\s+/);
  if (parts.length < 5) return null;
  if (!/^LISTENING$/i.test(parts[3])) return null;
  if (!parts[1].endsWith(`:${port}`)) return null;
  const pid = Number(parts[4]);
  return Number.isFinite(pid) ? pid : null;
}

async function portOwnerPid(port: number): Promise<number | null> {
  const listing = await runProcess("netstat", ["-ano", "-p", "tcp"], { timeoutMs: 10_000 });
  if (listing.code === 0) {
    const found = listing.stdout.split(/\r?\n/).map((line) => netstatListenerPid(line, port)).find((pid) => pid !== null);
    if (found) return found;
  }
  const query = await runProcess(
    "powershell",
    [
      "-NoProfile",
      "-NonInteractive",
      "-Command",
      `(Get-NetTCPConnection -LocalPort ${port} -State Listen -ErrorAction SilentlyContinue | Select-Object -First 1).OwningProcess`,
    ],
    { timeoutMs: 10_000 },
  );
  const pid = Number(query.stdout.trim());
  return Number.isFinite(pid) && pid > 0 ? pid : null;
}

/**
 * Stop a Basalt server that is still listening on a port, together with its child processes, and
 * wait for the port to come free. A leftover from an earlier app must not be reused or linger.
 */
export async function stopBasaltServer(port: number): Promise<{ ok: boolean; error?: string }> {
  const pid = await portOwnerPid(port);
  if (!pid) return { ok: false, error: "no process owns the port" };
  const kill = await runProcess("taskkill", ["/PID", String(pid), "/T", "/F"], { timeoutMs: 15_000 });
  if (kill.code !== 0) {
    return { ok: false, error: (kill.stderr.trim() || `taskkill exited ${kill.code ?? "?"}`).slice(-200) };
  }
  for (let attempt = 0; attempt < 30; attempt += 1) {
    if (!(await portListening("127.0.0.1", port))) return { ok: true };
    await sleep(1000);
  }
  return { ok: false, error: "the port is still listening after the kill" };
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
  /** The server said it is reading weights (its own progress lines). */
  private serverLoading = false;
  /** One load at a time: a second request joins the first instead of racing the server. */
  private loadInFlight: Promise<{ ok: boolean; error?: string }> | null = null;
  /** Missed health checks in a row, so one slow answer is not announced as a dead server. */
  private healthFailures = 0;
  /** Prompt-reading speed of the request in flight, from the server's "s1 read" lines. */
  private lastPrefillTps: number | null = null;
  /** Bounded recovery when the server dies on its own (a crash, not a requested stop). */
  private crashRestarts = 0;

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

/**
 * The server prints its own progress while the weights are read. Following those lines
 * keeps us from declaring a load failed when the server is merely busy streaming GiB.
 */
  private handleServerLine(line: string, level: "info" | "warn"): void {
    const text = line.trim();
    if (text) this.logger.raw(text, level);
    // Prefill readings arrive while the prompt is read; keep the last one for the finished request.
    const prefill = serverPrefillStats(text);
    if (prefill) this.lastPrefillTps = prefill.tokensPerSec;
    // The engine's own watchdog: say so in the UI instead of leaving it only in the log.
    if (/engine did not report READY within/i.test(text)) {
      this.patch({ lastError: text.slice(0, 200) });
    }
    const done = serverDoneStats(text);
    if (done) {
      this.patch({ stats: { ...done, prefillTps: this.lastPrefillTps, at: Date.now() } });
      return;
    }
    const loading = serverLineLoading(text);
    if (loading === null) return;
    this.serverLoading = loading;
    this.patch({ loading });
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
    const host = this.config.server.host || "127.0.0.1";
    let port = options.port ?? this.config.server.port ?? 0;

    // A Basalt left listening on the configured port belongs to an app that went away; reuse would
    // leave the new app talking to a stuck or stale server. Stop it and start ours fresh instead.
    // Anything else on the port (not a Basalt) means simply moving aside.
    if (!options.port && port > 0 && (await portListening(host, port))) {
      if (await basaltOnPort(host, port)) {
        this.logger.info(`a leftover Basalt server is on ${host}:${port}; stopping it before starting ours`);
        const stopped = await stopBasaltServer(port);
        if (!stopped.ok) this.logger.warn(`could not stop the leftover server: ${stopped.error ?? "unknown"}`);
      }
      if (await portListening(host, port)) {
        const taken = port;
        port = await freePort();
        this.logger.warn(`port ${taken} is still in use; switching to ${port}`);
      }
    }

    // Keep the chosen port for later starts, including when this attempt replaced a taken one.
    if (port !== this.config.server.port) {
      this.config = { ...this.config, server: { ...this.config.server, port } };
    }

    const written = writeBasaltConfig({ ...this.config, server: { ...this.config.server, port } });
    if (written.error) {
      this.patch({ lastError: written.error });
      return { ok: false, error: written.error };
    }
    this.logger.info(`Wrote ${written.path} (port ${port})`);
    this.patch({ running: false, loaded: false, loading: false, stats: null, model: null, port, pid: null, lastError: null });

    // Basalt refuses to load when its Python environment does not match its lockfile; repair it here
    // so an install or update is self-contained and the user never has to run uv by hand.
    const environment = await ensureBasaltEnvironment(this.config.basaltRoot, this.logger);
    if (!environment.ok) {
      this.patch({ lastError: environment.error });
      return { ok: false, error: environment.error };
    }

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
      for (const line of buf.toString("utf8").split(/\r?\n/)) this.handleServerLine(line, "info");
    });
    let stderrTail = "";
    child.stderr?.on("data", (buf: Buffer) => {
      const text = buf.toString("utf8");
      stderrTail = (stderrTail + text).slice(-2000);
      for (const line of text.split(/\r?\n/)) this.handleServerLine(line, "warn");
    });
    child.on("exit", (code, signal) => {
      this.logger.warn(`basalt exited code=${code} signal=${signal}`);
      this.child = null;
      this.client = null;
      this.serverLoading = false;
      this.stopPoll();
      if (this.state.running && !this.stopping) {
        const detail = stderrTail.trim().split(/\r?\n/).filter(Boolean).at(-1);
        this.patch({ running: false, loaded: false, loading: false, health: null, stats: null, lastError: detail ?? `exited (${code ?? signal})` });
        // The server died on its own (a crash): bring it and the selected model back.
        void this.recoverAfterCrash();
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
    await this.loadSelectedModels(options);
    return { ok: true };
  }

  private async loadSelectedModels(options: StartOptions): Promise<void> {
    if (options.load === false) return;
    const selected = this.config.models.filter((m) => m.selected !== false);
    const targets = selected.length > 0 ? selected : this.config.models.slice(0, 1);
    if (targets.length) this.patch({ loading: true });
    for (const model of targets) {
      const alias = model.alias || model.model;
      const loaded = await this.load(alias, options.timeoutMs ?? 600_000);
      if (!loaded.ok && this.serverLoading) {
        this.logger.info(`load ${alias}: the server is still reading the weights`);
      } else if (!loaded.ok) {
        this.logger.warn(`load ${alias} failed: ${loaded.error ?? "unknown"}`);
      }
    }
    this.patch({ loading: false });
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
      const loaded = health.loaded === true;
      const wasFailing = this.healthFailures >= HEALTH_FAILS_BEFORE_WARNING;
      this.healthFailures = 0;
      if (wasFailing) this.logger.info("the Basalt server answers again");
      this.patch({
        health,
        loaded,
        loading: loaded ? false : this.serverLoading,
        model: (health.model as string) ?? this.state.model,
      });
    } catch (e) {
      // One slow answer is not a dead server; only say so once the failures pile up, and stay quiet
      // while the server keeps missing the deadline.
      this.healthFailures += 1;
      if (this.healthFailures === HEALTH_FAILS_BEFORE_WARNING) {
        this.logger.warn(
          `the Basalt server has not answered ${HEALTH_FAILS_BEFORE_WARNING} health checks in a row: ${e instanceof Error ? e.message : String(e)}`,
        );
      }
    }
    return this.state;
  }

  async load(model?: string, timeoutMs = 600_000): Promise<{ ok: boolean; error?: string }> {
    if (this.loadInFlight) {
      this.logger.info("a model load is already running; waiting for it");
      return this.loadInFlight;
    }
    if (!this.client) return { ok: false, error: "server is not running" };
    // The server already announced that it is reading weights: asking again makes the
    // control call fail while the machine is busy, which used to look like a failed load.
    if (this.serverLoading) {
      this.patch({ loading: true });
      return { ok: true };
    }
    const pending = this.doLoad(model, timeoutMs).finally(() => {
      this.loadInFlight = null;
    });
    this.loadInFlight = pending;
    return pending;
  }

  private async doLoad(model: string | undefined, timeoutMs: number): Promise<{ ok: boolean; error?: string }> {
    this.patch({ loading: true, lastError: null });
    try {
      const body = (await this.withTimeout(this.client!.control("load", model, timeoutMs), timeoutMs)) as Record<string, unknown>;
      this.patch({ loaded: true, loading: false, model: (body.model as string) ?? model ?? this.state.model });
      // The weights are in memory: the crash-recovery budget starts over.
      this.crashRestarts = 0;
      return { ok: true };
    } catch (e) {
      const error = e instanceof Error ? e.message : String(e);
      // A shared (adopted) server may be answering someone else's request already; that is not a
      // failed load, and retrying only adds noise while the sidebar flickers.
      if (/model_busy/i.test(error)) {
        this.logger.info("a request is already running on the shared Basalt server; leaving it as it is");
        this.patch({ loading: false });
        return { ok: true };
      }
      if (this.serverLoading) {
        // The weights are still being read; the failed call does not mean the load failed.
        this.logger.warn(`load ${model ?? ""} was interrupted while the server is still reading weights`);
        this.patch({ loading: true });
        return { ok: false, error };
      }
      this.patch({ lastError: error, loading: false });
      return { ok: false, error };
    }
  }

  async unload(): Promise<{ ok: boolean; error?: string }> {
    if (!this.client) return { ok: false, error: "server is not running" };
    this.serverLoading = false;
    try {
      await this.client.control("unload");
      this.patch({ loaded: false, loading: false, stats: null, model: null });
      return { ok: true };
    } catch (e) {
      return { ok: false, error: e instanceof Error ? e.message : String(e) };
    }
  }

  private async recoverAfterCrash(): Promise<void> {
    // A real load takes ~7 minutes here, so the budget is counted in crashes, not minutes:
    // a successful load puts it back to zero.
    if (this.crashRestarts >= 3) {
      this.logger.error("Basalt crashed again after three automatic restarts; leaving it stopped so you can look at the logs");
      return;
    }
    this.crashRestarts += 1;
    this.logger.warn(`Basalt stopped unexpectedly; restarting it (${this.crashRestarts}/3)`);
    try {
      const result = await this.start();
      if (!result.ok) this.logger.error(`recovery failed: ${result.error ?? "unknown"}`);
    } catch (e) {
      this.logger.error(`recovery failed: ${e instanceof Error ? e.message : String(e)}`);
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
    this.serverLoading = false;
    const child = this.child;
    this.child = null;
    const client = this.client;
    this.client = null;
    const wasLoaded = this.state.loaded;
    this.patch({ running: false, loaded: false, loading: false, stats: null, model: null, pid: null, health: null });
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
