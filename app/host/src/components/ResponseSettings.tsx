import { useEffect, useState } from "react";
import type { Chat, ChatResponseSettings, Skill } from "../types";

const DEFAULTS: Required<ChatResponseSettings> = {
  temperature: 0.6,
  topP: 0.95,
  topK: 40,
  repetitionPenalty: 1.05,
  seed: -1,
  maxTokens: 0,
};

type Tab = "sampling" | "advanced" | "tools" | "skills";

export interface ChatSelection {
  /** Tool names for this chat; an empty array means every registered tool. */
  tools: string[];
  /** Skill ids for this chat; an empty array means every globally enabled skill. */
  skills: string[];
  skillEdits: Array<{ id: string; triggerRule: string; stateless: boolean }>;
}

interface Props {
  open: boolean;
  chat: Chat;
  /** Every tool currently registered in the host. */
  tools?: string[];
  /** Every skill known to the app; only enabled ones can be chosen. */
  skills?: Skill[];
  onClose: () => void;
  onSave: (response: ChatResponseSettings, selection: ChatSelection) => void;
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

export function ResponseSettings({ open, chat, tools = [], skills = [], onClose, onSave }: Props) {
  const [tab, setTab] = useState<Tab>("sampling");
  const [local, setLocal] = useState<ChatResponseSettings>({});
  const [allTools, setAllTools] = useState(true);
  const [selectedTools, setSelectedTools] = useState<string[]>([]);
  const [allSkills, setAllSkills] = useState(true);
  const [selectedSkills, setSelectedSkills] = useState<string[]>([]);
  const [skillDraft, setSkillDraft] = useState<Record<string, { triggerRule: string; stateless: boolean }>>({});

  const enabledSkills = skills.filter((skill) => skill.enabled && skill.body.trim());

  useEffect(() => {
    if (!open) return;
    setTab("sampling");
    setLocal({ ...chat.response });
    setAllTools(!(chat.tools && chat.tools.length));
    setSelectedTools(chat.tools ?? []);
    setAllSkills(!(chat.skills && chat.skills.length));
    setSelectedSkills(chat.skills ?? []);
    const drafts: Record<string, { triggerRule: string; stateless: boolean }> = {};
    for (const skill of enabledSkills) {
      drafts[skill.id] = { triggerRule: skill.triggerRule ?? "", stateless: skill.stateless ?? false };
    }
    setSkillDraft(drafts);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, chat.id, chat.response, chat.tools, chat.skills, skills]);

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

  const toolsSelection = allTools ? [] : selectedTools;
  const skillsSelection = allSkills ? [] : selectedSkills;
  const skillEdits = enabledSkills
    .map((skill) => {
      const draft = skillDraft[skill.id];
      if (!draft) return null;
      const triggerRule = draft.triggerRule.trim();
      const stateless = draft.stateless;
      if (triggerRule === (skill.triggerRule ?? "") && stateless === (skill.stateless ?? false)) return null;
      return { id: skill.id, triggerRule, stateless };
    })
    .filter((edit): edit is { id: string; triggerRule: string; stateless: boolean } => edit !== null);

  const dirty =
    JSON.stringify(local) !== JSON.stringify(chat.response ?? {}) ||
    JSON.stringify(toolsSelection) !== JSON.stringify(chat.tools ?? []) ||
    JSON.stringify(skillsSelection) !== JSON.stringify(chat.skills ?? []) ||
    skillEdits.length > 0;

  const set = (key: keyof ChatResponseSettings, setting: number | boolean) => setLocal((current) => ({ ...current, [key]: setting }));

  const reset = () => {
    setLocal({ ...DEFAULTS });
    setAllTools(true);
    setSelectedTools([]);
    setAllSkills(true);
    setSelectedSkills([]);
    const drafts: Record<string, { triggerRule: string; stateless: boolean }> = {};
    for (const skill of enabledSkills) {
      drafts[skill.id] = { triggerRule: skill.triggerRule ?? "", stateless: skill.stateless ?? false };
    }
    setSkillDraft(drafts);
  };

  const save = () => {
    onSave({ ...DEFAULTS, ...local }, { tools: toolsSelection, skills: skillsSelection, skillEdits });
    onClose();
  };

  const toggle = (list: string[], setList: (next: string[]) => void, value: string) =>
    setList(list.includes(value) ? list.filter((entry) => entry !== value) : [...list, value]);

  return (
    <div className="dialog-layer" role="presentation">
      <div className="dialog response-settings" role="dialog" aria-modal="true" aria-label="Response settings">
        <div className="dialog__head">
          <strong>Response settings</strong>
          <button type="button" className="dialog__close" title="Close" onClick={onClose}>×</button>
        </div>

        <div className="editor-tabs" role="tablist" aria-label="Response settings sections">
          {(["sampling", "advanced", "tools", "skills"] as const).map((name) => (
            <button
              key={name}
              type="button"
              role="tab"
              aria-selected={tab === name}
              className={tab === name ? "active" : ""}
              onClick={() => setTab(name)}
            >
              {name === "sampling" ? "Sampling" : name === "advanced" ? "Advanced" : name === "tools" ? "Tools" : "Skills"}
            </button>
          ))}
        </div>

        <div className="dialog__body">
          {tab === "sampling" && (
            <div className="stack">
              <Slider id="temperature" label="Temperature" min={0} max={2} step={0.05} hint="Lower is focused; higher is more varied." value={value("temperature")} onChange={(v) => set("temperature", v)} />
              <Slider id="topP" label="Top-p" min={0} max={1} step={0.01} hint="Limits sampling to the most likely vocabulary." value={value("topP")} onChange={(v) => set("topP", v)} />
              <Slider id="topK" label="Top-k" min={0} max={200} step={1} hint="Candidate tokens. Zero removes this limit." value={value("topK")} onChange={(v) => set("topK", v)} />
            </div>
          )}

          {tab === "advanced" && (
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

          {tab === "tools" && (
            <div className="stack">
              <p className="hint">
                This chat can use {toolsSelection.length === 0 ? `all ${tools.length} registered tools` : `${toolsSelection.length} of ${tools.length} tools`}.
                With no selection every registered tool is offered to the model; a selection hides the others from this chat completely.
              </p>
              <label className="check-row">
                <input type="checkbox" checked={allTools} onChange={(event) => setAllTools(event.target.checked)} />
                All tools
              </label>
              {!allTools && (
                <div className="check-grid">
                  {tools.map((name) => (
                    <label key={name} className="check-row">
                      <input
                        type="checkbox"
                        checked={selectedTools.includes(name)}
                        onChange={() => toggle(selectedTools, setSelectedTools, name)}
                      />
                      {name}
                    </label>
                  ))}
                </div>
              )}
            </div>
          )}

          {tab === "skills" && (
            <div className="stack">
              <p className="hint">
                This chat can use {skillsSelection.length === 0 ? `all ${enabledSkills.length} enabled skills` : `${skillsSelection.length} of ${enabledSkills.length} enabled skills`}.
                A skill fires when its rule matches the message, or when its name is called out. Rules use AND / OR, parentheses and quoted phrases, for example
                <code>spelling AND "email"</code>. Stateless skills answer from the current message alone, without the chat history.
              </p>
              <label className="check-row">
                <input type="checkbox" checked={allSkills} onChange={(event) => setAllSkills(event.target.checked)} />
                All skills
              </label>
              <div className="stack">
                {enabledSkills.map((skill) => {
                  const included = allSkills || selectedSkills.includes(skill.id);
                  const draft = skillDraft[skill.id] ?? { triggerRule: "", stateless: false };
                  return (
                    <div key={skill.id} className="skill-config">
                      <div className="skill-config__head">
                        <label className="check-row">
                          <input
                            type="checkbox"
                            checked={included}
                            disabled={allSkills}
                            onChange={() => toggle(selectedSkills, setSelectedSkills, skill.id)}
                          />
                          {skill.name}
                        </label>
                        <label className="check-row">
                          <input
                            type="checkbox"
                            checked={draft.stateless}
                            disabled={!included}
                            onChange={(event) =>
                              setSkillDraft((current) => ({
                                ...current,
                                [skill.id]: { ...draft, stateless: event.target.checked },
                              }))
                            }
                          />
                          Stateless
                        </label>
                      </div>
                      <input
                        type="text"
                        className="skill-config__rule"
                        placeholder='Trigger rule, e.g. spelling AND "email"'
                        value={draft.triggerRule}
                        disabled={!included}
                        onChange={(event) =>
                          setSkillDraft((current) => ({
                            ...current,
                            [skill.id]: { ...draft, triggerRule: event.target.value },
                          }))
                        }
                      />
                    </div>
                  );
                })}
                {enabledSkills.length === 0 && <p className="hint">No enabled skills. Create one in the Skills page.</p>}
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
