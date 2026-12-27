import fs from "node:fs";
import path from "node:path";
import { runProcess } from "./tools/process.js";
import { ensureDir, snapshotsDir } from "../paths.js";

export interface Checkpoint {
  hash: string;
  subject: string;
  ts: number;
  /** How many chat messages existed when this checkpoint was taken. */
  msgs: number | null;
}

function parseMsgs(subject: string): number | null {
  const match = /msgs=(\d+)/.exec(subject);
  return match ? Number(match[1]) : null;
}

export interface CheckpointStatus {
  repo: boolean;
  tracked: number;
  modified: number;
  untracked: number;
}

/** Heavy folders never worth snapshotting (a home-directory workspace would otherwise pull these in). */
const EXCLUDE = ["/AppData/", "/node_modules/", "/.git/", "/.mcv/", "/.venv/", "/venv/", "/__pycache__/"];

function repoDir(chatId: string): string {
  return path.join(snapshotsDir(), chatId);
}

async function git(chatId: string, args: string[], timeoutMs = 30_000) {
  return runProcess("git", args, { cwd: repoDir(chatId), timeoutMs });
}

async function gitConfig(chatId: string, workspace: string, key: string, value: string): Promise<void> {
  await runProcess("git", ["-C", repoDir(chatId), "config", key, value], { cwd: workspace, timeoutMs: 10_000 });
}

/**
 * Every chat gets its own snapshot git repository, stored outside the workspace (so the project's
 * own `.git` is never touched). It is created on first use — the workspace does not need git.
 */
export async function ensureRepo(chatId: string, workspace: string): Promise<{ ok: boolean; error?: string }> {
  try {
    fs.mkdirSync(workspace, { recursive: true });
    const dir = ensureDir(repoDir(chatId));
    const gitDir = path.join(dir, ".git");
    const fresh = !fs.existsSync(path.join(gitDir, "HEAD"));
    if (fresh) {
      const init = await runProcess("git", ["init", "--quiet", dir], { cwd: workspace, timeoutMs: 20_000 });
      if (init.code !== 0) return { ok: false, error: init.stderr.slice(-300) };
      const info = path.join(gitDir, "info");
      fs.mkdirSync(info, { recursive: true });
      const exclude = path.join(info, "exclude");
      if (!fs.existsSync(exclude)) fs.writeFileSync(exclude, EXCLUDE.join("\n") + "\n", "utf8");
    }
    await gitConfig(chatId, workspace, "core.worktree", workspace);
    await gitConfig(chatId, workspace, "user.email", "mcv@localhost");
    await gitConfig(chatId, workspace, "user.name", "MCV");
    if (fresh) {
      await git(chatId, ["add", "-A"], 120_000);
      const commit = await git(chatId, ["commit", "-m", "MCV checkpoint initial msgs=0", "--allow-empty"], 60_000);
      if (commit.code !== 0) return { ok: false, error: commit.stderr.slice(-300) };
    }
    return { ok: true };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}

/** Save the workspace as a checkpoint for this chat. Returns the current HEAD when nothing changed. */
export async function create(
  chatId: string,
  workspace: string,
  label = "",
  msgs: number | null = null,
): Promise<{ ok: boolean; hash?: string; error?: string }> {
  const repo = await ensureRepo(chatId, workspace);
  if (!repo.ok) return { ok: false, error: repo.error };
  const add = await git(chatId, ["add", "-A"], 120_000);
  if (add.code !== 0) return { ok: false, error: add.stderr.slice(-300) };
  const status = await git(chatId, ["status", "--porcelain"]);
  if (!status.stdout.trim()) {
    const head = await git(chatId, ["rev-parse", "HEAD"], 10_000);
    return { ok: true, hash: head.stdout.trim() };
  }
  const subject = `MCV checkpoint ${new Date().toISOString()}${label ? ` ${label}` : ""}${msgs === null ? "" : ` msgs=${msgs}`}`;
  const commit = await git(chatId, ["commit", "-m", subject], 60_000);
  if (commit.code !== 0) return { ok: false, error: commit.stderr.slice(-300) };
  const head = await git(chatId, ["rev-parse", "HEAD"], 10_000);
  return { ok: true, hash: head.stdout.trim() };
}

export async function list(chatId: string): Promise<Checkpoint[]> {
  const dir = repoDir(chatId);
  if (!fs.existsSync(path.join(dir, ".git", "HEAD"))) return [];
  const result = await git(chatId, ["log", "--pretty=format:%H%x1f%ct%x1f%s", "-n", "200"]);
  if (result.code !== 0) return [];
  return result.stdout
    .split(/\r?\n/)
    .filter(Boolean)
    .map((line) => {
      const [hash, ct, ...rest] = line.split("\x1f");
      const subject = rest.join("\x1f");
      return { hash, ts: Number(ct) || 0, subject, msgs: parseMsgs(subject) };
    });
}

/** The chat message count recorded in a checkpoint's commit subject. */
export async function boundary(chatId: string, hash: string): Promise<number | null> {
  const result = await git(chatId, ["log", "-1", "--pretty=format:%s", hash], 10_000);
  if (result.code !== 0) return null;
  return parseMsgs(result.stdout);
}

export interface CheckpointInfo {
  subject: string;
  ts: number;
  msgs: number | null;
}

export async function info(chatId: string, hash: string): Promise<CheckpointInfo | null> {
  const result = await git(chatId, ["log", "-1", "--pretty=format:%s%x1f%ct", hash], 10_000);
  if (result.code !== 0 || !result.stdout.trim()) return null;
  const [subject, ct] = result.stdout.trim().split("\x1f");
  return { subject, ts: Number(ct) || 0, msgs: parseMsgs(subject) };
}

/** The message count a checkpoint corresponds to: the recorded one, or (for older checkpoints) the messages that existed at commit time. */
export function boundaryForMessages(info: CheckpointInfo, messages: { ts?: number }[]): number | null {
  if (info.msgs !== null) return info.msgs;
  const at = info.ts * 1000;
  return messages.filter((message) => (message.ts ?? 0) <= at).length;
}

/** The checkpoint that captures the workspace just before message `targetMsgs` (the latest one at or before it). */
export async function findForMessages(
  chatId: string,
  targetMsgs: number,
  messages: { ts?: number }[] = [],
): Promise<Checkpoint | null> {
  const checkpoints = await list(chatId);
  let best: Checkpoint | null = null;
  let bestBoundary = -1;
  for (const checkpoint of checkpoints) {
    const boundary = boundaryForMessages({ subject: checkpoint.subject, ts: checkpoint.ts, msgs: checkpoint.msgs }, messages);
    if (boundary === null || boundary > targetMsgs) continue;
    if (boundary > bestBoundary) {
      best = checkpoint;
      bestBoundary = boundary;
    }
  }
  return best;
}

/** Put the tracked files back to how they were at `hash`. Files added later are left on disk. */
export async function restore(chatId: string, hash: string): Promise<{ ok: boolean; error?: string }> {
  const dir = repoDir(chatId);
  if (!fs.existsSync(path.join(dir, ".git", "HEAD"))) return { ok: false, error: "no checkpoints for this chat" };
  const result = await git(chatId, ["restore", `--source=${hash}`, "--worktree", "--staged", "--", "."], 120_000);
  return { ok: result.code === 0, error: result.code === 0 ? undefined : result.stderr.slice(-400) };
}

export async function status(chatId: string): Promise<CheckpointStatus> {
  const dir = repoDir(chatId);
  if (!fs.existsSync(path.join(dir, ".git", "HEAD"))) return { repo: false, tracked: 0, modified: 0, untracked: 0 };
  const result = await git(chatId, ["status", "--porcelain"]);
  const lines = result.stdout.split(/\r?\n/).filter(Boolean);
  return {
    repo: true,
    tracked: lines.length,
    modified: lines.filter((line) => line.slice(0, 2).includes("M")).length,
    untracked: lines.filter((line) => line.startsWith("?")).length,
  };
}

/** Drop a chat's snapshot repository (called when the chat is deleted). */
export async function remove(chatId: string): Promise<void> {
  const dir = repoDir(chatId);
  if (!fs.existsSync(dir)) return;
  fs.rmSync(dir, { recursive: true, force: true, maxRetries: 3 });
}
