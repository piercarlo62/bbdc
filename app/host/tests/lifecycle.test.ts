import { describe, expect, it } from "vitest";
import net from "node:net";
import {
  BasaltLifecycle,
  basaltOnPort,
  freePort,
  netstatListenerPid,
  portListening,
  serverDoneStats,
  serverLineLoading,
  serverPrefillStats,
} from "../server/basalt/lifecycle.js";
import { defaultConfig } from "../server/config.js";
import type { Logger } from "../server/logger.js";

describe("health polling noise", () => {
  it("waits for three misses before warning, and says when the server answers again", async () => {
    const lines: { level: "info" | "warn"; text: string }[] = [];
    const logger = {
      info: (text: string) => lines.push({ level: "info", text }),
      warn: (text: string) => lines.push({ level: "warn", text }),
      error() {},
      raw() {},
      tail() {
        return [];
      },
      subscribe() {
        return () => {};
      },
    } as unknown as Logger;
    const life = new BasaltLifecycle(defaultConfig(), logger);
    const hidden = life as unknown as { client: unknown; state: unknown };
    hidden.state = { running: true };
    let failing = true;
    hidden.client = {
      health: async () => {
        if (failing) throw new Error("This operation was aborted");
        return { loaded: true, model: "mock" };
      },
    };
    await life.refresh();
    await life.refresh();
    expect(lines.filter((line) => line.level === "warn")).toHaveLength(0);
    await life.refresh();
    expect(lines.filter((line) => line.level === "warn")).toHaveLength(1);
    failing = false;
    await life.refresh();
    expect(lines.some((line) => line.level === "info" && line.text.includes("answers again"))).toBe(true);
  });
});

describe("port checks", () => {
  it("reads the owning PID out of a netstat line", () => {
    expect(netstatListenerPid("  TCP    127.0.0.1:8091        0.0.0.0:0     LISTENING       1604", 8091)).toBe(1604);
    expect(netstatListenerPid("  TCP    127.0.0.1:8092        0.0.0.0:0     LISTENING       1604", 8091)).toBeNull();
    expect(netstatListenerPid("  TCP    127.0.0.1:8091        0.0.0.0:0     ESTABLISHED     1604", 8091)).toBeNull();
    expect(netstatListenerPid("not a netstat line", 8091)).toBeNull();
  });

  it("tells a listening port from a free one, and a plain socket from Basalt", { timeout: 15_000 }, async () => {
    const server = net.createServer();
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const address = server.address();
    const port = typeof address === "object" && address ? address.port : 0;
    expect(await portListening("127.0.0.1", port)).toBe(true);
    expect(await basaltOnPort("127.0.0.1", port)).toBe(false);
    server.close();
    // A port the OS just handed out is not listening yet.
    expect(await portListening("127.0.0.1", await freePort())).toBe(false);
    expect(await freePort()).toBeGreaterThan(0);
  });
});

describe("Basalt server loading lines", () => {
  it("sees the start of a weight load", () => {
    expect(serverLineLoading("[server] loading model weights [>      ]   0.2/30.3 GiB 126 MB/s")).toBe(true);
  });

  it("sees the final shard placed on the GPU", () => {
    expect(serverLineLoading("[server] placed   cuda0 19.1GiB 362.3s")).toBe(false);
    expect(serverLineLoading("[server] placed   gpu0 8.5GiB 41.2s")).toBe(false);
  });

  it("ignores intermediate shards and other chatter", () => {
    expect(serverLineLoading("[server] placed   ram 0.5GiB 4.6s")).toBeNull();
    expect(serverLineLoading("[server] qwen4 kv=int8 ctx=524288")).toBeNull();
    expect(serverLineLoading("")).toBeNull();
  });
});

describe("prefill stats", () => {
  it("reads the prompt-reading rate while the server reads", () => {
    expect(serverPrefillStats("[server] s1 read  pp=71680/326530 15133t/s 6s")).toEqual({
      promptTokens: 71680,
      totalPromptTokens: 326530,
      tokensPerSec: 15133,
    });
    expect(serverPrefillStats("[server] s1 read  pp=149761/326530 14372t/s 12s")).not.toBeNull();
    expect(serverPrefillStats("[server] s1 done  pp=326530/0c 25.1s 13022t/s")).toBeNull();
  });
});

describe("finished request stats", () => {
  it("reads prompt tokens, generated tokens, speed and time to first token", () => {
    const line = "[server] s1 done  pp=76394/76111c 0.2s  tg=96 331.6t/s acc=47% dl=2.8  ttft=0.5s  end=stop";
    expect(serverDoneStats(line)).toEqual({ promptTokens: 76394, generated: 96, tps: 331.6, ttftMs: 500 });
  });

  it("leaves TTFT null when the line does not report it", () => {
    expect(serverDoneStats("[server] s1 done  pp=76394/76111c 0.2s  tg=96 331.6t/s")).toEqual({
      promptTokens: 76394,
      generated: 96,
      tps: 331.6,
      ttftMs: null,
    });
  });

  it("copes with an uncached prompt and a missing space before t/s", () => {
    expect(serverDoneStats("[server] s1 done pp=19737/0c 1.7s 11679t/s tg=244 324.7t/s ttft=0.2s")).toEqual({
      promptTokens: 19737,
      generated: 244,
      tps: 324.7,
      ttftMs: 200,
    });
  });

  it("ignores other lines", () => {
    expect(serverDoneStats("[server] weights  loaded, ctx=524288 images=on")).toBeNull();
    expect(serverDoneStats("")).toBeNull();
  });
});
