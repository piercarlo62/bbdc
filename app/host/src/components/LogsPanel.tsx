import { useEffect, useRef } from "react";
import type { BasaltState, LogLine } from "../types";

interface Props {
  logs: LogLine[];
  basalt: BasaltState | null;
  onControl: (kind: "load" | "unload" | "sleep" | "wake", model?: string) => void;
}

export function LogsPanel({ logs, basalt, onControl }: Props) {
  const endRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    endRef.current?.scrollIntoView({ block: "end" });
  }, [logs.length]);

  return (
    <div className="logs">
      <h2>Logs</h2>
      <div className="row">
        <button onClick={() => onControl("load", basalt?.model ?? undefined)}>Load</button>
        <button onClick={() => onControl("unload")}>Unload</button>
        <button onClick={() => onControl("sleep")}>Sleep</button>
        <button onClick={() => onControl("wake")}>Wake</button>
        {basalt && (
          <span className="hint">
            {basalt.running ? "running" : "stopped"} · {basalt.loaded ? `loaded ${basalt.model}` : "unloaded"} · port{" "}
            {basalt.port ?? "-"}
          </span>
        )}
      </div>
      <div className="log-list">
        {logs.map((line, i) => (
          <div key={i} className={`log-line ${line.level}`}>
            <span className="log-ts">{new Date(line.ts).toLocaleTimeString()}</span>
            <span className="log-level">{line.level.toUpperCase()}</span>
            <span className="log-text">{line.text}</span>
          </div>
        ))}
        <div ref={endRef} />
      </div>
    </div>
  );
}
