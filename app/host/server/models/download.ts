import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";

export interface DownloadHandle {
  pid: number | null;
  kill: () => void;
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
  const args = ["download", pack, "--include", "*.basalt", "--local-dir", localDir];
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
