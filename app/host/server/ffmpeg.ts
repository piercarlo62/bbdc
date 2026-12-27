import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { Logger } from "./logger.js";

/** The shared libraries Basalt dlopen()s when a chat message names a video. */
export const FFMPEG_DLL_RE = /^avformat-(\d+)\.dll$/i;
/** Basalt tries these avformat versions (it says so in its own log line). */
export const SUPPORTED_AVF_FORMAT = [60, 61, 62, 63];
const SHARED_BUILD_URL =
  "https://github.com/FFmpeg-Builds/FFmpeg-Builds/releases/download/latest/ffmpeg-master-latest-win64-gpl-shared.zip";
const MIN_ARCHIVE_BYTES = 5_000_000;

export interface FfmpegProbe {
  /** An ffmpeg executable somewhere on this machine. */
  exe: string | null;
  /** Folder holding a usable avformat-*.dll, when one exists. */
  dllDir: string | null;
  /** Where Basalt looks: beside basalt.exe. */
  basaltDir: string;
  /** The libraries Basalt needs are already next to the server binary. */
  ready: boolean;
  /** Versions of avformat found next to Basalt (empty when none). */
  versions: number[];
  detail: string;
}

function dirsOnPath(): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  const add = (dir: string | undefined) => {
    if (!dir) return;
    const full = path.resolve(dir);
    if (seen.has(full)) return;
    seen.add(full);
    out.push(full);
  };
  for (const entry of (process.env.PATH ?? "").split(path.delimiter)) add(entry);
  return out;
}

function candidateDirs(): string[] {
  const dirs = dirsOnPath();
  const local = process.env.LOCALAPPDATA ?? "";
  const programFiles = process.env["ProgramFiles"] ?? "C:\\Program Files";
  dirs.push(
    path.join(programFiles, "ffmpeg", "bin"),
    path.join(programFiles, "FFmpeg", "bin"),
    path.join(local, "Programs", "ffmpeg", "bin"),
    path.join(local, "Microsoft", "WinGet", "Packages"),
    path.join(os.homedir(), "scoop", "apps", "ffmpeg", "current", "bin"),
    path.join("C:\\", "ProgramData", "chocolatey", "lib", "ffmpeg", "tools", "ffmpeg", "bin"),
    "C:\\ffmpeg\\bin",
  );
  return dirs.filter((dir) => {
    try {
      return fs.existsSync(dir);
    } catch {
      return false;
    }
  });
}

/** Look for ffmpeg.exe in the usual places (a static build still counts as installed). */
function findFfmpegExe(): string | null {
  for (const dir of candidateDirs()) {
    const direct = path.join(dir, "ffmpeg.exe");
    if (fs.existsSync(direct)) return direct;
    // Winget keeps packages several levels down.
    try {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        if (!entry.isDirectory() || entry.name.startsWith("Gyan")) continue;
        const nested = path.join(dir, entry.name);
        const probe = findInTree(nested, "ffmpeg.exe", 3);
        if (probe) return probe;
      }
    } catch {
      /* ignore unreadable folders */
    }
  }
  return null;
}

function findInTree(root: string, name: string, depth: number): string | null {
  if (depth < 0) return null;
  let entries: fs.Dirent[];
  try {
    entries = fs.readdirSync(root, { withFileTypes: true });
  } catch {
    return null;
  }
  for (const entry of entries) {
    const full = path.join(root, entry.name);
    if (entry.isFile() && entry.name.toLowerCase() === name.toLowerCase()) return full;
    if (entry.isDirectory()) {
      const found = findInTree(full, name, depth - 1);
      if (found) return found;
    }
  }
  return null;
}

/** Which avformat-*.dll versions sit in this folder (Basalt accepts 60…63). */
export function avformatVersions(dir: string): number[] {
  try {
    return fs
      .readdirSync(dir)
      .map((name) => FFMPEG_DLL_RE.exec(name)?.[1])
      .filter((value): value is string => Boolean(value))
      .map(Number)
      .filter((version) => SUPPORTED_AVF_FORMAT.includes(version))
      .sort((a, b) => a - b);
  } catch {
    return [];
  }
}

export function probeFfmpeg(basaltDir?: string): FfmpegProbe {
  const target = basaltDir ?? path.dirname(findBasaltBinary() ?? "");
  const versions = avformatVersions(target);
  const exe = findFfmpegExe();
  let dllDir: string | null = null;
  if (!versions.length) {
    for (const dir of candidateDirs()) {
      if (avformatVersions(dir).length) {
        dllDir = dir;
        break;
      }
      try {
        for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
          if (!entry.isDirectory()) continue;
          const nested = path.join(dir, entry.name);
          if (avformatVersions(nested).length) {
            dllDir = nested;
            break;
          }
        }
      } catch {
        /* ignore */
      }
      if (dllDir) break;
    }
  }
  const ready = versions.length > 0;
  const detail = ready
    ? `video libraries present (avformat ${versions.join(", ")})`
    : exe
      ? "FFmpeg is installed but only as a static build: no shared avformat-*.dll to hand to Basalt"
      : "no FFmpeg libraries found on this computer";
  return { exe, dllDir, basaltDir: target, ready, versions, detail };
}

/** The folder holding basalt.exe for a configured root (its bin folder). */
export function findBasaltBinary(root?: string): string | null {
  const base = root ?? process.env.MCV_BASALT_ROOT;
  if (!base) return null;
  const direct = path.join(base, "bin", "basalt.exe");
  if (fs.existsSync(direct)) return direct;
  return findInTree(base, "basalt.exe", 4);
}

export interface FfmpegProgress {
  phase: "download" | "extract" | "copy";
  /** Bytes fetched so far, or the step's progress when it is not a download. */
  loaded: number;
  /** Total bytes when the server told us, otherwise null (indeterminate). */
  total: number | null;
}

async function download(
  url: string,
  destination: string,
  logger: Logger,
  onProgress?: (progress: FfmpegProgress) => void,
): Promise<void> {
  const res = await fetch(url, { redirect: "follow" });
  if (!res.ok) throw new Error(`download failed with HTTP ${res.status}`);
  const total = Number(res.headers.get("content-length") ?? 0) || null;
  const reader = res.body?.getReader();
  if (!reader) {
    const body = Buffer.from(await res.arrayBuffer());
    if (body.byteLength < MIN_ARCHIVE_BYTES) throw new Error(`download too small (${body.byteLength} bytes)`);
    fs.writeFileSync(destination, body);
    onProgress?.({ phase: "download", loaded: body.byteLength, total });
    logger.info(`downloaded ${url} (${(body.byteLength / 1_000_000).toFixed(1)} MB)`);
    return;
  }
  const chunks: Buffer[] = [];
  let loaded = 0;
  let lastReport = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (!value) continue;
    loaded += value.byteLength;
    chunks.push(Buffer.from(value));
    const now = Date.now();
    if (now - lastReport > 150) {
      lastReport = now;
      onProgress?.({ phase: "download", loaded, total });
    }
  }
  const body = Buffer.concat(chunks);
  if (body.byteLength < MIN_ARCHIVE_BYTES) throw new Error(`download too small (${body.byteLength} bytes)`);
  fs.writeFileSync(destination, body);
  onProgress?.({ phase: "download", loaded: body.byteLength, total });
  logger.info(`downloaded ${url} (${(body.byteLength / 1_000_000).toFixed(1)} MB)`);
}

async function run(command: string, args: string[], logger: Logger): Promise<string> {
  const { spawn } = await import("node:child_process");
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { windowsHide: true, stdio: ["ignore", "pipe", "pipe"] });
    let out = "";
    let err = "";
    child.stdout?.on("data", (chunk: Buffer) => (out += chunk.toString("utf8")));
    child.stderr?.on("data", (chunk: Buffer) => (err += chunk.toString("utf8")));
    child.on("error", reject);
    child.on("close", (code) => {
      if (code === 0) resolve(out);
      else reject(new Error(err.trim() || `${command} exited ${code}`));
    });
    void logger;
  });
}

/**
 * Make video work: reuse a shared FFmpeg already on this PC, otherwise fetch the
 * shared build and drop its DLLs beside basalt.exe (that is where Basalt looks).
 */
export async function ensureVideoDlls(
  basaltDir: string,
  logger: Logger,
  onProgress?: (progress: FfmpegProgress) => void,
): Promise<{
  ok: boolean;
  error?: string;
  copied?: string[];
  source?: string;
}> {
  fs.mkdirSync(basaltDir, { recursive: true });
  const report = (progress: FfmpegProgress): void => {
    try {
      onProgress?.(progress);
    } catch {
      /* progress is informational */
    }
  };
  const probe = probeFfmpeg(basaltDir);
  if (probe.ready) return { ok: true, copied: [], source: "already in place" };

  if (probe.dllDir) {
    report({ phase: "copy", loaded: 0, total: null });
    const copied = copyDlls(probe.dllDir, basaltDir);
    if (copied.length) {
      logger.info(`copied FFmpeg libraries from ${probe.dllDir} to ${basaltDir}`);
      return { ok: true, copied, source: probe.dllDir };
    }
  }

  const work = fs.mkdtempSync(path.join(os.tmpdir(), "mcv-ffmpeg-"));
  const archive = path.join(work, "ffmpeg-shared.zip");
  try {
    logger.info("no shared FFmpeg libraries on this PC — downloading the shared build");
    report({ phase: "download", loaded: 0, total: null });
    await download(SHARED_BUILD_URL, archive, logger, report);
    report({ phase: "extract", loaded: 0, total: null });
    const extracted = path.join(work, "extracted");
    fs.mkdirSync(extracted, { recursive: true });
    // Windows ships bsdtar, which reads .zip as well as .tar.
    await run("tar", ["-xf", archive, "-C", extracted], logger);
    const dllDir = firstDllDir(extracted);
    if (!dllDir) return { ok: false, error: "the downloaded archive had no libraries" };
    const versions = avformatVersions(dllDir);
    if (!versions.length) {
      return {
        ok: false,
        error:
          "the downloaded FFmpeg is newer than this Basalt looks for (it needs avformat-60…63). " +
          "Install an FFmpeg release from https://www.gyan.dev/ffmpeg/builds/ and point MCV at its bin folder.",
      };
    }
    report({ phase: "copy", loaded: 0, total: null });
    const copied = copyDlls(dllDir, basaltDir);
    if (!copied.length) return { ok: false, error: "could not copy the libraries" };
    logger.info(`installed ${copied.length} FFmpeg libraries into ${basaltDir}`);
    return { ok: true, copied, source: "shared build download" };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  } finally {
    try {
      fs.rmSync(work, { recursive: true, force: true });
    } catch {
      /* best effort */
    }
  }
}

function firstDllDir(root: string): string | null {
  let found: string | null = null;
  const walk = (dir: string, depth: number) => {
    if (found || depth < 0) return;
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    if (entries.some((entry) => /\.dll$/i.test(entry.name))) {
      found = dir;
      return;
    }
    for (const entry of entries) {
      if (entry.isDirectory()) walk(path.join(dir, entry.name), depth - 1);
      if (found) return;
    }
  };
  walk(root, 4);
  return found;
}

function copyDlls(from: string, to: string): string[] {
  const copied: string[] = [];
  for (const name of fs.readdirSync(from)) {
    if (!/\.dll$/i.test(name)) continue;
    fs.copyFileSync(path.join(from, name), path.join(to, name));
    copied.push(name);
  }
  return copied;
}
