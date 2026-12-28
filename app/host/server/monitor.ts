import { runProcess } from "./agent/tools/process.js";

/** One finished request, as the server's /metrics reports it (its history, newest first). */
export interface RecentRequest {
  id: string | null;
  /** Start time, epoch seconds. */
  time: number | null;
  finish: string | null;
  promptTokens: number | null;
  outputTokens: number | null;
  tokPerS: number | null;
  durationS: number | null;
}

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
  recentRequests: RecentRequest[];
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
  recentRequests: [],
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
  // The engine's own request history: newest first, one row per finished request.
  out.recentRequests = Array.isArray(root.requests)
    ? (root.requests as any[]).slice(0, 10).map((row) => ({
        id: typeof row?.id === "string" ? row.id : null,
        time: gpuNumber(row?.time),
        finish: typeof row?.finish === "string" ? row.finish : null,
        promptTokens: gpuNumber(row?.prompt_tokens),
        outputTokens: gpuNumber(row?.output_tokens),
        tokPerS: gpuNumber(row?.decode_tok_s),
        durationS: gpuNumber(row?.duration_s),
      }))
    : [];
  return out;
}

/** Backwards-compatible name for the old Prometheus parser. */
export const parsePrometheus = parseMetrics;

export interface GpuSensors {
  gpuClock: number | null;
  power: number | null;
  energyWh: number | null;
  /** Utilisation in percent, temperature in °C, memory in bytes. */
  util: number | null;
  temp: number | null;
  memUsedBytes: number | null;
  memTotalBytes: number | null;
}

export interface SystemSensors {
  cpuLoad: number | null;
  diskReadMbps: number | null;
  ramUsedBytes: number | null;
  ramTotalBytes: number | null;
}

const MISSING = { gpuClock: null, power: null, energyWh: null, util: null, temp: null, memUsedBytes: null, memTotalBytes: null };
const SYSTEM_MISSING = { cpuLoad: null, diskReadMbps: null, ramUsedBytes: null, ramTotalBytes: null };

const numberOrNull = (value: string | undefined): number | null => {
  const trimmed = value?.trim();
  if (!trimmed) return null;
  const parsed = Number(trimmed);
  return Number.isFinite(parsed) ? parsed : null;
};

let energyWh = 0;
let lastPowerSample: { power: number; at: number } | null = null;

/**
 * The GPU's own readings from nvidia-smi: clock, power, utilisation, temperature and memory. These work
 * whether or not the Basalt server is running, so the cards keep showing live data like Task Manager.
 */
/** One nvidia-smi CSV row (clock MHz, power W, util %, temp °C, memory MiB used/total) into readings. */
export function parseGpuSensorRow(line: string): Omit<GpuSensors, "energyWh"> {
  const fields = line.split(",").map((field) => field.trim());
  const clock = numberOrNull(fields[0]);
  const power = numberOrNull(fields[1]);
  const memUsed = numberOrNull(fields[4]);
  const memTotal = numberOrNull(fields[5]);
  return {
    gpuClock: clock,
    power,
    util: numberOrNull(fields[2]),
    temp: numberOrNull(fields[3]),
    memUsedBytes: memUsed === null ? null : Math.round(memUsed * 1024 * 1024),
    memTotalBytes: memTotal === null ? null : Math.round(memTotal * 1024 * 1024),
  };
}

export async function sampleGpuSensors(): Promise<GpuSensors> {
  const result = await runProcess(
    "nvidia-smi",
    [
      "--query-gpu=clocks.gr,power.draw,utilization.gpu,temperature.gpu,memory.used,memory.total",
      "--format=csv,noheader,nounits",
    ],
    { timeoutMs: 5000 },
  );
  if (result.code !== 0) return { ...MISSING };
  const first = result.stdout.split(/\r?\n/).find((line) => line.trim());
  if (!first) return { ...MISSING };
  const parsed = parseGpuSensorRow(first);
  const now = Date.now();
  const powerValue = parsed.power ?? 0;
  if (lastPowerSample) {
    energyWh += powerValue * ((now - lastPowerSample.at) / 3_600_000);
  }
  lastPowerSample = { power: powerValue, at: now };
  return { ...parsed, energyWh };
}

/**
 * Host-level readings (the ones Task Manager shows) from Windows itself: processor load, physical-disk
 * read throughput and RAM use. Independent of Basalt, so the cards stay populated with the model idle.
 */
export async function sampleSystemSensors(): Promise<SystemSensors> {
  if (process.platform !== "win32") return { ...SYSTEM_MISSING };
  // The disk counter comes from the formatted WMI class rather than Get-Counter: the performance
  // counter names are localized on some machines, while the class is not.
  const command = [
    "$cpu = (Get-CimInstance Win32_Processor | Measure-Object -Property LoadPercentage -Average).Average;",
    "$os = Get-CimInstance Win32_OperatingSystem;",
    "$disk = $null;",
    "try {",
    "  $row = Get-CimInstance -ClassName Win32_PerfFormattedData_PerfDisk_PhysicalDisk -ErrorAction Stop | Where-Object { $_.Name -eq '_Total' } | Select-Object -First 1;",
    "  if ($row) { $disk = $row.DiskReadBytesPersec }",
    "} catch {}",
    "if ($disk -eq $null) {",
    "  try { $disk = (Get-Counter '\\PhysicalDisk(_Total)\\Disk Read Bytes/sec').CounterSamples[0].CookedValue } catch {}",
    "}",
    "[pscustomobject]@{",
    "  cpu = $cpu;",
    "  ramUsedKb = ($os.TotalVisibleMemorySize - $os.FreePhysicalMemory);",
    "  ramTotalKb = $os.TotalVisibleMemorySize;",
    "  diskBps = $disk",
    "} | ConvertTo-Json -Compress",
  ].join(" ");
  const result = await runProcess(
    "powershell",
    ["-NoProfile", "-NonInteractive", "-Command", command],
    { timeoutMs: 10_000 },
  );
  if (result.code !== 0) return { ...SYSTEM_MISSING };
  const line = result.stdout.split(/\r?\n/).find((entry) => entry.trim().startsWith("{"));
  if (!line) return { ...SYSTEM_MISSING };
  let payload: Record<string, unknown>;
  try {
    payload = JSON.parse(line.trim()) as Record<string, unknown>;
  } catch {
    return { ...SYSTEM_MISSING };
  }
  return parseSystemSensorJson(payload);
}

/** A JSON value that may be a number or its string form; null when absent or not numeric. */
const jsonNumber = (value: unknown): number | null => {
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value === "string" && value.trim()) {
    const parsed = Number(value.trim());
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
};

/** The JSON the PowerShell probe prints: processor load %, RAM in KB, disk read bytes/s. */
export function parseSystemSensorJson(payload: Record<string, unknown>): SystemSensors {
  const used = jsonNumber(payload.ramUsedKb);
  const total = jsonNumber(payload.ramTotalKb);
  const disk = jsonNumber(payload.diskBps);
  return {
    cpuLoad: jsonNumber(payload.cpu),
    ramUsedBytes: used === null ? null : Math.round(used * 1024),
    ramTotalBytes: total === null ? null : Math.round(total * 1024),
    diskReadMbps: disk === null ? null : disk / (1024 * 1024),
  };
}
