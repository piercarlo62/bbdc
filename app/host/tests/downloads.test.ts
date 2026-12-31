import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

const state = { ok: true, totalBytes: 128, onDisk: 128 };
vi.mock("../server/models/fetch.js", () => ({
  fetchPack: vi.fn(async () => ({ ok: state.ok, error: state.ok ? null : "boom", totalBytes: state.totalBytes })),
  packBytesOnDisk: vi.fn(async () => state.onDisk),
}));

import { Downloads } from "../server/models/downloads.js";
import type { Logger } from "../server/logger.js";

const logger = {
  info() {},
  warn() {},
  error() {},
  raw() {},
  tail() {
    return [];
  },
  subscribe() {
    return () => {};
  },
} as unknown as Logger;

const folders: string[] = [];
function makeDownloads(): { downloads: Downloads; dir: string } {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "mcv-downloads-"));
  folders.push(dir);
  return { downloads: new Downloads(logger, dir), dir: path.join(dir, "models") };
}

afterEach(() => {
  for (const folder of folders.splice(0)) fs.rmSync(folder, { recursive: true, force: true });
});

describe("downloads", () => {
  it("drops the row when the pack finishes, so it leaves the list", async () => {
    const { downloads, dir } = makeDownloads();
    let changes = 0;
    downloads.onChange = () => {
      changes += 1;
    };
    await downloads.start("model-x", "namespace/model-x", dir);
    const deadline = Date.now() + 10_000;
    while (downloads.get("model-x") && Date.now() < deadline) {
      await new Promise((resolve) => setTimeout(resolve, 25));
    }
    expect(downloads.get("model-x")).toBeNull();
    expect(downloads.list()).toEqual([]);
    expect(changes).toBeGreaterThan(0);
  });

  it("keeps an interrupted download so it can be resumed", { timeout: 45_000 }, async () => {
    state.ok = false;
    state.onDisk = 64;
    const { downloads, dir } = makeDownloads();
    await downloads.start("model-y", "namespace/model-y", dir);
    const deadline = Date.now() + 40_000;
    while (!downloads.get("model-y")?.error && Date.now() < deadline) {
      await new Promise((resolve) => setTimeout(resolve, 25));
    }
    expect(downloads.get("model-y")?.state).toBe("interrupted");
    expect(downloads.list()).toHaveLength(1);
    state.ok = true;
    state.onDisk = 128;
  });
});
