import fs from "node:fs";
import path from "node:path";
import type { Logger } from "../logger.js";
import { runProcess } from "../agent/tools/process.js";

/** The interpreter of Basalt's own virtual environment, when it has one. */
export function venvPython(root: string): string | null {
  const candidates =
    process.platform === "win32"
      ? [path.join(root, ".venv", "Scripts", "python.exe")]
      : [path.join(root, ".venv", "bin", "python")];
  return candidates.find((candidate) => fs.existsSync(candidate)) ?? null;
}

/**
 * True when the managed environment exists and was built from the lockfile the folder holds now.
 * A release extracted over an older install (or a `.venv` that went missing) leaves this false,
 * which is when Basalt would fall back to the system Python and refuse to load.
 */
export function environmentIsCurrent(root: string): boolean {
  if (!venvPython(root)) return false;
  try {
    const lock = fs.statSync(path.join(root, "uv.lock")).mtimeMs;
    const marker = fs.statSync(path.join(root, ".venv", "pyvenv.cfg")).mtimeMs;
    return marker >= lock - 1000;
  } catch {
    return false;
  }
}

/**
 * Make sure the folder's Python environment matches its `uv.lock`, building or repairing it with
 * `uv sync --frozen`. Called before the server starts so a broken environment never surfaces as a
 * model-load error the user has to fix by hand.
 */
export async function ensureBasaltEnvironment(
  root: string,
  logger?: Logger,
  timeoutMs = 600_000,
): Promise<{ ok: boolean; error?: string }> {
  if (environmentIsCurrent(root)) return { ok: true };
  logger?.info(`preparing the Basalt Python environment in ${root}`);
  const sync = await runProcess("uv", ["sync", "--frozen"], { cwd: root, timeoutMs });
  if (sync.code !== 0) {
    const detail = (sync.stderr.trim() || sync.stdout.trim()).slice(-400) || `exit ${sync.code ?? "?"}`;
    logger?.warn(`uv sync failed in ${root}: ${detail}`);
    return {
      ok: false,
      error: `The Basalt Python environment could not be prepared (uv sync: ${detail}). Run "uv sync" in ${root}.`,
    };
  }
  if (!venvPython(root)) {
    return { ok: false, error: `uv sync finished but no .venv was created in ${root}.` };
  }
  logger?.info(`Basalt Python environment ready at ${root}`);
  return { ok: true };
}
