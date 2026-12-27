import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import type { Logger } from "../logger.js";

export interface DownloadHandle {
  pid: number | null;
  kill: () => void;
}

function findUv(): string | null {
  const candidates = process.platform === "win32" ? ["uv.exe"] : ["uv"];
  const which = process.platform === "win32" ? "where" : "which";
  for (const command of candidates) {
    try {
      const out = spawnSync(which, [command], { encoding: "utf8", timeout: 5000 });
      const first = (out.stdout ?? "").trim().split(/\r?\n/)[0];
      if (first) return first;
    } catch {
      /* keep looking */
    }
  }
  return null;
}

/**
 * The `hf` CLI is what actually fetches the packs. When it is missing, install it
 * with uv (the same way Basalt's environment is set up) instead of failing the download.
 */
export async function ensureHf(logger?: Logger): Promise<{ ok: boolean; hf: string | null; error?: string }> {
  const existing = findHf();
  if (existing) return { ok: true, hf: existing };
  const uv = findUv();
  if (!uv) return { ok: false, hf: null, error: "neither hf nor uv was found on PATH" };
  logger?.info("installing the Hugging Face CLI with uv");
  try {
    const result = spawnSync(uv, ["tool", "install", "--upgrade", "huggingface_hub[cli]"], {
      encoding: "utf8",
      windowsHide: true,
      timeout: 300_000,
    });
    if (result.status !== 0) {
      return { ok: false, hf: null, error: (result.stderr || result.stdout || "uv tool install failed").trim().slice(-400) };
    }
  } catch (e) {
    return { ok: false, hf: null, error: e instanceof Error ? e.message : String(e) };
  }
  const hf = findHf();
  if (!hf) return { ok: false, hf: null, error: "uv installed huggingface_hub but `hf` is still not on PATH" };
  logger?.info(`hf installed at ${hf}`);
  return { ok: true, hf };
}

/** The Hugging Face CLI, whichever spelling is on PATH. */
export function findHf(): string | null {
  const candidates = process.platform === "win32" ? ["hf.exe", "huggingface-cli.exe"] : ["hf", "huggingface-cli"];
  const which = process.platform === "win32" ? "where" : "which";
  for (const command of candidates) {
    try {
      const out = spawnSync(which, [command], { encoding: "utf8", timeout: 5000 });
      const first = (out.stdout ?? "").trim().split(/\r?\n/)[0];
      if (first) return first;
    } catch {
      /* keep looking */
    }
  }
  return null;
}

/** Some catalog entries publish a page URL instead of a repo id; turn it into `namespace/repo`. */
export function repoIdFromPack(pack: string): string {
  const trimmed = pack.trim().replace(/\/+$/, "");
  return /^https?:\/\//i.test(trimmed) ? trimmed.replace(/^https?:\/\/[^/]+\//i, "") : trimmed;
}

/** Download a Basalt pack with the Hugging Face CLI. Streams output to `onLine`. */
export function downloadPack(
  pack: string,
  localDir: string,
  onLine: (line: string) => void,
): { promise: Promise<{ ok: boolean; error: string | null }>; handle: DownloadHandle } {
  const hf = findHf();
  if (!hf) {
    return {
      promise: Promise.resolve({ ok: false, error: "hf (Hugging Face CLI) was not found on PATH" }),
      handle: { pid: null, kill: () => {} },
    };
  }
  fs.mkdirSync(localDir, { recursive: true });
  const args = ["download", repoIdFromPack(pack), "--include", "*.basalt", "--local-dir", localDir];
  const child = spawn(hf, args, { cwd: localDir, windowsHide: true, stdio: ["ignore", "pipe", "pipe"] });
  const promise = new Promise<{ ok: boolean; error: string | null }>((resolve) => {
    let err = "";
    child.stdout?.on("data", (buf: Buffer) => {
      for (const line of buf.toString("utf8").split(/\r?\n/)) if (line.trim()) onLine(line);
    });
    child.stderr?.on("data", (buf: Buffer) => {
      const text = buf.toString("utf8");
      err += text;
      for (const line of text.split(/\r?\n/)) if (line.trim()) onLine(line);
    });
    child.on("error", (e) => resolve({ ok: false, error: e.message }));
    child.on("close", (code) =>
      resolve({ ok: code === 0, error: code === 0 ? null : err.trim().slice(-500) || `exit ${code}` }),
    );
  });
  return { promise, handle: { pid: child.pid ?? null, kill: () => child.kill("SIGTERM") } };
}

/** True while a `hf download` leaves partial files behind. */
export function isDownloadRunning(dir: string): boolean {
  try {
    return fs.readdirSync(dir).some((name) => name.endsWith(".incomplete"));
  } catch {
    return false;
  }
}
