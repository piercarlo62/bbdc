import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ApiServer } from "../server/api.js";
import type { McvConfig } from "../server/types.js";
import { SessionManager } from "../server/agent/sessions.js";
import { createToolRegistry } from "../server/agent/tools/index.js";
import { defaultConfig } from "../server/config.js";
import type { Logger } from "../server/logger.js";

const logger = {
  info: () => {},
  warn: () => {},
  error: () => {},
  raw() {},
  tail: () => [],
  subscribe: () => () => {},
} as unknown as Logger;

let api: ApiServer;
let port = 0;
let workspace = "";

beforeAll(async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "mcv-preview-"));
  process.env.MCV_DATA_DIR = dataDir;
  workspace = fs.mkdtempSync(path.join(os.tmpdir(), "mcv-preview-ws-"));
  fs.writeFileSync(path.join(workspace, "notes.md"), "# hello\n");
  fs.writeFileSync(path.join(workspace, "blob.bin"), Buffer.from([0, 159, 146, 150]));
  const config = { ...defaultConfig(), workspaceRoot: workspace };
  api = new ApiServer({
    config: config as McvConfig,
    logger,
    lifecycle: { getState: () => ({ running: false, loaded: false, loading: false }) } as never,
    registry: createToolRegistry(config),
    loop: {} as never,
    sessions: new SessionManager(),
    store: { list: () => [], get: () => null } as never,
    hub: { listTools: () => [] } as never,
    downloads: { list: () => [] } as never,
    reloadConfig: (next) => next,
  });
  port = await api.listen();
}, 60_000);

afterAll(() => {
  try {
    api.close();
  } catch {
    /* ignore */
  }
});

async function preview(filePath: string): Promise<{ status: number; body: { error?: string; text?: string } }> {
  const res = await fetch(
    `http://127.0.0.1:${port}/api/files/preview?path=${encodeURIComponent(filePath)}&root=${encodeURIComponent(workspace)}`,
  );
  return { status: res.status, body: (await res.json().catch(() => ({}))) as { error?: string; text?: string } };
}

describe("file preview diagnostics", () => {
  it("reads a text file", async () => {
    const result = await preview(path.join(workspace, "notes.md"));
    expect(result.status).toBe(200);
    expect(result.body.text).toContain("# hello");
  });

  it("says a vanished file is gone, not merely un-previewable", async () => {
    const result = await preview(path.join(workspace, "icon-removed.png"));
    expect(result.status).toBe(404);
    expect(result.body.error).toBe("not-found");
  });

  it("says a binary file is binary", async () => {
    const result = await preview(path.join(workspace, "blob.bin"));
    expect(result.status).toBe(200);
    expect(result.body.error).toBe("binary");
  });

  it("refuses files outside the chat folder", async () => {
    const outside = path.join(os.tmpdir(), "mcv-outside.txt");
    fs.writeFileSync(outside, "nope");
    const result = await preview(outside);
    expect(result.status).toBe(403);
    expect(result.body.error).toBe("outside-root");
  });
});
