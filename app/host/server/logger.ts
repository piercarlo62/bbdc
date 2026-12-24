import fs from "node:fs";
import path from "node:path";
import { ensureDir, logsDir } from "./paths.js";
import type { LogLine } from "./types.js";

type Listener = (line: LogLine) => void;

export class Logger {
  private lines: LogLine[] = [];
  private listeners = new Set<Listener>();
  private file: string | null;

  constructor(dir?: string) {
    const target = dir ?? dataLogsDir();
    this.file = path.join(target, "mcv.log");
    try {
      ensureDir(target);
      if (!fs.existsSync(this.file)) fs.writeFileSync(this.file, "", "utf8");
    } catch {
      this.file = null;
    }
  }

  log(level: LogLine["level"], text: string): void {
    const line: LogLine = { ts: Date.now(), level, text };
    this.lines.push(line);
    if (this.lines.length > 2000) this.lines.splice(0, this.lines.length - 2000);
    if (this.file) {
      try {
        fs.appendFileSync(this.file, `[${new Date(line.ts).toISOString()}] ${level.toUpperCase()} ${text}\n`, "utf8");
      } catch {
        /* logging must never break a turn */
      }
    }
    for (const listener of this.listeners) {
      try {
        listener(line);
      } catch {
        /* a dead listener is ignored */
      }
    }
  }

  info(text: string): void {
    this.log("info", text);
  }

  warn(text: string): void {
    this.log("warn", text);
  }

  error(text: string): void {
    this.log("error", text);
  }

  /** One line of a subprocess stream, classified loosely. */
  raw(line: string, level: LogLine["level"] = "info"): void {
    const text = line.replace(/\r?\n$/, "");
    if (!text) return;
    this.log(level, text);
  }

  tail(count = 200): LogLine[] {
    return this.lines.slice(-count);
  }

  subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }
}

function dataLogsDir(): string {
  return logsDir();
}

export const logger = new Logger();
