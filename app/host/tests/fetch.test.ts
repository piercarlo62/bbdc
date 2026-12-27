import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { downloadTo } from "../server/models/fetch.js";

const payload = Buffer.alloc(64 * 1024);
for (let i = 0; i < payload.length; i += 1) payload[i] = i % 251;

let server: http.Server;
let honorRange = true;
let url = "";

afterAll(async () => {
  await new Promise<void>((resolve) => server?.close(() => resolve()));
});

describe("pack file transfer", () => {
  it(
    "resumes at the byte already on disk and keeps the rest",
    async () => {
      server = http.createServer((req, res) => {
        const from = Number(req.headers.range?.toString().replace("bytes=", "").split("-")[0] ?? 0);
        if (honorRange && req.headers.range) {
          res.writeHead(206, { "content-range": `bytes ${from}-${payload.length - 1}/${payload.length}` });
          res.end(payload.subarray(from));
          return;
        }
        res.writeHead(200, { "content-length": payload.length });
        res.end(payload);
      });
      await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
      const address = server.address();
      const port = typeof address === "object" && address ? address.port : 0;
      url = `http://127.0.0.1:${port}/pack.basalt`;

      const dir = fs.mkdtempSync(path.join(os.tmpdir(), "mcv-resume-"));
      const dest = path.join(dir, "pack.basalt");
      // 8 KB are already there, as a stopped download would leave behind.
      fs.writeFileSync(dest, payload.subarray(0, 8192));

      const result = await downloadTo(url, dest, 8192, null, () => {});
      expect(result.ok).toBe(true);
      expect(result.resumed).toBe(true);
      expect(fs.readFileSync(dest).equals(payload)).toBe(true);
    },
    20_000,
  );

  it("starts over when the server ignores Range", async () => {
    honorRange = false;
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "mcv-restart-"));
    const dest = path.join(dir, "pack.basalt");
    fs.writeFileSync(dest, payload.subarray(0, 8192));
    const result = await downloadTo(url, dest, 8192, null, () => {});
    expect(result.ok).toBe(true);
    expect(result.resumed).toBe(false);
    expect(fs.readFileSync(dest).equals(payload)).toBe(true);
  });

  it("reports a broken connection instead of writing a wrong file", async () => {
    const dead = http.createServer((_req, res) => {
      res.socket?.destroy();
      res.end();
    });
    await new Promise<void>((resolve) => dead.listen(0, "127.0.0.1", resolve));
    const address = dead.address();
    const port = typeof address === "object" && address ? address.port : 0;
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "mcv-broken-"));
    const result = await downloadTo(`http://127.0.0.1:${port}/x`, path.join(dir, "x.basalt"), 0, null, () => {});
    expect(result.ok).toBe(false);
    expect(result.error).toBeTruthy();
    await new Promise<void>((resolve) => dead.close(() => resolve()));
  });
});
