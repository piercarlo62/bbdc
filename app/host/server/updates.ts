import fs from "node:fs";
import https from "node:https";
import os from "node:os";
import path from "node:path";
import pkg from "../package.json";
import type { UpdateCheck, UpdateComponent } from "./types.js";
import { ensureDir } from "./paths.js";
import { runProcess } from "./agent/tools/process.js";
import { ensureBasaltEnvironment } from "./basalt/environment.js";
import type { Logger } from "./logger.js";

/** The app reports its own version; releases keep host/package.json in step with the bundle. */
export const MCV_VERSION: string = pkg.version;
export const BASALT_REPO = "jesdga95/basalt";
/** Where the app looks for its own releases when the user has not set a repository. */
export const APP_REPO = "piercarlo62/bbdc";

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
    req.setTimeout(15_000, () => {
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

/** GitHub answers slowly or not at all under load; an update is worth a couple of tries. */
async function ghReleaseWithRetry(repo: string, version?: string): Promise<GithubRelease | null> {
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const release = version ? await ghReleaseTag(repo, version) : await ghLatest(repo);
    if (release) return release;
    if (attempt < 2) await new Promise((resolve) => setTimeout(resolve, 1200));
  }
  return null;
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

export type AppInstallerKind = "nsis" | "msi" | "ps1";

/** Pick the Windows installer out of a release: NSIS setup first, then MSI, then the single-file script. */
export function installerAsset(assets: GithubAsset[]): { asset: GithubAsset; kind: AppInstallerKind } | null {
  const pick = (pattern: RegExp, kind: AppInstallerKind) => {
    const found = assets.find((entry) => pattern.test(entry.name));
    return found ? { asset: found, kind } : null;
  };
  return (
    pick(/_x64-setup\.exe$/i, "nsis") ??
    pick(/\.msi$/i, "msi") ??
    pick(/\.setup\.ps1$/i, "ps1") ??
    pick(/\.ps1$/i, "ps1")
  );
}

/** Download a BBDC release installer into the temp folder, ready to run once the app quits. */
export async function installAppUpdate(
  repo: string,
  version?: string,
  onProgress?: (received: number, total: number) => void,
): Promise<{ ok: boolean; version?: string; asset?: string; path?: string; kind?: AppInstallerKind; error?: string }> {
  try {
    const owner = repo.trim() || APP_REPO;
    const release = await ghReleaseWithRetry(owner, version);
    if (!release) return { ok: false, error: `Could not reach the BBDC releases on GitHub (${owner}).` };
    const chosen = installerAsset(release.assets);
    if (!chosen) return { ok: false, error: "No Windows installer in that BBDC release." };
    const dest = path.join(ensureDir(path.join(os.tmpdir(), "bbdc-update")), chosen.asset.name);
    await downloadFile(chosen.asset.url, dest, onProgress);
    if (!fs.existsSync(dest)) return { ok: false, error: "The downloaded installer is missing." };
    return { ok: true, version: release.version, asset: chosen.asset.name, path: dest, kind: chosen.kind };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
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
  logger?: Logger,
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
    // A new release ships its own Python source and lockfile; its environment is built here, so the
    // install is complete before basaltRoot moves to it.
    const environment = await ensureBasaltEnvironment(root, logger);
    if (!environment.ok) {
      return { ok: false, version: release.version, path: root, error: environment.error };
    }
    return { ok: true, version: release.version, path: root };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}

/** True only when `latest` is a strictly newer dotted version than `current`. */
export function isNewerVersion(latest: string, current: string): boolean {
  const parts = (value: string) =>
    value
      .replace(/^v/i, "")
      .split(".")
      .map((segment) => Number.parseInt(segment, 10) || 0);
  const a = parts(latest);
  const b = parts(current);
  for (let i = 0; i < Math.max(a.length, b.length); i += 1) {
    const left = a[i] ?? 0;
    const right = b[i] ?? 0;
    if (left !== right) return left > right;
  }
  return false;
}

function compare(current: string, latest: string | null): "current" | "available" | "unavailable" {
  if (!latest) return "unavailable";
  return isNewerVersion(latest, current) ? "available" : "current";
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
