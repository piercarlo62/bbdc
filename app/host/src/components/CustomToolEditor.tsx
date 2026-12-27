import { useState } from "react";
import type { CustomToolConfig } from "../types";

function Icon({ d, size = 16 }: { d: string; size?: number }) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={d} />
    </svg>
  );
}

const ICONS = {
  plus: "M12 5v14 M5 12h14",
  pencil: "M4 20h4L19 9a2.8 2.8 0 0 0-4-4L4 16z M13 6l4 4",
  trash: "M4 7h16 M9 7V4h6v3 M6 7l1 13h10l1-13",
};

interface Draft {
  name: string;
  description: string;
  kind: "instruction" | "command";
  command: string;
}

const blank = (): Draft => ({ name: "", description: "", kind: "instruction", command: "" });

interface Props {
  tools: CustomToolConfig[];
  onChange: (next: CustomToolConfig[]) => void;
  busy?: boolean;
}

export function CustomToolEditor({ tools, onChange, busy }: Props) {
  const [draft, setDraft] = useState<Draft | null>(null);
  const [editing, setEditing] = useState<number | null>(null);
  const [error, setError] = useState("");
  const [confirmRemove, setConfirmRemove] = useState<number | null>(null);

  const openEdit = (index: number) => {
    const tool = tools[index];
    setEditing(index);
    setDraft({ name: tool.name, description: tool.description, kind: tool.kind, command: tool.command ?? "" });
    setError("");
  };

  const openAdd = () => {
    setEditing(null);
    setDraft(blank());
    setError("");
  };

  const submit = () => {
    if (!draft || editing === null) return;
    if (!/^[A-Za-z][A-Za-z0-9 _-]{0,39}$/.test(draft.name.trim())) {
      setError("Give the tool a short name: letters, numbers, spaces or hyphens.");
      return;
    }
    if (!draft.description.trim()) {
      setError("Say what the tool does, in a sentence. The assistant reads this to decide when to use it.");
      return;
    }
    if (draft.kind === "command" && !draft.command.trim()) {
      setError("Enter the command to run.");
      return;
    }
    if (tools.some((tool, index) => index !== editing && tool.name === draft.name.trim())) {
      setError("That tool name is already used.");
      return;
    }
    const entry: CustomToolConfig = {
      name: draft.name.trim(),
      description: draft.description.trim(),
      kind: draft.kind,
      command: draft.kind === "command" ? draft.command.trim() : undefined,
      enabled: true,
    };
    const next = [...tools];
    next[editing] = entry;
    onChange(next);
    setDraft(null);
    setEditing(null);
  };

  return (
    <div className="stack">
      <div className="row" style={{ justifyContent: "space-between" }}>
        <span className="hint">Command tools run with the model’s text in MCV_INPUT; it is never spliced into the command line.</span>
        <button type="button" className="primary" onClick={openAdd}>
          <Icon d={ICONS.plus} size={15} /> Add a tool
        </button>
      </div>

      {tools.length ? (
        <div className="stack">
          {tools.map((tool, index) => (
            <div key={index} className="custom-row">
              <input value={tool.name} onChange={(event) => patch(index, { name: event.target.value })} placeholder="name" />
              <select value={tool.kind} onChange={(event) => patch(index, { kind: event.target.value as Draft["kind"] })}>
                <option value="instruction">instruction</option>
                <option value="command">command</option>
              </select>
              <input value={tool.description} onChange={(event) => patch(index, { description: event.target.value })} placeholder="description" />
              <label className="check">
                <input
                  type="checkbox"
                  checked={tool.enabled !== false}
                  onChange={(event) => patch(index, { enabled: event.target.checked })}
                />
                on
              </label>
              <button type="button" title={`Edit ${tool.name}`} disabled={busy} onClick={() => openEdit(index)}>
                <Icon d={ICONS.pencil} size={15} />
              </button>
              <button type="button" title={`Remove ${tool.name}`} disabled={busy} onClick={() => setConfirmRemove(index)}>
                <Icon d={ICONS.trash} size={15} />
              </button>
            </div>
          ))}
        </div>
      ) : (
        <div className="provider-empty">
          <Icon d={ICONS.plus} size={24} />
          <strong>No tools of your own yet</strong>
          <p className="hint">For example: “Write release notes in our house style”, or a command that checks your website is up.</p>
        </div>
      )}

      {confirmRemove !== null && (
        <div className="dialog-layer" role="presentation">
          <div className="dialog" role="dialog" aria-modal="true" aria-label="Remove this tool?">
            <div className="dialog__head">
              <strong>Remove this tool?</strong>
              <button type="button" className="dialog__close" onClick={() => setConfirmRemove(null)}>×</button>
            </div>
            <div className="dialog__body">
              <p>{tools[confirmRemove] ? `“${tools[confirmRemove].name}” will no longer be available to the assistant.` : null}</p>
            </div>
            <div className="dialog__actions">
              <button type="button" onClick={() => setConfirmRemove(null)}>Keep it</button>
              <button
                type="button"
                className="danger"
                onClick={() => {
                  onChange(tools.filter((_, index) => index !== confirmRemove));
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
          <div className="dialog" role="dialog" aria-modal="true" aria-label={editing === null ? "Add a tool" : "Edit tool"}>
            <div className="dialog__head">
              <strong>{editing === null ? "Add a tool" : "Edit tool"}</strong>
              <button type="button" className="dialog__close" onClick={() => { setDraft(null); setEditing(null); }}>×</button>
            </div>
            <div className="dialog__body">
              <div className="stack">
                <label className="field">
                  <span>Name</span>
                  <input value={draft.name} maxLength={40} onChange={(event) => setDraft({ ...draft, name: event.target.value })} placeholder="For example: Release notes" spellCheck={false} />
                </label>
                <label className="field">
                  <span>What it does</span>
                  <input value={draft.description} maxLength={200} onChange={(event) => setDraft({ ...draft, description: event.target.value })} placeholder="One sentence. The assistant reads it to decide when to use the tool." />
                </label>
                <div className="field">
                  <span>How it works</span>
                  <select value={draft.kind} onChange={(event) => setDraft({ ...draft, kind: event.target.value as Draft["kind"] })}>
                    <option value="instruction">Follow my instructions</option>
                    <option value="command">Run a command</option>
                  </select>
                </div>
                {draft.kind === "command" && (
                  <>
                    <label className="field">
                      <span>Command to run</span>
                      <input value={draft.command} onChange={(event) => setDraft({ ...draft, command: event.target.value })} placeholder="For example: curl -I https://example.com" spellCheck={false} />
                    </label>
                    <p className="hint">The assistant can pass text to the command. The command reads it from the MCV_INPUT setting. Its printed output goes back to the assistant.</p>
                  </>
                )}
                {error && <p className="hint" role="alert">{error}</p>}
              </div>
            </div>
            <div className="dialog__actions">
              {!draft.name.trim() && <span className="hint">Add a name to save.</span>}
              <button type="button" onClick={() => { setDraft(null); setEditing(null); }}>Cancel</button>
              <button type="button" className="primary" disabled={busy || !draft.name.trim() || !draft.description.trim()} onClick={submit}>
                {editing === null ? "Save tool" : "Save changes"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );

  function patch(index: number, change: Partial<CustomToolConfig>) {
    const next = tools.map((tool, i) => (i === index ? { ...tool, ...change } : tool));
    onChange(next);
  }
}
