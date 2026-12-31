import fs from "node:fs";
import path from "node:path";
import { dataDir, ensureDir } from "../paths.js";
import type { Logger } from "../logger.js";
import { repoIdFromPack } from "./download.js";
import { fetchPack, packBytesOnDisk } from "./fetch.js";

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
  /** Bytes written so far (including partial files), measured above the folder's baseline. */
  bytes: number;
  /** Size the pack advertises, when known — used for percent and ETA. */
  totalBytes?: number | null;
  /** Size of the models folder before this download, so other models are not counted. */
  baselineBytes?: number;
  rateBytesPerSec: number | null;
  /** How many times this download was started; retries stop at MAX_ATTEMPTS. */
  attempts: number;
  /** True while the in-process fetch task holds this entry. */
  taskRunning?: boolean;
  /** Increments on every start; a stale run may not finish the entry. */
  runToken?: number;
}

/** A flaky connection is retried a few times before the row asks for a manual resume. */
const MAX_ATTEMPTS = 3;

interface StoredEntry {
  id: string;
  pack: string;
  dir: string;
  pid: number | null;
  state: DownloadState;
  log: string;
  error: string | null;
  updated: number;
  bytes?: number;
  baselineBytes?: number;
  rateBytesPerSec?: number | null;
  attempts?: number;
  runToken?: number;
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

/** Everything the download has written so far, including `.incomplete` partials. */
export function dirBytes(dir: string): number {
  let total = 0;
  const walk = (folder: string, depth: number): void => {
    if (depth < 0) return;
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(folder, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      const full = path.join(folder, entry.name);
      if (entry.isDirectory()) walk(full, depth - 1);
      else if (entry.isFile()) {
        try {
          total += fs.statSync(full).size;
        } catch {
          /* gone */
        }
      }
    }
  };
  walk(dir, 4);
  return total;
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
  private entries = new Map<string, Omit<DownloadEntry, "logTail">>();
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
    const existing = this.entries.get(id);
    if (existing?.taskRunning) return { ok: false, error: "already running" };
    // Catalog entries may hold a page URL; the fetcher wants `namespace/repo`.
    const repoId = repoIdFromPack(pack);
    ensureDir(dir);
    const logDir = ensureDir(path.join(path.dirname(this.file), "downloads"));
    const log = path.join(logDir, `${id.replace(/[^A-Za-z0-9_-]/g, "_")}.log`);
    fs.appendFileSync(log, `\n=== ${new Date().toISOString()} resume ${repoId} ===\n`);
    const attempts = Math.min((existing?.attempts ?? 0) + 1, MAX_ATTEMPTS);
    this.entries.set(id, {
      id,
      pack: repoId,
      dir,
      pid: null,
      state: "running",
      log,
      bytes: 0,
      rateBytesPerSec: null,
      attempts,
      taskRunning: true,
      error: null,
      updated: Date.now(),
    });
    this.save();
    this.logger.info(`download ${id} started (${repoId}, attempt ${attempts}/${MAX_ATTEMPTS})`);
    const token = (existing?.runToken ?? 0) + 1;
    this.entries.get(id)!.runToken = token;
    void this.run(id, repoId, dir, token).catch((e) =>
      this.finish(id, false, e instanceof Error ? e.message : String(e), token),
    );
    return { ok: true };
  }

  /** Downloads with HTTP Range resumes; retries the whole pack a few times before giving up. */
  private async run(id: string, repoId: string, dir: string, token: number): Promise<void> {
    let lastError = "";
    for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt += 1) {
      const entry = this.entries.get(id);
      if (!entry || entry.state !== "running" || entry.runToken !== token) return;
      const result = await fetchPack({
        repoId,
        destDir: dir,
        onBytes: (written) => {
          const current = this.entries.get(id);
          if (!current || current.state !== "running" || current.runToken !== token) return;
          const previous = current.bytes;
          current.bytes = written;
          const seconds = Math.max(0.5, (Date.now() - current.updated) / 1000);
          current.rateBytesPerSec = written > previous ? Math.round((written - previous) / seconds) : null;
          current.updated = Date.now();
          this.save();
        },
      });
      if (result.ok) {
        const currentBefore = this.entries.get(id);
        if (currentBefore) currentBefore.totalBytes = result.totalBytes ?? currentBefore.totalBytes ?? null;
        // Verify against the advertised size before calling it finished: a closed
        // stream must not leave a short file reported as complete.
        const expected = currentBefore?.totalBytes ?? null;
        const onDisk = await packBytesOnDisk(dir, repoId).catch(() => 0);
        const currentEntry = this.entries.get(id);
        if (currentEntry) currentEntry.bytes = Math.max(currentEntry.bytes, onDisk);
        if (expected && onDisk < expected * 0.999) {
          lastError = `incomplete: ${Math.round(onDisk / 1_048_576)} MB of ${Math.round(expected / 1_048_576)} MB`;
          this.logger.warn(`download ${id}: ${lastError} (attempt ${attempt}/${MAX_ATTEMPTS})`);
          continue;
        }
        this.finish(id, true, null, token);
        return;
      }
      lastError = result.error ?? "transfer failed";
      const entryNow = this.entries.get(id);
      if (entryNow) entryNow.totalBytes = result.totalBytes ?? entryNow.totalBytes ?? null;
      // Keep the progress honest even when the transfer stopped mid-file.
      const onDisk = await packBytesOnDisk(dir, repoId).catch(() => 0);
      const current = this.entries.get(id);
      if (current && current.state === "running") current.bytes = Math.max(current.bytes, onDisk);
      this.logger.warn(`download ${id}: ${lastError} (attempt ${attempt}/${MAX_ATTEMPTS})`);
      if (attempt < MAX_ATTEMPTS && this.entries.get(id)?.state === "running") {
        await new Promise((resolve) => setTimeout(resolve, 3000));
      }
    }
    this.finish(id, false, lastError, token);
  }

  private finish(id: string, ok: boolean, error: string | null, token?: number): void {
    const entry = this.entries.get(id);
    if (!entry) return;
    if (token !== undefined && entry.runToken !== token) return; // a newer run owns the entry
    entry.taskRunning = false;
    entry.updated = Date.now();
    if (ok) {
      // The pack is complete and sits in the models folder: it belongs to the model list now,
      // not to a Downloads row that would otherwise stay on screen forever.
      this.entries.delete(id);
      this.save();
      this.logger.info(`download ${id}: done`);
      return;
    }
    entry.state = "interrupted";
    entry.error = error ?? "download interrupted â€” resume to continue";
    this.save();
    this.logger.warn(`download ${id}: ${entry.state} (${entry.error})`);
  }

  /** Forget a finished or abandoned row (the files stay where they are). */
  remove(id: string): void {
    if (!this.entries.has(id)) return;
    this.entries.delete(id);
    this.save();
    this.logger.info(`download ${id}: removed from the list`);
  }

  async resume(id: string): Promise<{ ok: boolean; error?: string }> {
    const entry = this.entries.get(id);
    if (!entry) return { ok: false, error: "no such download" };
    entry.attempts = 0; // a manual resume starts the retry budget again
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
    const now = Date.now();
    for (const entry of this.entries.values()) {
      // In-process downloads report their own state; only legacy detached runs are polled.
      if (entry.pid === null) continue;
      if (entry.state !== "running") continue;
      if (pidAlive(entry.pid)) continue;
      const partial = hasPartial(entry.dir);
      entry.state = partial || entry.bytes > 0 ? "interrupted" : "done";
      entry.updated = now;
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
        // A finished row has nothing left to resume; the pack itself is what remains.
        if (entry?.state === "done") continue;
        if (entry && typeof entry.id === "string") {
          this.entries.set(entry.id, {
            ...entry,
            state: entry.state ?? "interrupted",
            // A fresh host owns no download tasks.
            taskRunning: false,
            bytes: Number.isFinite(entry.bytes) ? (entry.bytes as number) : dirBytes(entry.dir),
            baselineBytes: entry.baselineBytes ?? dirBytes(entry.dir),
            attempts: entry.attempts ?? 1,
            rateBytesPerSec: null,
          });
        }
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
