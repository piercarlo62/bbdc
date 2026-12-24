import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import { dataDir, ensureDir } from "../paths.js";
import type { Logger } from "../logger.js";
import { findHf } from "./download.js";

export type DownloadState = "running" | "interrupted" | "done";

export interface DownloadEntry {
  id: string;
  pack: string;
  dir: string;
  pid: number | null;
  state: DownloadState;
  log: string;
  logTail: string;
  error: string | null;
  updated: number;
}

interface StoredEntry {
  id: string;
  pack: string;
  dir: string;
  pid: number | null;
  state: DownloadState;
  log: string;
  error: string | null;
  updated: number;
}

function pidAlive(pid: number | null): boolean {
  if (!pid) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

function hasPartial(dir: string): boolean {
  try {
    return fs.readdirSync(dir).some((name) => name.endsWith(".incomplete"));
  } catch {
    return false;
  }
}

function readLogTail(file: string, lines = 40): string {
  try {
    const text = fs.readFileSync(file, "utf8");
    return text.split(/\r?\n/).slice(-lines).join("\n");
  } catch {
    return "";
  }
}

/**
 * Downloads are detached from the host and resumable: `hf download` keeps its
 * partial files, so an interrupted download continues where it stopped.
 */
export class Downloads {
  private file: string;
  private entries = new Map<string, StoredEntry>();
  private timer: NodeJS.Timeout | null = null;
  /** Notified whenever the persisted list changes, so the UI can refresh. */
  onChange: (() => void) | null = null;

  constructor(
    private logger: Logger,
    dir?: string,
  ) {
    const target = dir ?? dataDir();
    this.file = path.join(target, "downloads.json");
    this.load();
  }

  list(): DownloadEntry[] {
    return [...this.entries.values()]
      .sort((a, b) => b.updated - a.updated)
      .map((entry) => ({ ...entry, logTail: readLogTail(entry.log) }));
  }

  get(id: string): DownloadEntry | null {
    const entry = this.entries.get(id);
    return entry ? { ...entry, logTail: readLogTail(entry.log) } : null;
  }

  async start(id: string, pack: string, dir: string): Promise<{ ok: boolean; error?: string }> {
    const hf = findHf();
    if (!hf) return { ok: false, error: "hf (Hugging Face CLI) was not found on PATH" };
    const existing = this.entries.get(id);
    if (existing?.state === "running" && pidAlive(existing.pid)) {
      return { ok: false, error: "already running" };
    }
    ensureDir(dir);
    const logDir = ensureDir(path.join(path.dirname(this.file), "downloads"));
    const log = path.join(logDir, `${id.replace(/[^A-Za-z0-9_-]/g, "_")}.log`);
    fs.appendFileSync(log, `\n=== ${new Date().toISOString()} resume ${pack} ===\n`);

    const out = fs.openSync(log, "a");
    const child = spawn(hf, ["download", pack, "--include", "*.basalt", "--local-dir", dir], {
      cwd: dir,
      detached: true,
      windowsHide: true,
      stdio: ["ignore", out, out],
    });
    fs.closeSync(out);
    child.unref();
    this.entries.set(id, {
      id,
      pack,
      dir,
      pid: child.pid ?? null,
      state: "running",
      log,
      error: null,
      updated: Date.now(),
    });
    this.save();
    this.logger.info(`download ${id} started (pid ${child.pid ?? "?"})`);
    return { ok: true };
  }

  async resume(id: string): Promise<{ ok: boolean; error?: string }> {
    const entry = this.entries.get(id);
    if (!entry) return { ok: false, error: "no such download" };
    return this.start(id, entry.pack, entry.dir);
  }

  startMonitoring(intervalMs = 2000): void {
    if (this.timer) return;
    this.timer = setInterval(() => this.check(), intervalMs);
    if (typeof this.timer.unref === "function") this.timer.unref();
    this.check();
  }

  stopMonitoring(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  private check(): void {
    let changed = false;
    for (const entry of this.entries.values()) {
      if (entry.state !== "running") continue;
      if (pidAlive(entry.pid)) continue;
      entry.state = hasPartial(entry.dir) ? "interrupted" : "done";
      entry.updated = Date.now();
      entry.error = entry.state === "done" ? null : "download interrupted — resume to continue";
      changed = true;
      this.logger.info(`download ${entry.id}: ${entry.state}`);
    }
    if (changed) this.save();
  }

  private save(): void {
    try {
      fs.writeFileSync(this.file, JSON.stringify([...this.entries.values()], null, 2), "utf8");
    } catch {
      /* the state file is a convenience */
    }
    this.onChange?.();
  }

  private load(): void {
    try {
      const raw = JSON.parse(fs.readFileSync(this.file, "utf8")) as StoredEntry[];
      for (const entry of raw) {
        if (entry && typeof entry.id === "string") this.entries.set(entry.id, { ...entry, state: entry.state ?? "interrupted" });
      }
    } catch {
      /* no downloads yet */
    }
    // A running entry whose process is gone is interrupted, not running.
    for (const entry of this.entries.values()) {
      if (entry.state === "running" && !pidAlive(entry.pid)) {
        entry.state = hasPartial(entry.dir) ? "interrupted" : "done";
      }
    }
  }
}
