import { describe, expect, it } from "vitest";
import { renderToString } from "react-dom/server";
import { MonitorPanel } from "../src/components/MonitorPanel";
import type { MonitorSnapshot } from "../src/types";

const base: MonitorSnapshot = {
  health: { status: "ok", loaded: true, model: "qwen4", max_context: 524288 },
  status: { state: "idle", slots: [{ id: 0 }], machine: { gpu: { name: "GPU" } } },
  metrics: JSON.stringify({ engine: { model: "qwen4" }, live: { state: "idle" } }),
  models: [{ id: "qwen4", status: { value: "loaded" }, parked_mib: 12 }],
  logs: [{ ts: 1, level: "info", text: "hello" }],
};

describe("MonitorPanel", () => {
  it("renders a loaded snapshot without throwing", () => {
    const html = renderToString(
      <MonitorPanel snapshot={base} basalt={null} onRefresh={() => {}} onControl={() => {}} />,
    );
    expect(html).toContain("qwen4");
    expect(html).toContain("hello");
    expect(html).toContain("idle");
  });

  it("tolerates an object-shaped metrics payload", () => {
    const snapshot = { ...base, metrics: { engine: { model: "qwen4" } } as unknown as string };
    const html = renderToString(
      <MonitorPanel snapshot={snapshot} basalt={null} onRefresh={() => {}} onControl={() => {}} />,
    );
    expect(html).toContain("qwen4");
  });

  it("renders when nothing is running", () => {
    const html = renderToString(
      <MonitorPanel snapshot={null} basalt={null} onRefresh={() => {}} onControl={() => {}} />,
    );
    expect(html).toContain("server not running");
  });
});
