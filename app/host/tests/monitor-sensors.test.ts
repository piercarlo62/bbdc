import { describe, expect, it } from "vitest";
import { parseGpuSensorRow, parseSystemSensorJson } from "../server/monitor.js";

describe("GPU sensor row", () => {
  it("reads clock, power, utilisation, temperature and memory", () => {
    const row = parseGpuSensorRow("2887, 24.5, 3, 52, 20444, 24496");
    expect(row.gpuClock).toBe(2887);
    expect(row.power).toBe(24.5);
    expect(row.util).toBe(3);
    expect(row.temp).toBe(52);
    expect(row.memUsedBytes).toBe(20444 * 1024 * 1024);
    expect(row.memTotalBytes).toBe(24496 * 1024 * 1024);
  });

  it("turns missing values into null instead of NaN", () => {
    const row = parseGpuSensorRow("[N/A], [N/A], 0, 44, 1000, 2000");
    expect(row.gpuClock).toBeNull();
    expect(row.power).toBeNull();
    expect(row.util).toBe(0);
    expect(row.memTotalBytes).toBe(2000 * 1024 * 1024);
  });
});

describe("system sensor payload", () => {
  it("reads processor load, RAM and disk throughput", () => {
    const reading = parseSystemSensorJson({ cpu: 16, ramUsedKb: 58408267776, ramTotalKb: 68112736256, diskBps: "122499648" });
    expect(reading.cpuLoad).toBe(16);
    expect(reading.ramUsedBytes).toBe(58408267776 * 1024);
    expect(reading.diskReadMbps).toBeCloseTo(122499648 / (1024 * 1024), 6);
  });

  it("copes with a missing disk counter", () => {
    const reading = parseSystemSensorJson({ cpu: 5, ramUsedKb: 1024, ramTotalKb: 4096, diskBps: null });
    expect(reading.cpuLoad).toBe(5);
    expect(reading.diskReadMbps).toBeNull();
  });
});
