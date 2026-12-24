import fs from "node:fs";
import { runProcess } from "./tools/process.js";

export interface Checkpoint {
  hash: string;
  subject: string;
  ts: number;
}

export interface CheckpointStatus {
  repo: boolean;
  tracked: number;
  modified: number;
  untracked: number;
}

async function git(workspace: string, args: string[], timeoutMs = 30_000) {
  return runProcess("git", args, { cwd: workspace, timeoutMs });
}

export async function isGitRepo(workspace: string): Promise<boolean> {
  const result = await git(workspace, ["rev-parse", "--is-inside-work-tree"], 10_000);
  return result.stdout.trim() === "true";
}

export async function initRepo(workspace: string): Promise<{ ok: boolean; error?: string }> {
  fs.mkdirSync(workspace, { recursive: true });
  const result = await git(workspace, ["init"], 15_000);
  return { ok: result.code === 0, error: result.code === 0 ? undefined : result.stderr.slice(-300) };
}

export async function list(workspace: string): Promise<Checkpoint[]> {
  if (!(await isGitRepo(workspace))) return [];
  const result = await git(workspace, [
    "log",
    "--pretty=format:%H%x1f%ct%x1f%s",
    "--grep=MCV checkpoint",
    "-n",
    "100",
  ]);
  if (result.code !== 0) return [];
  return result.stdout
    .split(/\r?\n/)
    .filter(Boolean)
    .map((line) => {
      const [hash, ct, ...rest] = line.split("\x1f");
      return { hash, ts: Number(ct) || 0, subject: rest.join("\x1f") };
    });
}

export async function create(
  workspace: string,
  label: string,
): Promise<{ ok: boolean; hash?: string; error?: string }> {
  if (!(await isGitRepo(workspace))) return { ok: false, error: "not a git repository" };
  const add = await git(workspace, ["add", "-A"]);
  if (add.code !== 0) return { ok: false, error: add.stderr.slice(-300) };
  const subject = `MCV checkpoint ${new Date().toISOString()}${label ? ` ${label}` : ""}`;
  const commit = await git(workspace, ["commit", "-m", subject, "--allow-empty"]);
  if (commit.code !== 0) return { ok: false, error: commit.stderr.slice(-300) };
  const head = await git(workspace, ["rev-parse", "HEAD"], 10_000);
  return { ok: true, hash: head.stdout.trim() };
}

export async function restore(workspace: string, hash: string): Promise<{ ok: boolean; error?: string }> {
  if (!(await isGitRepo(workspace))) return { ok: false, error: "not a git repository" };
  const result = await git(workspace, ["restore", `--source=${hash}`, "--worktree", "--staged", "--", "."], 60_000);
  return { ok: result.code === 0, error: result.code === 0 ? undefined : result.stderr.slice(-400) };
}

export async function status(workspace: string): Promise<CheckpointStatus> {
  if (!(await isGitRepo(workspace))) return { repo: false, tracked: 0, modified: 0, untracked: 0 };
  const result = await git(workspace, ["status", "--porcelain"]);
  const lines = result.stdout.split(/\r?\n/).filter(Boolean);
  return {
    repo: true,
    tracked: lines.length,
    modified: lines.filter((line) => line.slice(0, 2).includes("M")).length,
    untracked: lines.filter((line) => line.startsWith("?")).length,
  };
}
