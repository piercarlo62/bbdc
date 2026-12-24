import { describe, expect, it } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { basaltConfigObject, writeBasaltConfig } from "../server/basalt/configWriter.js";
import { defaultConfig } from "../server/config.js";

describe("Basalt config writer", () => {
  it("writes version 2 with server and model entries", () => {
    const cfg = defaultConfig();
    cfg.server.host = "127.0.0.1";
    cfg.server.port = 8123;
    cfg.server.maxRunning = 2;
    cfg.models = [
      {
        model: "E:/models/qwen4.basalt",
        alias: "qwen4",
        gpu: "0",
        kv: "int8",
        maxContext: 524288,
        vision: "dynamic",
        pleIo: "ram",
        mmapExperts: true,
      },
    ];
    const out = basaltConfigObject(cfg);
    expect(out.version).toBe(2);
    expect(out.server.host).toBe("127.0.0.1");
    expect(out.server.port).toBe(8123);
    expect(out.server["max-running"]).toBe(2);
    expect(out.models).toHaveLength(1);
    expect(out.models[0]).toMatchObject({
      model: "E:/models/qwen4.basalt",
      alias: "qwen4",
      gpu: "0",
      kv: "int8",
      "max-context": 524288,
      vision: "dynamic",
      "ple-io": "ram",
      "mmap-experts": true,
    });
    expect(JSON.stringify(out)).not.toContain("api-key");
  });

  it("omits max-running when it is 1", () => {
    const cfg = defaultConfig();
    cfg.server.maxRunning = 1;
    expect(basaltConfigObject(cfg).server).not.toHaveProperty("max-running");
  });

  it("writes a file that round-trips", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "mcv-cfg-"));
    const cfg = defaultConfig();
    cfg.models = [{ model: "/tmp/m.basalt", alias: "m", gpu: "0", kv: "int8", maxContext: 8192, vision: "off" }];
    const written = writeBasaltConfig(cfg, dir);
    expect(written.error).toBeNull();
    const raw = JSON.parse(fs.readFileSync(written.path, "utf8"));
    expect(raw.version).toBe(2);
    expect(raw.models[0].alias).toBe("m");
  });
});
