import { useState, type ReactNode } from "react";
import type { BasaltState, MonitorSnapshot } from "../types";
import { saveTextFile } from "../folderPicker";
import { trace } from "../trace";

interface Props {
  snapshot: MonitorSnapshot | null;
  basalt: BasaltState | null;
  onRefresh: () => void;
  onControl: (kind: "load" | "unload" | "sleep" | "wake", model?: string) => void;
}

const fmt = (value: number | null | undefined, digits = 0): string =>
  value === null || value === undefined || !Number.isFinite(value)
    ? "—"
    : value.toLocaleString(undefined, { maximumFractionDigits: digits, minimumFractionDigits: digits });

const gb = (bytes: number | null | undefined): string => (bytes === null || bytes === undefined ? "—" : fmt(bytes / 1e9, 1));

/** The engine's finish reason in readable form. */
const finishLabel = (finish: string | null): string =>
  finish === "stop"
    ? "Stopped"
    : finish === "length"
      ? "Length"
      : finish === "cancel"
        ? "Cancelled"
        : (finish ?? "—");

function Icon({ d, size = 18 }: { d: string; size?: number }) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={d} />
    </svg>
  );
}

const ICONS = {
  gauge: "M12 21a9 9 0 1 0-9-9 M12 12l5-5",
  gpu: "M4 5h16v12H4z M8 9h8v6H8z M12 9v6",
  layers: "M12 3l9 5-9 5-9-5z M3 13l9 5 9-5",
  memory: "M6 3h12v18H6z M9 7h2M9 11h2M9 15h2",
  cpu: "M7 7h10v10H7z M10 10h4v4h-4z M9 3v3 M15 3v3 M9 18v3 M15 18v3 M3 9h3 M3 15h3 M18 9h3 M18 15h3",
  thermometer: "M14 14V5a2 2 0 0 0-4 0v9a4 4 0 1 0 4 0z",
  bolt: "M13 2L4 14h6l-1 8 9-12h-6z",
  clock: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z M12 7v5l4 2",
  link: "M10 13a5 5 0 0 0 7 0l3-3a5 5 0 0 0-7-7l-1 1 M14 11a5 5 0 0 0-7 0l-3 3a5 5 0 0 0 7 7l1-1",
  disk: "M6 2h12v20H6z M9 18h6",
};

function Metric({
  label,
  icon,
  value,
  unit,
  sub,
  secondary,
  ratio,
  available,
}: {
  label: string;
  icon: string;
  value: ReactNode;
  unit?: string;
  sub: ReactNode;
  secondary?: ReactNode;
  ratio?: number | null;
  /** Whether this reading exists at all; the badge says so even when the card has no bar to show. */
  available: boolean;
}) {
  const pct = ratio === null || ratio === undefined || !Number.isFinite(ratio) ? null : Math.max(0, Math.min(100, ratio));
  return (
    <section className="metric-card">
      <div className="metric-card__label">
        <Icon d={icon} size={18} />
        <span>{label}</span>
        <span className="metric-card__source">{available ? "Measured" : "Unavailable"}</span>
      </div>
      <div className="metric-card__reading">
        <div>
          <div className="metric-card__value">
            {value}
            {unit ? <span className="metric-card__unit">{unit}</span> : null}
          </div>
          <div className="metric-card__sub">{sub}</div>
        </div>
        {secondary}
      </div>
      <div className="metric-card__bar">
        {pct === null ? null : <span style={{ width: `${pct}%` }} />}
      </div>
    </section>
  );
}

export function MonitorPanel({ snapshot, basalt, onRefresh }: Props) {
  const [view, setView] = useState<"overview" | "detailed">("overview");
  const health = snapshot?.health ?? null;
  const status = snapshot?.status ?? null;
  const metrics = snapshot?.prometheus ?? null;
  const loading = Boolean(health?.loading);
  const phaseRaw = (status?.phase as string | null | undefined) ?? null;
  const phase = loading ? "loading" : phaseRaw === "reading" ? "reading" : phaseRaw === "generating" || phaseRaw === "thinking" ? "generating" : "idle";
  const phaseLabel = loading
    ? "Loading"
    : phase === "reading"
      ? "Reading"
      : phase === "generating"
        ? "Generating"
        : "Idle";
  const progress = loading
    ? Number(health?.percent ?? 0)
    : phase === "generating"
      ? Math.min(100, Math.round(Number(status?.pct ?? 0)))
      : 0;
  const modelLabel = basalt?.loaded ? basalt.model : "No model loaded";
  const statusDetail =
    phase === "reading" && Number(status?.prompt_tokens ?? 0)
      ? `${fmt(Number(status?.prompt_tokens ?? 0))} tokens read`
      : phase === "generating"
        ? `${fmt(Number(status?.generated ?? 0))} tokens${Number(status?.tokens_per_s ?? 0) ? ` · ${fmt(Number(status?.tokens_per_s), 1)} tok/s` : ""}`
        : "";

  const vramUsed = metrics?.vramUsedBytes ?? null;
  const vramTotal = metrics?.vramTotalBytes ?? null;
  const ramUsed = metrics?.ramUsedBytes ?? null;
  const ramTotal = metrics?.ramTotalBytes ?? null;
  // The engine reports utilization either as a 0…1 ratio or as a percentage.
  const rawUtil = metrics?.gpuUtil ?? null;
  const gpuUtil = rawUtil === null ? null : rawUtil <= 1 ? rawUtil * 100 : rawUtil;
  let gpuLimit: number | null = null;
  try {
    const raw = JSON.parse(snapshot?.metrics ?? "null") as { hardware?: { gpus?: Array<{ power_limit?: number }> } } | null;
    gpuLimit = Number(raw?.hardware?.gpus?.[0]?.power_limit) || null;
  } catch {
    gpuLimit = null;
  }
  const vramRatio = vramUsed !== null && vramTotal ? (vramUsed / vramTotal) * 100 : null;
  const ramRatio = ramUsed !== null && ramTotal ? (ramUsed / ramTotal) * 100 : null;
  // The engine only counts KV cells a running request holds, so an idle model reads zero. Show the
  // last request's prompt instead, which is the conversation still parked in memory.
  const liveKv = metrics?.kvUsedTokens ?? null;
  const lastRequestPrompt = metrics?.recentRequests?.[0]?.promptTokens ?? null;
  const contextUsed = liveKv !== null && liveKv > 0 ? liveKv : (lastRequestPrompt ?? liveKv);
  const contextMax = metrics?.maxContextTokens ?? null;
  const contextRatio = contextUsed !== null && contextMax ? (contextUsed / contextMax) * 100 : null;

  const saveSnapshot = async () => {
    trace("monitor-save-snapshot: click");
    try {
      const res = await fetch("/api/monitor/export");
      trace("monitor-save-snapshot: response", { status: res.status, ok: res.ok });
      if (!res.ok) return;
      const saved = await saveTextFile("monitor-snapshot.json", await res.text());
      trace("monitor-save-snapshot: saved", { saved });
    } catch (e) {
      trace("monitor-save-snapshot: error", e instanceof Error ? e.message : String(e));
      window.alert(`Save snapshot failed:\n${e instanceof Error ? e.message : String(e)}`);
    }
  };

  return (
    <div className="monitor">
      <div className="monitor-head">
        <div className="monitor-head__title">
          <h2>Monitor</h2>
          <span className="monitor-head__model">{modelLabel}</span>
        </div>
        <div className="monitor-head__actions">
          <div className="seg">
            <button type="button" className={view === "overview" ? "active" : ""} onClick={() => setView("overview")}>Overview</button>
            <button type="button" className={view === "detailed" ? "active" : ""} onClick={() => setView("detailed")}>Detailed</button>
          </div>
          <button type="button" onClick={() => void saveSnapshot()}>Save snapshot</button>
          <button type="button" onClick={onRefresh}>Refresh</button>
        </div>
      </div>

      <section className="card monitor-state">
        <div className="monitor-state__head">
          <h3>Model state</h3>
          <span className={`pill pill--${phase}`}>{phaseLabel}</span>
        </div>
        <div className="monitor-state__reading">
          <span>{phase === "idle" ? "Waiting for a request" : phaseLabel}</span>
          <span className="muted">{statusDetail}</span>
        </div>
        <div className="progress">
          <span style={{ width: `${progress}%` }} />
        </div>
      </section>

      <div className="monitor-metrics">
        <Metric
          label="Speed"
          icon={ICONS.gauge}
          value={fmt(metrics?.decodeTps ?? null, 1)}
          unit={metrics?.decodeTps !== null && metrics?.decodeTps !== undefined ? "tok/s" : ""}
          sub="Decode"
          available={metrics?.decodeTps != null}
          secondary={
            <div>
              <div className="metric-card__value">{fmt(metrics?.prefillTps ?? null, 1)}</div>
              <div className="metric-card__sub">Prefill</div>
            </div>
          }
        />
        <Metric
          label="GPU load"
          icon={ICONS.gpu}
          value={fmt(gpuUtil)}
          unit={gpuUtil === null ? "" : "%"}
          sub={metrics?.gpuName ?? "GPU utilization"}
          ratio={gpuUtil}
          available={gpuUtil !== null}
        />
        <Metric
          label="VRAM"
          icon={ICONS.layers}
          value={gb(vramUsed)}
          unit={vramTotal ? `/ ${gb(vramTotal)} GB` : "GB"}
          sub="GPU memory"
          ratio={vramRatio}
          available={vramUsed !== null}
        />
        <Metric
          label="CPU"
          icon={ICONS.cpu}
          value={fmt(metrics?.cpuLoad ?? null)}
          unit={metrics?.cpuLoad !== null && metrics?.cpuLoad !== undefined ? "%" : ""}
          sub="Processor load"
          ratio={metrics?.cpuLoad ?? null}
          available={metrics?.cpuLoad != null}
        />
        <Metric
          label="System RAM"
          icon={ICONS.memory}
          value={gb(ramUsed)}
          unit={ramTotal ? `/ ${gb(ramTotal)} GB` : "GB"}
          sub="Memory in use"
          ratio={ramRatio}
          available={ramUsed !== null}
        />
        {view === "detailed" && <Metric label="GPU temp" icon={ICONS.thermometer} value={fmt(metrics?.gpuTemp ?? null)} unit={metrics?.gpuTemp !== null && metrics?.gpuTemp !== undefined ? "°C" : ""} sub={metrics?.gpuName ?? "GPU temperature"} ratio={metrics?.gpuTemp !== null && metrics?.gpuTemp !== undefined ? (metrics.gpuTemp / 90) * 100 : null} available={metrics?.gpuTemp != null} />}
        {view === "detailed" && <Metric label="Power" icon={ICONS.bolt} value={fmt(metrics?.gpuPower ?? null)} unit={metrics?.gpuPower !== null && metrics?.gpuPower !== undefined ? "W" : ""} sub="GPU power draw" ratio={metrics?.gpuPower !== null && metrics?.gpuPower !== undefined ? (metrics.gpuPower / (gpuLimit ?? 150)) * 100 : null} available={metrics?.gpuPower != null} />}
        {view === "detailed" && (
          <Metric
            label="PCIe"
            icon={ICONS.link}
            value={fmt(metrics?.pcieRxMbps ?? null, 1)}
            unit={metrics?.pcieRxMbps !== null && metrics?.pcieRxMbps !== undefined ? "MB/s" : ""}
            sub={`receive · transmit ${fmt(metrics?.pcieTxMbps ?? null, 1)} MB/s`}
            available={metrics?.pcieRxMbps != null}
          />
        )}
        {view === "detailed" && (
          <Metric
            label="Disk read"
            icon={ICONS.disk}
            value={fmt(metrics?.diskReadMbps ?? null, 1)}
            unit={metrics?.diskReadMbps !== null && metrics?.diskReadMbps !== undefined ? "MB/s" : ""}
            sub="Read throughput"
            available={metrics?.diskReadMbps != null}
          />
        )}
        {view === "detailed" && (
          <Metric
            label="GPU clock"
            icon={ICONS.clock}
            value={fmt(metrics?.gpuClock ?? null)}
            unit={metrics?.gpuClock !== null && metrics?.gpuClock !== undefined ? "MHz" : ""}
            sub="GPU core clock"
            available={metrics?.gpuClock != null}
          />
        )}
        {view === "detailed" && (
          <Metric
            label="Energy since start"
            icon={ICONS.bolt}
            value={metrics?.energyWh === null || metrics?.energyWh === undefined ? "—" : metrics.energyWh >= 1000 ? fmt(metrics.energyWh / 1000, 2) : fmt(metrics.energyWh, 1)}
            unit={metrics?.energyWh === null || metrics?.energyWh === undefined ? "" : metrics.energyWh >= 1000 ? "kWh" : "Wh"}
            sub="GPU power draw"
            available={metrics?.energyWh != null}
          />
        )}
      </div>

      {view === "detailed" && (
        <section className="card monitor-cache">
          <div className="section-toolbar">
            <h3>Conversation cache</h3>
            <span className="muted small">
              {metrics?.cacheParked !== null && metrics?.cacheParked !== undefined
                ? `${fmt(metrics.cacheParked)} parked${metrics.cacheBytes !== null && metrics.cacheBytes !== undefined ? ` · ${gb(metrics.cacheBytes)} GB` : ""}`
                : "No parked conversations"}
            </span>
          </div>
          <dl className="monitor-cache-facts">
            <div>
              <dt>Last request</dt>
              <dd>
                {metrics?.prefixHitTokens !== null && metrics?.prefixHitTokens !== undefined && metrics?.prefixQueryTokens !== null && metrics?.prefixQueryTokens !== undefined
                  ? `${fmt(metrics.prefixHitTokens)} of ${fmt(metrics.prefixQueryTokens)} prompt tokens reused`
                  : "Reuse not reported"}
              </dd>
            </div>
            <div>
              <dt>Reused since start</dt>
              <dd>{metrics?.prefixHitTokens !== null && metrics?.prefixHitTokens !== undefined ? `${fmt(metrics.prefixHitTokens)} tokens` : "—"}</dd>
            </div>
          </dl>
          <p className="hint">Cache details appear when the engine reports prompt reuse.</p>
        </section>
      )}

      {view === "detailed" && (
        <div className="monitor-context-requests">
          <section className="card context-fill">
            <h3>Context fill</h3>
            <div className="context-fill__gauge">
              <svg viewBox="0 0 36 36" className="context-gauge">
                <circle cx="18" cy="18" r="15.9" className="context-gauge__track" />
                <circle
                  cx="18"
                  cy="18"
                  r="15.9"
                  className="context-gauge__fill"
                  strokeDasharray={`${contextRatio ?? 0} 100`}
                  transform="rotate(-90 18 18)"
                />
              </svg>
              <div className="context-gauge__label">
                <strong>{contextRatio === null ? "—" : `${Math.round(contextRatio)}%`}</strong>
                <small>{contextUsed !== null && contextMax !== null ? `${fmt(contextUsed)} / ${fmt(contextMax)}` : "No recorded request usage"}</small>
              </div>
            </div>
          </section>

          <section className="card recent-requests">
            <h3>Recent requests</h3>
            <table>
              <thead>
                <tr>
                  <th>Time</th>
                  <th>Status</th>
                  <th className="num">Prompt</th>
                  <th className="num">Output</th>
                  <th className="num">Tok/s</th>
                  <th className="num">Duration</th>
                </tr>
              </thead>
                <tbody>
                  {(metrics?.recentRequests ?? []).slice(0, 8).map((row) => (
                    <tr key={row.id ?? `${row.time}-${row.promptTokens}`}>
                      <td>{row.time !== null ? new Date(row.time * 1000).toLocaleTimeString() : "—"}</td>
                      <td>{finishLabel(row.finish)}</td>
                      <td className="num">{fmt(row.promptTokens)}</td>
                      <td className="num">{fmt(row.outputTokens)}</td>
                      <td className="num">{fmt(row.tokPerS, 1)}</td>
                      <td className="num">{row.durationS !== null ? `${fmt(row.durationS, 1)}s` : "—"}</td>
                    </tr>
                  ))}
                  {(metrics?.recentRequests ?? []).length === 0 && phase !== "idle" && (
                    <tr>
                      <td>{new Date().toLocaleTimeString()}</td>
                      <td>{phaseLabel}</td>
                      <td className="num">{fmt(Number(status?.prompt_tokens ?? 0))}</td>
                      <td className="num">{fmt(Number(status?.generated ?? 0))}</td>
                      <td className="num">{fmt(Number(status?.tokens_per_s ?? 0), 1)}</td>
                      <td className="num">{status?.elapsed_s ? `${fmt(Number(status.elapsed_s), 1)}s` : "—"}</td>
                    </tr>
                  )}
                  {(metrics?.recentRequests ?? []).length === 0 && phase === "idle" && (
                    <tr><td colSpan={6} className="muted">No requests yet</td></tr>
                  )}
                </tbody>
            </table>
          </section>
        </div>
      )}
    </div>
  );
}
