import { useEffect, useState } from "react";
import type { Chat, ChatResponseSettings } from "../types";

const DEFAULTS: Required<ChatResponseSettings> = {
  temperature: 0.6,
  topP: 0.95,
  topK: 40,
  repetitionPenalty: 1.05,
  seed: -1,
  maxTokens: 0,
};

type Tab = "sampling" | "advanced";

interface Props {
  open: boolean;
  chat: Chat;
  onClose: () => void;
  onSave: (response: ChatResponseSettings) => void;
}

function Slider({
  id,
  label,
  min,
  max,
  step,
  hint,
  value,
  onChange,
}: {
  id: string;
  label: string;
  min: number;
  max: number;
  step: number;
  hint: string;
  value: number;
  onChange: (value: number) => void;
}) {
  return (
    <div className="sampling-field">
      <div className="sampling-field__head">
        <label htmlFor={id}>{label}</label>
        <output htmlFor={id}>{step < 1 ? value.toFixed(2) : String(Math.round(value))}</output>
      </div>
      <input id={id} type="range" min={min} max={max} step={step} value={value} onChange={(event) => onChange(Number(event.target.value))} />
      <p className="hint">{hint}</p>
    </div>
  );
}

export function ResponseSettings({ open, chat, onClose, onSave }: Props) {
  const [tab, setTab] = useState<Tab>("sampling");
  const [local, setLocal] = useState<ChatResponseSettings>({});

  useEffect(() => {
    if (!open) return;
    setTab("sampling");
    setLocal({ ...chat.response });
  }, [open, chat.id, chat.response]);

  if (!open) return null;

  const value = (key: keyof ChatResponseSettings): number => {
    const current = local[key];
    if (typeof current === "number") return current;
    const fallback = chat.response?.[key];
    if (typeof fallback === "number") return fallback;
    return DEFAULTS[key] as number;
  };

  const numberValue = (key: "seed" | "maxTokens"): number => {
    const current = local[key];
    if (typeof current === "number") return current;
    return DEFAULTS[key];
  };

  const dirty = JSON.stringify(local) !== JSON.stringify(chat.response ?? {});

  const set = (key: keyof ChatResponseSettings, setting: number | boolean) => setLocal((current) => ({ ...current, [key]: setting }));

  const reset = () => setLocal({ ...DEFAULTS });

  const save = () => {
    onSave({ ...DEFAULTS, ...local });
    onClose();
  };

  return (
    <div className="dialog-layer" role="presentation">
      <div className="dialog response-settings" role="dialog" aria-modal="true" aria-label="Response settings">
        <div className="dialog__head">
          <strong>Response settings</strong>
          <button type="button" className="dialog__close" title="Close" onClick={onClose}>×</button>
        </div>

        <div className="editor-tabs" role="tablist" aria-label="Response settings sections">
          {(["sampling", "advanced"] as const).map((name) => (
            <button
              key={name}
              type="button"
              role="tab"
              aria-selected={tab === name}
              className={tab === name ? "active" : ""}
              onClick={() => setTab(name)}
            >
              {name === "sampling" ? "Sampling" : "Advanced"}
            </button>
          ))}
        </div>

        <div className="dialog__body">
          {tab === "sampling" ? (
            <div className="stack">
              <Slider id="temperature" label="Temperature" min={0} max={2} step={0.05} hint="Lower is focused; higher is more varied." value={value("temperature")} onChange={(v) => set("temperature", v)} />
              <Slider id="topP" label="Top-p" min={0} max={1} step={0.01} hint="Limits sampling to the most likely vocabulary." value={value("topP")} onChange={(v) => set("topP", v)} />
              <Slider id="topK" label="Top-k" min={0} max={200} step={1} hint="Candidate tokens. Zero removes this limit." value={value("topK")} onChange={(v) => set("topK", v)} />
            </div>
          ) : (
            <div className="stack">
              <Slider id="repetitionPenalty" label="Repetition penalty" min={0.5} max={3} step={0.01} hint="Above 1 discourages repeated text." value={value("repetitionPenalty")} onChange={(v) => set("repetitionPenalty", v)} />
              <div className="sampling-number-grid">
                <label className="field">
                  <span>Seed</span>
                  <input type="number" min={-1} step={1} value={numberValue("seed")} onChange={(event) => set("seed", Number(event.target.value))} />
                  <small className="hint">−1 chooses a random seed.</small>
                </label>
                <label className="field">
                  <span>Max output tokens</span>
                  <input type="number" min={0} step={1} value={numberValue("maxTokens")} onChange={(event) => set("maxTokens", Number(event.target.value))} />
                  <small className="hint">0 uses the engine default.</small>
                </label>
              </div>
            </div>
          )}
        </div>

        <div className="dialog__actions">
          <button type="button" onClick={reset} disabled={!dirty}>Reset defaults</button>
          <button type="button" onClick={onClose}>Cancel</button>
          <button type="button" className="primary" onClick={save} disabled={!dirty}>Save changes</button>
        </div>
      </div>
    </div>
  );
}
