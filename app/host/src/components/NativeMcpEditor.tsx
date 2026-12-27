import { useState } from "react";
import type { McpServerConfig, McpStatus } from "../types";

function Icon({ d, size = 16 }: { d: string; size?: number }) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={d} />
    </svg>
  );
}

const ICONS = {
  plus: "M12 5v14 M5 12h14",
};

interface Draft {
  id: string;
  name: string;
  description: string;
  transport: "command" | "url";
  address: string;
  args: string;
  advanced: string;
}

/** One line that says how the server is reached, for the list row. */
function serverSummary(server: McpServerConfig): string {
  if (server.url) return `HTTP ${server.url}`;
  const parts = [server.command, ...(server.args ?? [])].filter(Boolean);
  return `stdio ${parts.join(" ")}`;
}

const blank = (): Draft => ({ id: "", name: "", description: "", transport: "command", address: "", args: "", advanced: "{}" });

interface Props {
  servers: Record<string, McpServerConfig>;
  onChange: (next: Record<string, McpServerConfig>) => void;
  busy?: boolean;
  status?: McpStatus[];
}

export function NativeMcpEditor({ servers, onChange, busy, status = [] }: Props) {
  const [draft, setDraft] = useState<Draft | null>(null);
  const [error, setError] = useState("");
  const [confirmRemove, setConfirmRemove] = useState<string | null>(null);

  const openEdit = (id: string) => {
    const server = servers[id] ?? {};
    setDraft({
      id,
      name: id,
      description: server.description ?? "",
      transport: server.url ? "url" : "command",
      address: server.url ?? server.command ?? "",
      args: (server.args ?? []).join("\n"),
      advanced: JSON.stringify(
        Object.fromEntries(Object.entries(server).filter(([key]) => !["url", "command", "args", "disabled", "description"].includes(key))),
        null,
        2,
      ),
    });
    setError("");
  };

  const openAdd = () => {
    setDraft(blank());
    setError("");
  };

  const save = () => {
    if (!draft) return;
    if (!/^[A-Za-z][A-Za-z0-9 _-]{0,39}$/.test(draft.name.trim())) {
      setError("Give the server a short name: letters, numbers, spaces or hyphens.");
      return;
    }
    if (Object.keys(servers).some((name) => name === draft.name.trim() && name !== draft.id)) {
      setError("That server name is already used.");
      return;
    }
    if (!draft.address.trim()) {
      setError("Enter the server URL or program.");
      return;
    }
    let advanced: Record<string, unknown> = {};
    try {
      advanced = JSON.parse(draft.advanced || "{}");
      if (typeof advanced !== "object" || Array.isArray(advanced)) throw new Error();
    } catch {
      setError("Fix the advanced JSON (environment, headers and working folder).");
      return;
    }
    const next = { ...servers };
    if (draft.id) delete next[draft.id];
    const description = draft.description.trim() || undefined;
    next[draft.name.trim()] = {
      ...(advanced as Partial<McpServerConfig>),
      ...(description ? { description } : {}),
      ...(draft.transport === "url"
        ? { url: draft.address.trim() }
        : { command: draft.address.trim(), args: draft.args.split("\n").map((line) => line.trim()).filter(Boolean) }),
      disabled: servers[draft.id ?? ""]?.disabled ?? false,
    };
    onChange(next);
    setDraft(null);
  };

  const statusOf = (name: string) => status.find((entry) => entry.name === name);

  return (
    <div className="stack">
      <div className="row" style={{ justifyContent: "space-between" }}>
        <span className="hint">Tools are named mcp__server__tool and ask in Manual mode.</span>
        <button type="button" className="primary" onClick={openAdd}>
          <Icon d={ICONS.plus} size={15} /> Add tool server
        </button>
      </div>

      {Object.entries(servers).map(([id, server]) => {
        const state = statusOf(id);
        return (
          <div key={id} className="mcp-row">
            <span className="mcp-row__copy">
              <strong>{id}</strong>
              <small title={server.description ?? serverSummary(server)}>
                {(server.description?.trim() || serverSummary(server))} · Tool server
                {state ? (state.ready ? ` · ${state.tools} tools` : ` · ${state.error ?? "not started"}`) : ""}
              </small>
            </span>
            <span className="mcp-row__actions">
              <button type="button" disabled={busy} onClick={() => openEdit(id)}>
                Edit
              </button>
              <button type="button" disabled={busy} onClick={() => setConfirmRemove(id)}>
                Remove
              </button>
              <button
                type="button"
                role="switch"
                aria-checked={!server.disabled}
                aria-label={`${id} on or off`}
                className={`toggle ${server.disabled ? "" : "on"}`}
                disabled={busy}
                onClick={() => update(id, { disabled: !server.disabled })}
              >
                <span />
              </button>
            </span>
          </div>
        );
      })}

      {confirmRemove && (
        <div className="dialog-layer" role="presentation">
          <div className="dialog" role="dialog" aria-modal="true" aria-label="Remove tool server">
            <div className="dialog__head">
              <strong>Remove tool server?</strong>
              <button type="button" className="dialog__close" onClick={() => setConfirmRemove(null)}>×</button>
            </div>
            <div className="dialog__body">
              <p>“{confirmRemove}” will no longer be available to the assistant.</p>
            </div>
            <div className="dialog__actions">
              <button type="button" onClick={() => setConfirmRemove(null)}>Keep it</button>
              <button
                type="button"
                className="danger"
                onClick={() => {
                  const next = { ...servers };
                  delete next[confirmRemove];
                  onChange(next);
                  setConfirmRemove(null);
                }}
              >
                Remove
              </button>
            </div>
          </div>
        </div>
      )}

      {draft && (
        <div className="dialog-layer" role="presentation">
          <div className="dialog" role="dialog" aria-modal="true" aria-label={draft.id ? "Edit tool server" : "Add tool server"}>
            <div className="dialog__head">
              <strong>{draft.id ? "Edit tool server" : "Add tool server"}</strong>
              <button type="button" className="dialog__close" onClick={() => setDraft(null)}>×</button>
            </div>
            <div className="dialog__body">
              <div className="stack">
                <label className="field">
                  <span>Name</span>
                  <input value={draft.name} maxLength={40} onChange={(event) => setDraft({ ...draft, name: event.target.value })} placeholder="files or search" />
                </label>
                <label className="field">
                  <span>What it does</span>
                  <input
                    value={draft.description}
                    maxLength={160}
                    onChange={(event) => setDraft({ ...draft, description: event.target.value })}
                    placeholder="For example: automate web browsers to test pages and extract data"
                  />
                </label>
                <label className="field">
                  <span>Transport</span>
                  <select value={draft.transport} onChange={(event) => setDraft({ ...draft, transport: event.target.value as Draft["transport"] })}>
                    <option value="command">Local program</option>
                    <option value="url">HTTP server</option>
                  </select>
                </label>
                <label className="field">
                  <span>{draft.transport === "url" ? "Server URL" : "Program"}</span>
                  <input value={draft.address} onChange={(event) => setDraft({ ...draft, address: event.target.value })} placeholder={draft.transport === "url" ? "http://127.0.0.1:3000/mcp" : "npx, uvx or python"} />
                </label>
                {draft.transport === "command" && (
                  <label className="field">
                    <span>Arguments · one per line</span>
                    <textarea rows={4} value={draft.args} onChange={(event) => setDraft({ ...draft, args: event.target.value })} placeholder={"-y\n@modelcontextprotocol/server-filesystem\n/your/folder"} />
                  </label>
                )}
                <details>
                  <summary>Credentials &amp; environment</summary>
                  <textarea rows={5} value={draft.advanced} onChange={(event) => setDraft({ ...draft, advanced: event.target.value })} spellCheck={false} />
                  <p className="hint">Use env, headers and cwd here. Existing credentials are masked and retained when you keep the mask.</p>
                </details>
                {error && <p className="hint" role="alert">{error}</p>}
              </div>
            </div>
            <div className="dialog__actions">
              {!draft.address.trim() && <span className="hint">Add a name and a URL or program to save.</span>}
              <button type="button" onClick={() => setDraft(null)}>Cancel</button>
              <button type="button" className="primary" disabled={busy || !draft.name.trim()} onClick={save}>
                {draft.id ? "Save changes" : "Add to settings"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );

  function update(id: string, patch: Partial<McpServerConfig>) {
    const next = { ...servers };
    if (next[id]) Object.assign(next[id], patch);
    onChange(next);
  }
}
