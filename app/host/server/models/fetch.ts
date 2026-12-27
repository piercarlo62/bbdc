import fs from "node:fs";
import path from "node:path";

/**
 * Fetches a model pack straight from Hugging Face with its own resume logic.
 *
 * The `hf` CLI kept dying here with WinError 10054 mid-transfer and then refused
 * to continue because the local folder already existed, so the download now:
 *   - lists the repo files through the HF API (falling back to hf-mirror.com),
 *   - downloads each `.basalt` file with HTTP Range resumes,
 *   - retries a dropped connection a few times without losing the bytes so far.
 */

const DEFAULT_ENDPOINTS = ["https://huggingface.co", "https://hf-mirror.com"];
const ATTEMPTS = 5;
/** Give up only after this long without a single byte. */
const IDLE_TIMEOUT_MS = 90_000;

export interface Sibling {
  rfilename: string;
  size?: number;
}

function readToken(): string | null {
  const home = process.env.USERPROFILE ?? process.env.HOME ?? "";
  for (const candidate of [
    process.env.HF_TOKEN,
    process.env.HUGGING_FACE_HUB_TOKEN,
    home ? path.join(home, ".cache", "huggingface", "token") : "",
  ]) {
    if (!candidate) continue;
    if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
      const text = fs.readFileSync(candidate, "utf8").trim();
      if (text) return text;
    } else if (candidate.startsWith("hf_")) {
      return candidate;
    }
  }
  return null;
}

function headers(token: string | null, rangeFrom?: number): Record<string, string> {
  const out: Record<string, string> = { "user-agent": "bbdc-download/1.0", accept: "*/*" };
  if (token) out.authorization = `Bearer ${token}`;
  if (rangeFrom && rangeFrom > 0) out.range = `bytes=${rangeFrom}-`;
  return out;
}

async function fetchJson(url: string, token: string | null): Promise<unknown> {
  const res = await fetch(url, { headers: headers(token), redirect: "follow", signal: AbortSignal.timeout(30_000) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return (await res.json()) as unknown;
}

/** The pack's total size, used to tell a finished download from a cut-off one. */
async function headSize(endpoint: string, repoId: string, name: string, token: string | null): Promise<number | null> {
  try {
    const res = await fetch(`${endpoint}/${repoId}/resolve/main/${encodeURIComponent(name)}`, {
      method: "HEAD",
      headers: headers(token),
      redirect: "follow",
      signal: AbortSignal.timeout(30_000),
    });
    const length = res.headers.get("content-length");
    return length ? Number(length) : null;
  } catch {
    return null;
  }
}

/** The `.basalt` files the repo publishes, with their sizes when the API reports them. */
export async function listPackFiles(
  repoId: string,
  token: string | null = readToken(),
): Promise<Array<{ endpoint: string; name: string; size: number | null }>> {
  const errors: string[] = [];
  const endpoints = [...new Set([process.env.HF_ENDPOINT || "", ...DEFAULT_ENDPOINTS].filter(Boolean))];
  for (const endpoint of endpoints) {
    try {
      const body = (await fetchJson(`${endpoint}/api/models/${repoId}`, token)) as { siblings?: Sibling[] };
      const files: Array<{ endpoint: string; name: string; size: number | null }> = [];
      for (const entry of body.siblings ?? []) {
        if (!entry.rfilename.toLowerCase().endsWith(".basalt")) continue;
        files.push({
          endpoint,
          name: entry.rfilename,
          size: entry.size ?? (await headSize(endpoint, repoId, entry.rfilename, token)),
        });
      }
      if (files.length) return files;
      errors.push(`${endpoint}: no .basalt files`);
    } catch (e) {
      errors.push(`${endpoint}: ${e instanceof Error ? e.message : String(e)}`);
    }
  }
  throw new Error(errors.join(" · ") || `cannot list ${repoId}`);
}

/** How many bytes of this file are already on disk. */
function existingSize(file: string): number {
  try {
    return fs.statSync(file).size;
  } catch {
    return 0;
  }
}

/** Stream one file, resuming at `from`; reports every chunk. Returns false when the transfer broke. */
export async function downloadTo(
  url: string,
  dest: string,
  from: number,
  token: string | null,
  onChunk: (chunk: Buffer) => void,
): Promise<{ ok: boolean; resumed: boolean; error?: string }> {
  let res: Response;
  // Abandon only when nothing has moved for a while, so a slow but live transfer survives.
  const controller = new AbortController();
  let idle: NodeJS.Timeout | null = null;
  const arm = (): void => {
    if (idle) clearTimeout(idle);
    idle = setTimeout(() => controller.abort("idle"), IDLE_TIMEOUT_MS);
    idle.unref?.();
  };
  arm();
  try {
    res = await fetch(url, { headers: headers(token, from), redirect: "follow", signal: controller.signal });
  } catch (e) {
    if (idle) clearTimeout(idle);
    return { ok: false, resumed: false, error: e instanceof Error ? e.message : String(e) };
  }
  if (!res.ok) {
    if (idle) clearTimeout(idle);
    return { ok: false, resumed: false, error: `HTTP ${res.status}` };
  }
  // A server that ignores Range restarts the file instead of appending.
  const append = from > 0 && res.status === 206;
  if (!append) from = 0;
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  const out = fs.createWriteStream(dest, { flags: append ? "a" : "w" });
  let failed: string | null = null;
  try {
    const reader = res.body?.getReader();
    if (!reader) return { ok: false, resumed: append, error: "empty response" };
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      arm();
      // Respect backpressure: the counter then tracks data actually handed to the OS,
      // so a slow disk cannot make progress look ahead of what is stored.
      if (!out.write(Buffer.from(value))) {
        await new Promise<void>((resolve) => out.once("drain", resolve));
      }
      onChunk(Buffer.from(value));
    }
  } catch (e) {
    failed = e instanceof Error ? e.message : String(e);
    try {
      out.destroy();
    } catch {
      /* already gone */
    }
  } finally {
    if (idle) clearTimeout(idle);
    if (!failed) {
      // Flush before reporting success, so the bytes are really on disk.
      await new Promise<void>((resolve, reject) => {
        out.on("error", reject);
        out.end(() => resolve());
      });
    }
  }
  return { ok: !failed, resumed: append, error: failed ?? undefined };
}

/** How many bytes of this pack are currently on disk (partial counts too). */
export async function packBytesOnDisk(destDir: string, repoId: string): Promise<number> {
  try {
    const files = await listPackFiles(repoId);
    let total = 0;
    for (const file of files) total += existingSize(path.join(destDir, file.name));
    return total;
  } catch {
    return 0;
  }
}

/**
 * Downloads every pack file into `destDir`, resuming what is already there.
 * `onBytes(totalWritten)` lets the caller show progress.
 */
export async function fetchPack(options: {
  repoId: string;
  destDir: string;
  token?: string | null;
  onBytes?: (written: number) => void;
}): Promise<{ ok: boolean; error: string | null; totalBytes: number | null }> {
  const repoId = options.repoId.trim().replace(/^https?:\/\/[^/]+\//i, "");
  const token = options.token === undefined ? readToken() : options.token;
  fs.mkdirSync(options.destDir, { recursive: true });

  let files: Array<{ endpoint: string; name: string; size: number | null }>;
  try {
    files = await listPackFiles(repoId, token);
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e), totalBytes: null };
  }

  // Per-file counters, so the reported total grows live while a chunk arrives.
  const written = new Map<string, number>();
  const total = files.reduce((sum, file) => sum + (file.size ?? 0), 0);
  for (const file of files) {
    const dest = path.join(options.destDir, file.name);
    written.set(file.name, existingSize(dest));
    if (file.size && existingSize(dest) >= file.size) continue;
    let lastError = "";
    for (let attempt = 1; attempt <= ATTEMPTS; attempt += 1) {
      const base = existingSize(dest);
      let received = 0;
      written.set(file.name, base);
      options.onBytes?.(sum(written));
      const result = await downloadTo(
        `${file.endpoint}/${repoId}/resolve/main/${encodeURIComponent(file.name)}`,
        dest,
        base,
        token,
        (chunk) => {
          received += chunk.byteLength;
          written.set(file.name, base + received);
          options.onBytes?.(sum(written));
        },
      );
      if (result.ok) {
        // A stream can end early; only a file of the advertised size is finished.
        const got = existingSize(dest);
        if (file.size && got < file.size) {
          lastError = `incomplete: ${Math.round(got / 1_048_576)} MB of ${Math.round(file.size / 1_048_576)} MB`;
          written.set(file.name, got);
          continue;
        }
        written.set(file.name, got);
        break;
      }
      lastError = result.error ?? "transfer failed";
      // Only the bytes that really persisted count; a discarded prefix must not inflate progress.
      written.set(file.name, existingSize(dest));
      if (attempt === ATTEMPTS) break;
      await new Promise((resolve) => setTimeout(resolve, 2000 * attempt));
    }
    if (lastError && existingSize(dest) < (file.size ?? 0)) {
      return { ok: false, error: `${file.name}: ${lastError}`, totalBytes: total };
    }
  }
  options.onBytes?.(sum(written));
  return { ok: true, error: null, totalBytes: total };

  function sum(map: Map<string, number>): number {
    let total = 0;
    for (const value of map.values()) total += value;
    return total;
  }
}
