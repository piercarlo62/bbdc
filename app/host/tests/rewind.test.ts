import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import WebSocket from "ws";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ApiServer } from "../server/api.js";
import type { McvConfig } from "../server/types.js";
import { create as createCheckpoint } from "../server/agent/checkpoints.js";
import { ChatStore } from "../server/store.js";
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

let dataDir: string;
let api: ApiServer;
let store: ChatStore;
let port = 0;

beforeAll(async () => {
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "mcv-rewind-"));
  process.env.MCV_DATA_DIR = dataDir;
  const workspace = fs.mkdtempSync(path.join(os.tmpdir(), "mcv-rewind-ws-"));
  store = new ChatStore(path.join(dataDir, "chats"));
  const config = { ...defaultConfig(), workspaceRoot: workspace };
  api = new ApiServer({
    config: config as McvConfig,
    logger,
    lifecycle: { getState: () => ({ running: false, loaded: false, loading: false }) } as never,
    registry: createToolRegistry(config),
    loop: {} as never,
    sessions: new SessionManager(),
    store,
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

function send(ws: WebSocket, msg: unknown): void {
  ws.send(JSON.stringify(msg));
}

describe("Rewind to here", () => {
  it("stays in the same chat and puts the files back", async () => {
    const workspace = (await import("../server/paths.js")).workspaceDefault();
    fs.mkdirSync(workspace, { recursive: true });
    const chat = store.create({ workspace });
    chat.messages.push(
      { role: "user", content: "first", ts: Date.now() },
      { role: "assistant", content: "ok", ts: Date.now() },
    );
    fs.writeFileSync(path.join(workspace, "doc.txt"), "version one\n");
    const first = await createCheckpoint(chat.id, workspace, "checkpoint one", chat.messages.length);
    expect(first.ok).toBe(true);

    fs.writeFileSync(path.join(workspace, "doc.txt"), "version two\n");
    chat.messages.push(
      { role: "user", content: "second", ts: Date.now() },
      { role: "assistant", content: "ok again", ts: Date.now() },
    );
    store.save(chat);

    const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`);
    const reply = new Promise<any>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error("no rewind reply")), 20_000);
      ws.on("message", (raw) => {
        const msg = JSON.parse(String(raw));
        if (msg.type === "chat.rewound") {
          clearTimeout(timer);
          resolve(msg);
        }
      });
      ws.on("open", () => send(ws, { type: "chat.branch", chatId: chat.id, index: 2, rewind: true }));
    });
    const msg = await reply;
    ws.close();

    // Same chat, later messages gone.
    expect(msg.chat.id).toBe(chat.id);
    expect(msg.chat.messages.map((m: { content: string }) => m.content)).toEqual(["first", "ok"]);
    // The rewound question goes back into the composer.
    expect(typeof msg.prompt).toBe("string");
    expect(msg.prompt).toContain("second");

    // The file is back to its state at that point, and no branch chat was created.
    expect(fs.readFileSync(path.join(workspace, "doc.txt"), "utf8").replace(/\r\n/g, "\n")).toBe("version one\n");
    expect(store.list()).toHaveLength(1);

    const saved = store.get(chat.id);
    expect(saved?.messages).toHaveLength(2);
  }, 30_000);
});
