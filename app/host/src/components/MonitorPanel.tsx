import type { BasaltState, MonitorSnapshot } from "../types";

interface Props {
  snapshot: MonitorSnapshot | null;
  basalt: BasaltState | null;
  onRefresh: () => void;
  onControl: (kind: "load" | "unload" | "sleep" | "wake", model?: string) => void;
}

function field(obj: Record<string, unknown> | null | undefined, key: string): string {
  if (!obj || typeof obj !== "object") return "—";
  const value = obj[key];
  if (value === null || value === undefined) return "—";
  if (typeof value === "object") return JSON.stringify(value);
  return String(value);
}

export function MonitorPanel({ snapshot, basalt, onRefresh, onControl }: Props) {
  const health = snapshot?.health ?? null;
  const status = snapshot?.status ?? null;
  const models = Array.isArray(snapshot?.models) ? (snapshot?.models as Array<Record<string, unknown>>) : [];
  return (
    <div className="monitor">
      <div className="monitor-head">
        <h2>Realtime monitor</h2>
        <div className="row">
          <button onClick={onRefresh}>Refresh</button>
          <button onClick={() => onControl("load", basalt?.model ?? undefined)}>Load</button>
          <button onClick={() => onControl("unload")}>Unload</button>
          <button onClick={() => onControl("sleep")}>Sleep</button>
          <button onClick={() => onControl("wake")}>Wake</button>
          <span className="hint">
            {basalt?.running ? "running" : "stopped"} · {basalt?.loaded ? `loaded ${basalt.model}` : "unloaded"} ·
            pid {basalt?.pid ?? "—"}
          </span>
        </div>
      </div>

      <div className="cards">
        <div className="card">
          <h3>Health</h3>
          <dl>
            <dt>status</dt><dd>{field(health, "status")}</dd>
            <dt>model</dt><dd>{field(health, "model")}</dd>
            <dt>loaded</dt><dd>{field(health, "loaded")}</dd>
            <dt>loading</dt><dd>{field(health, "loading")}</dd>
            <dt>context</dt><dd>{field(health, "max_context")}</dd>
            <dt>percent</dt><dd>{field(health, "percent")}</dd>
            <dt>swap</dt><dd>{field(health, "swap")}</dd>
          </dl>
        </div>
        <div className="card">
          <h3>Status</h3>
          <dl>
            <dt>state</dt><dd>{field(status, "state")}</dd>
            <dt>phase</dt><dd>{field(status, "phase")}</dd>
            <dt>tool</dt><dd>{field(status, "tool")}</dd>
            <dt>slots</dt><dd>{Array.isArray(status?.slots) ? status?.slots.length : "—"}</dd>
            <dt>generated</dt><dd>{field(status, "generated")}</dd>
            <dt>prompt ms</dt><dd>{field(status, "prompt_ms")}</dd>
            <dt>rate</dt><dd>{field(status, "rate")}</dd>
          </dl>
        </div>
        <div className="card">
          <h3>Models</h3>
          {models.length === 0 && <p className="hint">server not running</p>}
          {models.map((m, i) =>
            m && typeof m === "object" ? (
              <div key={i} className="monitor-model">
                <span>{field(m as Record<string, unknown>, "id")}</span>
                <span className="hint">{String(JSON.stringify((m as Record<string, unknown>).status ?? {}))}</span>
                {(m as Record<string, unknown>).parked_mib != null && (
                  <span className="hint">parked {String((m as Record<string, unknown>).parked_mib)} MiB</span>
                )}
              </div>
            ) : null,
          )}
        </div>
      </div>

      <div className="card">
        <h3>Metrics</h3>
        <pre className="metrics">
          {snapshot?.metrics == null
            ? "server not running"
            : String(typeof snapshot.metrics === "string" ? snapshot.metrics : JSON.stringify(snapshot.metrics))}
        </pre>
      </div>

      <div className="card">
        <h3>Logs</h3>
        <div className="log-list small">
          {(snapshot?.logs ?? []).map((line, i) => (
            <div key={i} className={`log-line ${line.level}`}>
              <span className="log-ts">{new Date(line.ts).toLocaleTimeString()}</span>
              <span className="log-level">{line.level.toUpperCase()}</span>
              <span className="log-text">{line.text}</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
