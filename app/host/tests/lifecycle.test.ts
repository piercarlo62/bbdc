import { describe, expect, it } from "vitest";
import { serverDoneStats, serverLineLoading } from "../server/basalt/lifecycle.js";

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
