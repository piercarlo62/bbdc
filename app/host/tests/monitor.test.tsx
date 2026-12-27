import { describe, expect, it } from "vitest";
import { renderToString } from "react-dom/server";
import { MonitorPanel } from "../src/components/MonitorPanel";
import type { BasaltState, MonitorSnapshot } from "../src/types";

const base: MonitorSnapshot = {
  health: { status: "ok", loaded: true, model: "qwen4", max_context: 524288 },
  status: { state: "idle", slots: [{ id: 0 }], machine: { gpu: { name: "GPU" } } },
  metrics: JSON.stringify({ engine: { model: "qwen4" }, live: { state: "idle" } }),
  prometheus: {
    gpuUtil: 0,
    gpuTemp: 52,
    gpuPower: 34,
    gpuClock: 4132,
    energyWh: 159.6,
    vramUsedBytes: 0,
    vramTotalBytes: 24e9,
    ramUsedBytes: 19.8e9,
    ramTotalBytes: 63e9,
    decodeTps: null,
    prefillTps: null,
    kvUsedTokens: null,
    maxContextTokens: 524288,
    modelState: null,
    requestsRunning: 0,
    requestsWaiting: 0,
    gpuName: "NVIDIA GeForce RTX 5090 Laptop GPU",
    cacheParked: 0,
    cacheBytes: null,
    prefixHitTokens: null,
    prefixQueryTokens: null,
  },
  models: [{ id: "qwen4", status: { value: "loaded" }, parked_mib: 12 }],
  logs: [{ ts: 1, level: "info", text: "hello" }],
};

const basalt = { running: true, loaded: true, model: "qwen4", pid: 1 } as BasaltState;

describe("MonitorPanel", () => {
  it("renders a loaded snapshot with the metric cards", () => {
    const html = renderToString(
      <MonitorPanel snapshot={base} basalt={basalt} onRefresh={() => {}} onControl={() => {}} />,
    );
    expect(html).toContain("qwen4");
    expect(html).toContain("Model state");
    expect(html).toContain("Speed");
    expect(html).toContain("GPU load");
    expect(html).toContain("VRAM");
    expect(html).toContain("Save snapshot");
  });

  it("tolerates an object-shaped metrics payload", () => {
    const snapshot = { ...base, metrics: { engine: { model: "qwen4" } } as unknown as string };
    const html = renderToString(
      <MonitorPanel snapshot={snapshot} basalt={basalt} onRefresh={() => {}} onControl={() => {}} />,
    );
    expect(html).toContain("qwen4");
  });

  it("renders when nothing is running", () => {
    const html = renderToString(
      <MonitorPanel snapshot={null} basalt={null} onRefresh={() => {}} onControl={() => {}} />,
    );
    expect(html).toContain("No model loaded");
    expect(html).toContain("Waiting for a request");
  });
});
