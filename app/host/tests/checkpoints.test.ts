import { describe, expect, it } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { boundary, create, ensureRepo, findForMessages, list, remove, restore, status } from "../server/agent/checkpoints.js";
import { snapshotsDir } from "../server/paths.js";

const chatId = `chat_test_${process.pid}`;
const snapshot = path.join(snapshotsDir(), chatId);
let workspace: string;

describe("per-chat git checkpoints", () => {
  it("auto-creates the repo, saves created files and restores them", async () => {
    workspace = fs.mkdtempSync(path.join(os.tmpdir(), "mcv-cp-"));
    fs.writeFileSync(path.join(workspace, "a.txt"), "one\n", "utf8");

    const repo = await ensureRepo(chatId, workspace);
    expect(repo.ok).toBe(true);
    await expect(status(chatId)).resolves.toMatchObject({ repo: true });

    const first = await create(chatId, workspace, "before", 0);
    expect(first.ok).toBe(true);
    const firstHash = first.hash ?? "";

    fs.writeFileSync(path.join(workspace, "b.txt"), "two\n", "utf8");
    const second = await create(chatId, workspace, "after", 1);
    expect(second.ok).toBe(true);
    expect(second.hash).not.toBe(firstHash);

    const checkpoints = await list(chatId);
    expect(checkpoints.length).toBeGreaterThanOrEqual(2);
    expect(checkpoints[0].subject).toContain("after");
    expect(await boundary(chatId, second.hash!)).toBe(1);
    expect((await findForMessages(chatId, 0))?.hash).toBe(firstHash);
    expect((await findForMessages(chatId, 1))?.hash).toBe(second.hash);

    const restored = await restore(chatId, firstHash);
    expect(restored.ok).toBe(true);
    expect(fs.readFileSync(path.join(workspace, "a.txt"), "utf8")).toBe("one\n");
    expect(fs.existsSync(path.join(workspace, "b.txt"))).toBe(false);

    await remove(chatId);
    expect(fs.existsSync(snapshot)).toBe(false);
    fs.rmSync(workspace, { recursive: true, force: true });
  });
});
