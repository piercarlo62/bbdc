import fs from "node:fs";
import path from "node:path";
import type { Deliverable, DeliverableKind } from "../types.js";

const SKIP_DIR = /^(?:\.|node_modules$|__pycache__$|\$|AppData$|Application Data$|Cookies$|Local Settings$|My Documents$|NetHood$|PrintHood$|Recent$|SendTo$|Start Menu$|Templates$|Searches$|Links$|Saved Games$|Favorites$|Contacts$|3D Objects$)/i;
const MAX_FILES = 4000;
const MAX_TEXT = 200_000;
const MAX_TOTAL = 24_000_000;
const BUDGET_MS = 1500;
/** A file made or changed this long before the turn started still counts (clock rounding on some file systems). */
const START_SLACK_MS = 2000;

const TYPES: Record<string, string[]> = {
  html: ["html", "htm"],
  markdown: ["md", "markdown"],
  pdf: ["pdf"],
  csv: ["csv", "tsv"],
  image: ["png", "jpg", "jpeg", "gif", "webp", "svg", "bmp", "ico"],
  code: [
    "js", "mjs", "cjs", "ts", "tsx", "jsx", "py", "rs", "go", "java", "c", "h",
    "cpp", "cs", "sh", "ps1", "bat", "css", "json", "yaml", "yml", "toml", "xml",
    "sql", "rb", "php", "swift", "kt",
  ],
  text: ["txt", "log", "ini", "cfg"],
};

export function kindOfFile(file: string): DeliverableKind {
  const ext = path.extname(String(file)).slice(1).toLowerCase();
  for (const [type, list] of Object.entries(TYPES)) if (list.includes(ext)) return type as DeliverableKind;
  return "other";
}

const isTextual = (type: string): boolean => ["html", "markdown", "csv", "code", "text"].includes(type);

const linesOf = (text: string): string[] =>
  text === "" ? [] : text.replace(/\r\n/g, "\n").replace(/\n$/, "").split("\n");

/** Lines added and removed between two versions (a count of lines in one and not the other; order is not compared). */
export function lineDelta(before: string[], after: string[]): { added: number; removed: number } {
  const bag = new Map<string, number>();
  for (const line of before) bag.set(line, (bag.get(line) ?? 0) + 1);
  let added = 0;
  for (const line of after) {
    const n = bag.get(line) ?? 0;
    if (n > 0) bag.set(line, n - 1);
    else added += 1;
  }
  let removed = 0;
  for (const n of bag.values()) removed += n;
  return { added, removed };
}

interface Snapshot {
  size: number;
  mtimeMs: number;
  lines: string[] | null;
}

/**
 * What a turn made. A snapshot of the chat's folder is taken when the turn starts; a file the
 * file tools write is reported as soon as the tool is done, and a sweep at the end of the turn
 * finds files made some other way (a script, a build) by their modified or creation time.
 */
export class WorkspaceTracker {
  private root: string;
  private startedAt: number;
  private before = new Map<string, Snapshot>();
  private sent = new Map<string, string>();
  private exclude: string[];
  private bytes = 0;
  private snapshotting = false;
  private snapshotTruncated = false;

  constructor(root: string, exclude: string[] = []) {
    this.root = path.resolve(root);
    this.startedAt = Date.now();
    this.exclude = exclude
      .map((p) => path.resolve(p))
      .filter((p) => p !== this.root && this.isWithin(this.root, p));
  }

  private isWithin(parent: string, child: string): boolean {
    const rel = path.relative(parent, child);
    return rel === "" || (!rel.startsWith("..") && !path.isAbsolute(rel));
  }

  private excluded(full: string): boolean {
    return this.exclude.some((p) => this.isWithin(p, full));
  }

  private walk(fn: (full: string) => void): void {
    const t0 = Date.now();
    let count = 0;
    const walk = (dir: string): void => {
      let entries: fs.Dirent[];
      try {
        entries = fs.readdirSync(dir, { withFileTypes: true });
      } catch {
        return;
      }
      const dirs: string[] = [];
      for (const entry of entries) {
        if (count >= MAX_FILES || Date.now() - t0 > BUDGET_MS) {
          if (this.snapshotting) this.snapshotTruncated = true;
          return;
        }
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
          if (!SKIP_DIR.test(entry.name) && !this.excluded(full)) dirs.push(full);
        } else if (entry.isFile()) {
          count += 1;
          fn(full);
        }
      }
      for (const dir of dirs) walk(dir);
    };
    walk(this.root);
  }

  private read(full: string, size: number, type: string, force = false): string[] | null {
    if (!isTextual(type) || size > MAX_TEXT) return null;
    if (!force && this.bytes > MAX_TOTAL) return null;
    try {
      const buf = fs.readFileSync(full);
      if (buf.subarray(0, 2048).includes(0)) return null;
      this.bytes += buf.length;
      return linesOf(buf.toString("utf8"));
    } catch {
      return null;
    }
  }

  /** Remember what the folder holds now. */
  snapshot(): void {
    this.before.clear();
    this.bytes = 0;
    this.startedAt = Date.now();
    this.snapshotTruncated = false;
    this.snapshotting = true;
    this.walk((full) => {
      let stat: fs.Stats;
      try {
        stat = fs.statSync(full);
      } catch {
        return;
      }
      const rel = path.relative(this.root, full).split(path.sep).join("/");
      this.before.set(rel, { size: stat.size, mtimeMs: stat.mtimeMs, lines: this.read(full, stat.size, kindOfFile(rel)) });
    });
    this.snapshotting = false;
  }

  /** The deliverable for one path now, compared with the snapshot, or null when nothing changed. */
  check(rawPath: string): Deliverable | null {
    const full = path.resolve(this.root, String(rawPath ?? ""));
    const rel = path.relative(this.root, full).split(path.sep).join("/");
    if (!rel || rel.startsWith("..") || path.isAbsolute(rel)) return null;
    if (rel.split("/").some((seg) => SKIP_DIR.test(seg)) || this.excluded(path.dirname(full))) return null;
    let stat: fs.Stats;
    try {
      stat = fs.statSync(full);
    } catch {
      return null;
    }
    if (!stat.isFile()) return null;
    const old = this.before.get(rel);
    if (old && old.size === stat.size && old.mtimeMs === stat.mtimeMs) return null;
    const type = kindOfFile(rel);
    const lines = this.read(full, stat.size, type, true);
    let added = 0;
    let removed = 0;
    if (lines) {
      const delta = lineDelta(old?.lines ?? [], lines);
      added = delta.added;
      removed = delta.removed;
      if (old && !old.lines) {
        added = 0;
        removed = 0;
      }
    }
    const sig = `${stat.size}:${stat.mtimeMs}`;
    if (this.sent.get(rel) === sig) return null;
    this.sent.set(rel, sig);
    this.before.set(rel, { size: stat.size, mtimeMs: stat.mtimeMs, lines });
    return {
      path: rel,
      abs: full,
      name: path.basename(rel),
      kind: type,
      status: old ? "changed" : "created",
      size: stat.size,
      lines: lines ? lines.length : null,
      added,
      removed,
    };
  }

  /** Files the tools did not announce (a script wrote them): made or changed since the turn started. */
  sweep(): Deliverable[] {
    return this.sweepSince(this.startedAt);
  }

  /** Files made or changed since `ts` (used to backfill chats from before the tracker existed). */
  sweepSince(ts: number): Deliverable[] {
    const out: Deliverable[] = [];
    const since = ts - START_SLACK_MS;
    this.walk((full) => {
      let stat: fs.Stats;
      try {
        stat = fs.statSync(full);
      } catch {
        return;
      }
      const fresh = stat.mtimeMs >= since || (!this.snapshotTruncated && (stat.birthtimeMs || 0) >= since);
      if (!fresh) return;
      const rel = path.relative(this.root, full).split(path.sep).join("/");
      const deliverable = this.check(rel);
      if (deliverable) out.push(deliverable);
    });
    return out;
  }
}

export function mergeDeliverables(list: Deliverable[] | undefined, incoming: Deliverable[]): Deliverable[] {
  const out = [...(list ?? [])];
  for (const file of incoming) {
    const at = out.findIndex((f) => f.abs === file.abs);
    if (at < 0) {
      out.push(file);
      continue;
    }
    const old = out[at];
    out[at] = {
      ...file,
      status: old.status === "created" ? "created" : file.status,
      added: old.added + file.added,
      removed: old.removed + file.removed,
    };
  }
  return out;
}
