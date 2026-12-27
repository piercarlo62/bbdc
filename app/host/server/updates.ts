import fs from "node:fs";
import https from "node:https";
import os from "node:os";
import path from "node:path";
import type { UpdateCheck, UpdateComponent } from "./types.js";
import { ensureDir } from "./paths.js";
import { runProcess } from "./agent/tools/process.js";

export const MCV_VERSION = "0.1.0";
export const BASALT_REPO = "jesdga95/basalt";

export interface GithubAsset {
  name: string;
  url: string;
}

export interface GithubRelease {
  version: string;
  url: string;
  publishedAt: string;
  assets: GithubAsset[];
}

export interface GithubVersion {
  version: string;
  url: string;
  publishedAt: string;
}

/** Download a release asset to a file (following redirects), reporting bytes received. */
export function downloadFile(
  url: string,
  dest: string,
  onProgress?: (received: number, total: number) => void,
): Promise<void> {
  return new Promise((resolve, reject) => {
    const req = https.get(url, { headers: { "User-Agent": "mcv" } }, (res) => {
      if (res.statusCode && res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
        downloadFile(res.headers.location, dest, onProgress).then(resolve, reject);
        return;
      }
      const total = Number(res.headers["content-length"] ?? 0);
      let received = 0;
      const file = fs.createWriteStream(dest);
      res.on("data", (chunk: Buffer) => {
        received += chunk.length;
        onProgress?.(received, total);
      });
      res.pipe(file);
      file.on("finish", () => file.close(() => resolve()));
      file.on("error", reject);
    });
    req.on("error", reject);
    req.setTimeout(30_000, () => {
      req.destroy();
      reject(new Error("download timed out"));
    });
  });
}

function fetchJson<T>(url: string): Promise<T | null> {
  return new Promise((resolve) => {
    const req = https.get(url, { headers: { "User-Agent": "mcv", Accept: "application/vnd.github+json" } }, (res) => {
      let raw = "";
      res.on("data", (chunk: Buffer) => (raw += chunk.toString()));
      res.on("end", () => {
        try {
          resolve(JSON.parse(raw) as T);
        } catch {
          resolve(null);
        }
      });
    });
    req.on("error", () => resolve(null));
    req.setTimeout(8000, () => {
      req.destroy();
      resolve(null);
    });
  });
}

function toRelease(json: Record<string, unknown> | null): GithubRelease | null {
  if (!json) return null;
  const version = String(json.tag_name ?? "").replace(/^v/, "");
  if (!version) return null;
  const assets = ((json.assets as Array<{ name: string; browser_download_url: string }>) ?? []).map((asset) => ({
    name: asset.name,
    url: asset.browser_download_url,
  }));
  return {
    version,
    url: String(json.html_url ?? ""),
    publishedAt: String(json.published_at ?? ""),
    assets,
  };
}

export async function ghLatest(repo: string): Promise<GithubRelease | null> {
  return toRelease(await fetchJson<Record<string, unknown>>(`https://api.github.com/repos/${repo}/releases/latest`));
}

export async function ghReleaseTag(repo: string, version: string): Promise<GithubRelease | null> {
  const tag = version.startsWith("v") ? version : `v${version}`;
  return toRelease(await fetchJson<Record<string, unknown>>(`https://api.github.com/repos/${repo}/releases/tags/${tag}`));
}

/** The newest published versions of a repository, newest first. */
export async function ghReleases(repo: string, limit = 8): Promise<GithubVersion[]> {
  const list = await fetchJson<Array<Record<string, unknown>>>(`https://api.github.com/repos/${repo}/releases?per_page=${limit}`);
  if (!Array.isArray(list)) return [];
  return list
    .map((entry) => toRelease(entry))
    .filter((entry): entry is GithubRelease => entry !== null)
    .map((entry) => ({ version: entry.version, url: entry.url, publishedAt: entry.publishedAt }));
}

/** The version of a Basalt install folder: its own name first, then the path. */
export function basaltVersionOf(value: string): string | null {
  const fromName = /basalt-v(\d+(?:\.\d+)*)/i.exec(path.basename(value));
  if (fromName) return fromName[1];
  const matches = value.match(/basalt-v(\d+(?:\.\d+)*)/gi);
  return matches && matches.length ? matches[matches.length - 1].replace(/^basalt-v/i, "") : null;
}

/** The folder that holds the versioned Basalt installs, not one of them. */
function basaltBase(currentRoot: string): string {
  let dir = path.dirname(currentRoot);
  while (/^basalt-v/i.test(path.basename(dir))) dir = path.dirname(dir);
  return dir;
}

/** The release archive nests the binary under its own folder; find the one holding bin/basalt.exe. */
function findBasaltRoot(base: string): string {
  const hasBinary = (dir: string) => fs.existsSync(path.join(dir, "bin", "basalt.exe"));
  if (hasBinary(base)) return base;
  try {
    for (const entry of fs.readdirSync(base, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      const candidate = path.join(base, entry.name);
      if (hasBinary(candidate)) return candidate;
      for (const nested of fs.readdirSync(candidate, { withFileTypes: true })) {
        if (nested.isDirectory() && hasBinary(path.join(candidate, nested.name))) return path.join(candidate, nested.name);
      }
    }
  } catch {
    /* not a directory */
  }
  return base;
}

/** Download and unpack a Basalt release next to the current install (the newest, or a chosen version). */
export async function updateBasalt(
  currentRoot: string,
  version?: string,
  onProgress?: (received: number, total: number) => void,
): Promise<{ ok: boolean; version?: string; path?: string; error?: string }> {
  try {
    const release = version ? await ghReleaseTag(BASALT_REPO, version) : await ghLatest(BASALT_REPO);
    if (!release) return { ok: false, error: "Could not reach the Basalt releases on GitHub." };
    const asset =
      release.assets.find((entry) => /windows.*x64.*\.(zip|tar\.gz)$/i.test(entry.name)) ??
      release.assets.find((entry) => /windows/i.test(entry.name));
    if (!asset) return { ok: false, error: "No Windows asset in that Basalt release." };
    const dir = path.join(basaltBase(currentRoot), `basalt-v${release.version}-windows-x64`);
    ensureDir(dir);
    const archive = path.join(os.tmpdir(), asset.name);
    await downloadFile(asset.url, archive, onProgress);
    await runProcess("tar", ["-xf", archive, "-C", dir], { timeoutMs: 300_000 });
    fs.rmSync(archive, { force: true });
    const root = findBasaltRoot(dir);
    // a new release ships its Python source; its environment has to be built (uv sync)
    const sync = await runProcess("uv", ["sync"], { cwd: root, timeoutMs: 600_000 });
    if (sync.code !== 0) {
      return {
        ok: false,
        version: release.version,
        path: root,
        error: `uv sync failed: ${sync.stderr.trim().slice(-300) || `exit ${sync.code}`}`,
      };
    }
    return { ok: true, version: release.version, path: root };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}

function compare(current: string, latest: string | null): "current" | "available" | "unavailable" {
  if (!latest) return "unavailable";
  const norm = (value: string) => value.replace(/^v/, "").trim();
  return norm(current) === norm(latest) ? "current" : "available";
}

/** The newest published MCV and Basalt releases, compared with what is installed. */
export async function checkUpdates(mcvRepo: string, basaltRoot: string): Promise<UpdateCheck> {
  const basaltCurrent = basaltVersionOf(basaltRoot);
  const [mcvRelease, basaltRelease] = await Promise.all([
    mcvRepo.trim() ? ghLatest(mcvRepo.trim()) : Promise.resolve(null),
    ghLatest(BASALT_REPO),
  ]);

  const mcv: UpdateComponent = mcvRepo.trim()
    ? {
        current: MCV_VERSION,
        latest: mcvRelease?.version ?? null,
        status: mcvRelease ? compare(MCV_VERSION, mcvRelease.version) : "error",
        message: mcvRelease ? "" : "Could not reach GitHub.",
        releaseUrl: mcvRelease?.url,
      }
    : { current: MCV_VERSION, latest: null, status: "unavailable", message: "Set a repository to check for app updates." };

  const basalt: UpdateComponent = {
    current: basaltCurrent ?? "",
    latest: basaltRelease?.version ?? null,
    status: basaltCurrent ? (basaltRelease ? compare(basaltCurrent, basaltRelease.version) : "error") : "unavailable",
    message: basaltCurrent ? "" : "No Basalt install found in the Basalt folder.",
    releaseUrl: basaltRelease?.url,
  };

  return { checkedAt: new Date().toISOString(), mcv, basalt };
}
