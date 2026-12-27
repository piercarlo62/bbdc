import fs from "node:fs";
import os from "node:os";
import path from "node:path";

export function dataDir(): string {
  const env = process.env.MCV_DATA_DIR;
  if (env && env.trim()) return path.resolve(env);
  if (process.platform === "win32") {
    const base = process.env.APPDATA || path.join(os.homedir(), "AppData", "Roaming");
    return path.join(base, "MCV");
  }
  if (process.platform === "darwin") {
    return path.join(os.homedir(), "Library", "Application Support", "MCV");
  }
  const base = process.env.XDG_DATA_HOME || path.join(os.homedir(), ".local", "share");
  return path.join(base, "MCV");
}

export function ensureDir(dir: string): string {
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

export function configPath(dir: string = dataDir()): string {
  return path.join(dir, "config.json");
}

export function basaltConfigPath(dir: string = dataDir()): string {
  return path.join(dir, "basalt.json");
}

export function portPath(dir: string = dataDir()): string {
  return path.join(dir, "host.port");
}

export function chatsDir(dir: string = dataDir()): string {
  return path.join(dir, "chats");
}

export function logsDir(dir: string = dataDir()): string {
  return path.join(dir, "logs");
}

/** Per-chat snapshot git repositories (one per chat, outside the workspace). */
export function snapshotsDir(dir: string = dataDir()): string {
  return path.join(dir, "snapshots");
}

export function workspaceDefault(): string {
  const env = process.env.MCV_WORKSPACE;
  if (env && env.trim()) return path.resolve(env);
  return path.join(os.homedir(), "MCV");
}

export function ensureWorkspace(dir: string): string {
  return ensureDir(dir);
}
