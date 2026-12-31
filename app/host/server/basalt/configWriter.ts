import fs from "node:fs";
import path from "node:path";
import { basaltConfigPath, ensureDir } from "../paths.js";
import { hasNgramTable } from "./ngram.js";
import type { McvConfig } from "../types.js";

export interface BasaltConfigFile {
  version: 2;
  server: {
    host: string;
    port: number;
    "max-running"?: number;
    "web-host"?: string;
    "web-port"?: number;
    "cors-origin"?: string;
  };
  models: Array<Record<string, unknown>>;
}

export function basaltConfigObject(cfg: McvConfig): BasaltConfigFile {
  const server: BasaltConfigFile["server"] = {
    host: cfg.server.host || "127.0.0.1",
    port: cfg.server.port || 8091,
  };
  if (cfg.server.maxRunning > 1) server["max-running"] = cfg.server.maxRunning;

  const models = cfg.models.map((m) => {
    const entry: Record<string, unknown> = {
      model: m.model,
      alias: m.alias || path.basename(m.model).replace(/\.[^.]+$/, ""),
    };
    if (m.gpu) entry.gpu = m.gpu;
    if (m.kv) entry.kv = m.kv;
    if (m.maxContext > 0) entry["max-context"] = m.maxContext;
    if (m.vision) entry.vision = m.vision;
    // N-gram models default to keeping their table in host RAM: on a slow disk the "direct" path
    // re-reads it while the engine warms up and the start can run out of time.
    const pleIo = m.pleIo || (hasNgramTable(m.model) ? "ram" : "");
    if (pleIo) entry["ple-io"] = pleIo;
    if (m.mmapExperts) entry["mmap-experts"] = true;
    return entry;
  });

  return { version: 2, server, models };
}

export function writeBasaltConfig(
  cfg: McvConfig,
  dir?: string,
): { path: string; error: string | null } {
  const target = dir ?? path.dirname(basaltConfigPath());
  try {
    ensureDir(target);
    const file = basaltConfigPath(target);
    const tmp = file + ".tmp";
    fs.writeFileSync(tmp, JSON.stringify(basaltConfigObject(cfg), null, 2), "utf8");
    fs.renameSync(tmp, file);
    return { path: file, error: null };
  } catch (e) {
    return { path: "", error: e instanceof Error ? e.message : String(e) };
  }
}
