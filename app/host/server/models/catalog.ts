import fs from "node:fs";
import path from "node:path";
import type { McvConfig, ModelCatalogEntry } from "../types.js";

interface RawCatalogEntry {
  id: string;
  name: string;
  type: string;
  maxContext: number;
  input: string[];
  maxGpus: number;
  expertsInRam: boolean;
  pack: string | null;
  /** The exact file names the repo publishes, when the catalog lists them. */
  packs?: string[];
  guide: string | null;
  /** Recommended KV modes and context size for this model. */
  recommend?: { kv?: string[]; context?: number };
}

/** The published pack file for a catalog id, when it differs from the id. */
const PACK_FILES: Record<string, string> = {
  "Qwen3.8-Flash-Next": "Qwen3.8-FN-NVFP4-DQ6_K",
  "DeepSeek-V4.1-Flash": "DeepSeek-V4.1-Flash-1017-UD-IQ1_M",
  "Qwen4-35B-A3B": "Qwen4-35B-A3B-NVFP4",
  "Qwen3.6-35B-A3B": "Qwen3.6-35B-A3B-NVFP4",
  "Hy4-flash": "Hy4-flash-NVFP4",
  "Inkling-2-Mini": "Inkling-2-Mini-NVFP4-MX8",
  "ERNIE-5.5-Flash": "ERNIE-5.5-Flash-Preview-MXFP4",
  "Gemma-4-26B-A4B": "Gemma-4-26B-A4B-it-NVFP4-F8",
  "Gemma-4-31B": "Gemma-4-31B-it-NVFP4-F8",
  "Gemma-4-12B": "Gemma-4-12B-it-F8",
  "Qwen3.8-27B": "Qwen3.8-27B-QUASAR-NVFP4",
};

/** Basalt ships its model catalog at docs/models/models.json. */
/** The docs live inside the installed release folder, which is nested under the Basalt root. */
function catalogFiles(basaltRoot: string): string[] {
  const direct = path.join(basaltRoot, "docs", "models", "models.json");
  const found: string[] = [];
  try {
    if (fs.statSync(direct).isFile()) found.push(direct);
  } catch {
    /* keep looking */
  }
  const walk = (dir: string, depth: number): void => {
    if (depth < 0 || found.length) return;
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      const candidate = path.join(dir, entry.name, "docs", "models", "models.json");
      try {
        if (fs.statSync(candidate).isFile()) {
          found.push(candidate);
          return;
        }
      } catch {
        /* not here */
      }
      walk(path.join(dir, entry.name), depth - 1);
      if (found.length) return;
    }
  };
  walk(basaltRoot, 3);
  return found;
}

export function readCatalog(basaltRoot: string): RawCatalogEntry[] {
  for (const file of catalogFiles(basaltRoot)) {
    try {
      const raw = JSON.parse(fs.readFileSync(file, "utf8")) as { models?: RawCatalogEntry[] };
      if (Array.isArray(raw.models) && raw.models.length) return raw.models;
    } catch {
      /* try the next candidate */
    }
  }
  return [];
}

/** Every `.basalt` pack in the models folder, keyed by its file stem. */
export function scanDownloads(modelsFolder: string): Map<string, string> {
  const found = new Map<string, string>();
  let entries: fs.Dirent[];
  try {
    entries = fs.readdirSync(modelsFolder, { withFileTypes: true });
  } catch {
    return found;
  }
  for (const entry of entries) {
    if (!entry.isFile() || !entry.name.toLowerCase().endsWith(".basalt")) continue;
    found.set(entry.name.replace(/\.basalt$/i, ""), path.join(modelsFolder, entry.name));
  }
  return found;
}
export interface AvailableModel {
  id: string;
  name: string;
  file: string | null;
  downloaded: boolean;
  /** The catalog's inputs (text, image, video); no vision means no --vision flag. */
  input: string[];
  pack: string | null;
  maxContext: number;
  kvOptions: string[];
  contextOptions: number[];
}

const DEFAULT_KV = ["int8", "fp16", "nvfp4"];

/** Context choices from a quarter of the maximum down to it, like the thinking levels. */
function contextOptionsFor(maxContext: number): number[] {
  const top = Math.max(4096, maxContext || 131_072);
  const steps = [top / 8, top / 4, top / 2, top].map((value) => Math.round(value / 32768) * 32768 || value);
  return [...new Set(steps)].filter((value) => value >= 4096 && value <= top).sort((a, b) => a - b);
}

function matchDownload(entry: RawCatalogEntry, downloaded: Map<string, string>): [string, string] | undefined {
  const expected = PACK_FILES[entry.id];
  const strip = (name: string): string => name.replace(/\.basalt$/i, "").toLowerCase();
  const names = new Set(
    [entry.id, expected, ...(Array.isArray(entry.packs) ? entry.packs : [])]
      .filter((name): name is string => Boolean(name))
      .flatMap((name) => [name.toLowerCase(), strip(name)]),
  );
  return [...downloaded.entries()].find(([stem, file]) => {
    const base = path.basename(file, path.extname(file)).toLowerCase();
    // Exact names only: a half-finished `…-NVFP4.basalt` must not read as the whole pack.
    return names.has(stem.toLowerCase()) || names.has(base);
  });
}

/** Every model the user could configure: the Basalt catalog plus local packs. */
export function availableModels(config: McvConfig): AvailableModel[] {
  const downloaded = scanDownloads(config.modelsFolder);
  const catalog = readCatalog(config.basaltRoot);
  const list: AvailableModel[] = catalog.map((entry) => {
    const match = matchDownload(entry, downloaded);
    return {
      id: entry.id,
      name: entry.name,
      file: match ? match[1] : null,
      downloaded: !!match,
      input: entry.input ?? [],
      pack: entry.pack,
      maxContext: entry.maxContext,
      kvOptions: [...new Set([...(entry.recommend?.kv ?? []), ...DEFAULT_KV])].filter(Boolean),
      contextOptions: contextOptionsFor(entry.maxContext || entry.recommend?.context || 131_072),
    };
  });

  // A configured model that exists on disk is downloaded, whatever the catalog calls it.
  for (const model of config.models) {
    if (!fs.existsSync(model.model)) continue;
    const entry = list.find(
      (item) =>
        (model.alias || "").toLowerCase() === item.id.toLowerCase() ||
        path.basename(model.model).toLowerCase().includes(item.id.toLowerCase()),
    );
    if (entry) {
      entry.downloaded = true;
      entry.file = model.model;
    }
  }

  // Local packs with no catalog row still show up.
  const known = new Set<string>();
  for (const entry of list) {
    known.add(entry.id.toLowerCase());
    const pack = PACK_FILES[entry.id];
    if (pack) known.add(pack.toLowerCase());
  }
  for (const [stem, file] of downloaded) {
    const lower = stem.toLowerCase();
    const matched = [...known].some((key) => lower === key || lower.startsWith(key));
    if (!matched) {
      list.push({
        id: stem,
        name: stem,
        file,
        downloaded: true,
        input: [],
        pack: null,
        maxContext: 0,
        kvOptions: [...DEFAULT_KV],
        contextOptions: contextOptionsFor(131_072),
      });
    }
  }
  return list;
}

/** Back-compatible catalog view (used by the settings catalog). */
export function catalogWithStatus(config: McvConfig): ModelCatalogEntry[] {
  return availableModels(config).map((entry) => {
    const raw = readCatalog(config.basaltRoot).find((item) => item.id === entry.id);
    return {
      id: entry.id,
      name: entry.name,
      type: raw?.type ?? "local",
      maxContext: entry.maxContext,
      input: raw?.input ?? [],
      maxGpus: raw?.maxGpus ?? 1,
      expertsInRam: raw?.expertsInRam ?? false,
      pack: entry.pack,
      guide: raw?.guide ?? null,
      downloaded: entry.downloaded,
      file: entry.file,
    };
  });
}

/** The packs the server can serve (`/v1/models`), for the picker. */
export function configuredModels(config: McvConfig): Array<{ alias: string; model: string; loaded: boolean }> {
  return config.models.map((m) => ({ alias: m.alias || path.basename(m.model), model: m.model, loaded: false }));
}
