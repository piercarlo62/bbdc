import { runProcess } from "./agent/tools/process.js";

/** The host/GPU readings the Basalt server publishes on its /metrics endpoint, plus nvidia-smi. */
export interface MonitorMetrics {
  gpuUtil: number | null;
  gpuTemp: number | null;
  gpuPower: number | null;
  gpuClock: number | null;
  energyWh: number | null;
  vramUsedBytes: number | null;
  vramTotalBytes: number | null;
  ramUsedBytes: number | null;
  ramTotalBytes: number | null;
  cpuLoad: number | null;
  diskReadMbps: number | null;
  pcieRxMbps: number | null;
  pcieTxMbps: number | null;
  decodeTps: number | null;
  prefillTps: number | null;
  kvUsedTokens: number | null;
  maxContextTokens: number | null;
  modelState: number | null;
  requestsRunning: number | null;
  requestsWaiting: number | null;
  gpuName: string | null;
  cacheParked: number | null;
  cacheBytes: number | null;
  prefixHitTokens: number | null;
  prefixQueryTokens: number | null;
}

const EMPTY: MonitorMetrics = {
  gpuUtil: null,
  gpuTemp: null,
  gpuPower: null,
  gpuClock: null,
  energyWh: null,
  vramUsedBytes: null,
  vramTotalBytes: null,
  ramUsedBytes: null,
  ramTotalBytes: null,
  cpuLoad: null,
  diskReadMbps: null,
  pcieRxMbps: null,
  pcieTxMbps: null,
  decodeTps: null,
  prefillTps: null,
  kvUsedTokens: null,
  maxContextTokens: null,
  modelState: null,
  requestsRunning: null,
  requestsWaiting: null,
  gpuName: null,
  cacheParked: null,
  cacheBytes: null,
  prefixHitTokens: null,
  prefixQueryTokens: null,
};

/**
 * Basalt answers `/metrics` with JSON (engine/live/hardware/history), not Prometheus text.
 * Everything is optional, so a partial payload still fills in what it can.
 */
export function parseMetrics(payload: unknown): MonitorMetrics {
  if (!payload || typeof payload !== "object") return { ...EMPTY };
  const out = { ...EMPTY };
  const root = payload as Record<string, any>;
  const live = (root.live ?? {}) as Record<string, any>;
  const hardware = (root.hardware ?? {}) as Record<string, any>;
  const history = (root.history ?? {}) as Record<string, any>;
  const engine = (root.engine ?? {}) as Record<string, any>;
  const conversation = (root.conversation ?? {}) as Record<string, any>;
  const totals = (root.totals ?? {}) as Record<string, any>;
  const gpus = Array.isArray(hardware.gpus) ? (hardware.gpus as any[]) : [];
  const gpu = gpus[0] ?? {};
  const namedGpus = (
    Array.isArray((root.hardware_static as Record<string, any> | undefined)?.gpus)
      ? ((root.hardware_static as Record<string, any>).gpus as any[])
      : []
  ) as any[];
  const gpuNumber = (value: unknown, fallback: number | null = null): number | null => {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : fallback;
  };

  out.gpuName = typeof gpu.name === "string" ? gpu.name : (typeof namedGpus[0]?.name === "string" ? namedGpus[0].name : null);
  out.gpuUtil = gpuNumber(gpu.util);
  out.gpuTemp = gpuNumber(gpu.temp);
  out.gpuPower = gpuNumber(gpu.power);
  out.gpuClock = gpuNumber(gpu.sm_clock ?? gpu.clock ?? gpu.clocks_gr);
  out.vramUsedBytes = gpuNumber(gpu.mem_used);
  out.vramTotalBytes = gpuNumber(gpu.mem_total);
  out.ramUsedBytes = gpuNumber(hardware.ram_used);
  out.ramTotalBytes = gpuNumber(hardware.ram_total);
  out.cpuLoad = gpuNumber(hardware.cpu);
  out.diskReadMbps = gpuNumber(hardware.disk_read_mb);
  out.pcieRxMbps = gpuNumber(gpu.pcie_rx_mb);
  out.pcieTxMbps = gpuNumber(gpu.pcie_tx_mb);

  const active = Array.isArray(live.requests) ? live.requests.length : Number(live.slots?.active ?? 0);
  const lastTokS = Array.isArray(history.tok_s) && history.tok_s.length
    ? Number(history.tok_s[history.tok_s.length - 1])
    : null;
  const lastPrefill = Array.isArray(history.prefill_tok_s_mean) && history.prefill_tok_s_mean.length
    ? Number(history.prefill_tok_s_mean[history.prefill_tok_s_mean.length - 1])
    : null;
  out.decodeTps = gpuNumber(active > 0 ? live.tok_s : lastTokS ?? live.tok_s);
  out.prefillTps = gpuNumber(live.prefill_tok_s_mean ?? lastPrefill);
  out.kvUsedTokens = gpuNumber(live.kv?.used_tokens);
  out.maxContextTokens = gpuNumber(live.kv?.capacity_tokens ?? engine.max_context);
  out.modelState =
    live.state === "generating" || live.state === "reading"
      ? 2
      : live.state === "loading"
        ? 1
        : live.state === "idle"
          ? 0
          : null;
  out.requestsRunning = gpuNumber(active ?? live.slots?.active);
  out.requestsWaiting = gpuNumber(live.queued ?? live.slots?.queue_depth);
  out.cacheParked = gpuNumber(conversation.cache_slots);
  out.cacheBytes = conversation.cache_mib != null ? Number(conversation.cache_mib) * 1_048_576 : null;
  out.prefixHitTokens = gpuNumber(totals.reused);
  out.prefixQueryTokens = gpuNumber(totals.prompt);
  return out;
}

/** Backwards-compatible name for the old Prometheus parser. */
export const parsePrometheus = parseMetrics;

let energyWh = 0;
let lastPowerSample: { power: number; at: number } | null = null;

/** The GPU's clock and power from nvidia-smi; the power is integrated into an "energy since start" figure. */
export async function sampleGpuSensors(): Promise<{ gpuClock: number | null; power: number | null; energyWh: number | null }> {
  const result = await runProcess("nvidia-smi", ["--query-gpu=clocks.gr,power.draw", "--format=csv,noheader,nounits"], {
    timeoutMs: 5000,
  });
  if (result.code !== 0) return { gpuClock: null, power: null, energyWh: null };
  const first = result.stdout.split(/\r?\n/).find((line) => line.trim());
  if (!first) return { gpuClock: null, power: null, energyWh: null };
  const clock = Number(first.split(",")[0]?.trim());
  const power = Number(first.split(",")[1]?.trim());
  const now = Date.now();
  const powerValue = Number.isFinite(power) ? power : 0;
  if (lastPowerSample) {
    energyWh += powerValue * ((now - lastPowerSample.at) / 3_600_000);
  }
  lastPowerSample = { power: powerValue, at: now };
  return {
    gpuClock: Number.isFinite(clock) ? clock : null,
    power: Number.isFinite(power) ? power : null,
    energyWh,
  };
}
