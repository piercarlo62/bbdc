import { describe, expect, it } from "vitest";
import { parseMetrics } from "../server/monitor.js";

const SAMPLE = {
  engine: { model: "qwen4", max_context: 524288 },
  live: {
    state: "loading",
    tok_s: null,
    prefill_tok_s_mean: 210.5,
    load: { kind: "weights", percent: 42, gib: 12.8 },
    queued: 0,
    slots: { total: 1, active: 0, queue_depth: 0 },
    kv: { used_tokens: 8192, capacity_tokens: 524288 },
  },
  requests: [
    {
      id: "r_0831",
      time: 1798045223.4,
      finish: "stop",
      prompt_tokens: 44574,
      output_tokens: 195,
      decode_tok_s: 444.5,
      duration_s: 2.6,
    },
    {
      id: "r_0830",
      time: 1798045210,
      finish: "length",
      prompt_tokens: 1200,
      output_tokens: 512,
      decode_tok_s: 390.2,
      duration_s: 9.1,
    },
  ],
  totals: { since: 1798045223, requests: 831, prompt: 45214940, reused: 43691806 },
  conversation: { cache_mib: 64, cache_slots: 4 },
  hardware: {
    gpus: [
      {
        index: 0,
        util: 0.75,
        mem_used: 2223353856,
        mem_total: 25651314688,
        temp: 71,
        power: 142.5,
        pcie_rx_mb: 12.5,
        pcie_tx_mb: 3.25,
        sm_clock: 2655,
      },
    ],
    cpu: 37.2,
    ram_used: 29578420224,
    ram_total: 68112736256,
    disk_read_mb: 136.1,
  },
  hardware_static: { gpus: [{ index: 0, name: "NVIDIA GeForce RTX 5090 Laptop GPU" }] },
  history: { tok_s: [10, 20, 33.5], prefill_tok_s_mean: [200, 205, 210.5] },
};

describe("monitor metrics from the engine JSON", () => {
  it("reads the live readings", () => {
    const m = parseMetrics(SAMPLE);
    expect(m.gpuUtil).toBe(0.75);
    expect(m.gpuTemp).toBe(71);
    expect(m.gpuPower).toBe(142.5);
    expect(m.gpuClock).toBe(2655);
    expect(m.vramUsedBytes).toBe(2223353856);
    expect(m.vramTotalBytes).toBe(25651314688);
    expect(m.ramUsedBytes).toBe(29578420224);
    expect(m.cpuLoad).toBeCloseTo(37.2);
    expect(m.diskReadMbps).toBeCloseTo(136.1);
    expect(m.pcieRxMbps).toBeCloseTo(12.5);
    expect(m.pcieTxMbps).toBeCloseTo(3.25);
    expect(m.gpuName).toContain("RTX 5090");
    expect(m.prefillTps).toBeCloseTo(210.5);
    expect(m.kvUsedTokens).toBe(8192);
    expect(m.maxContextTokens).toBe(524288);
    expect(m.cacheParked).toBe(4);
    expect(m.cacheBytes).toBe(64 * 1_048_576);
    expect(m.prefixHitTokens).toBe(43691806);
    expect(m.prefixQueryTokens).toBe(45214940);
    expect(m.modelState).toBe(1);
    expect(m.recentRequests).toHaveLength(2);
    expect(m.recentRequests[0]).toMatchObject({
      id: "r_0831",
      finish: "stop",
      promptTokens: 44574,
      outputTokens: 195,
      tokPerS: 444.5,
      durationS: 2.6,
    });
  });

  it("reads no requests when the engine reports none", () => {
    expect(parseMetrics({ ...SAMPLE, requests: [] }).recentRequests).toEqual([]);
    expect(parseMetrics("{}").recentRequests).toEqual([]);
  });

  it("falls back to the last history speed when nothing is running", () => {
    const idle = parseMetrics({ ...SAMPLE, live: { ...SAMPLE.live, state: "idle", slots: { active: 0 } }, history: { tok_s: [10, 20, 33.5] } });
    expect(idle.decodeTps).toBeCloseTo(33.5);
    expect(idle.modelState).toBe(0);
  });

  it("survives empty or malformed payloads", () => {
    expect(parseMetrics(null).gpuUtil).toBeNull();
    expect(parseMetrics("{}").gpuUtil).toBeNull();
    expect(parseMetrics("{not json").gpuUtil).toBeNull();
  });
});
