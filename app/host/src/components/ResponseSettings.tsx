import { useEffect, useState } from "react";
import type { Chat, ChatResponseSettings, Skill } from "../types";
import { TriggerBuilder } from "./TriggerBuilder";

const DEFAULTS: Required<ChatResponseSettings> = {
  temperature: 0.6,
  topP: 0.95,
  topK: 40,
  repetitionPenalty: 1.05,
  seed: -1,
  maxTokens: 0,
};

type Tab = "sampling" | "advanced" | "tools" | "skills";

/** One skill's chat-level overrides: a custom trigger rule and the stateless switch. */
interface SkillOverride {
  useRule: boolean;
  rule: string;
  stateless: -1 | 0 | 1;
}

export interface ChatSelection {
  /** Tool names for this chat; an empty array means every registered tool. */
  tools: string[];
  /** Skill ids for this chat; an empty array means every globally enabled skill. */
  skills: string[];
  /** Per-skill overrides stored on the chat. */
  skillSettings: Record<string, { rule?: string; stateless?: boolean }>;
}

interface Props {
  open: boolean;
  chat: Chat;
  /** Every tool currently registered in the host. */
  tools?: string[];
  /** Tools grouped the way the UI shows them, for example one Playwright entry. */
  toolGroups?: Array<{ name: string; description?: string | null; tools: string[] }>;
  /** Configured MCP servers and whether they are running, so a missing group can be explained. */
  toolServers?: Array<{ name: string; ready: boolean; tools: number; error: string | null; disabled: boolean }>;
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

export function ResponseSettings({ open, chat, tools = [], toolGroups = [], toolServers = [], skills = [], onClose, onSave }: Props) {
  const [tab, setTab] = useState<Tab>("sampling");
  const [local, setLocal] = useState<ChatResponseSettings>({});
  const [allTools, setAllTools] = useState(true);
  const [selectedTools, setSelectedTools] = useState<string[]>([]);
  const [allSkills, setAllSkills] = useState(true);
  const [selectedSkills, setSelectedSkills] = useState<string[]>([]);
  const [overrides, setOverrides] = useState<Record<string, SkillOverride>>({});

  const enabledSkills = skills.filter((skill) => skill.enabled && skill.body.trim());

  useEffect(() => {
    if (!open) return;
    setTab("sampling");
    setLocal({ ...chat.response });
    setAllTools(!(chat.tools && chat.tools.length));
    setSelectedTools(chat.tools ?? []);
    setAllSkills(!(chat.skills && chat.skills.length));
    setSelectedSkills(chat.skills ?? []);
    const next: Record<string, SkillOverride> = {};
    for (const skill of enabledSkills) {
      const stored = chat.skillSettings?.[skill.id];
      next[skill.id] = {
        useRule: typeof stored?.rule === "string" && stored.rule.trim() !== "",
        rule: stored?.rule ?? "",
        stateless: stored?.stateless === true ? 1 : stored?.stateless === false ? 0 : -1,
      };
    }
    setOverrides(next);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, chat.id, chat.response, chat.tools, chat.skills, chat.skillSettings, skills]);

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
  const skillSettings: ChatSelection["skillSettings"] = {};
  for (const skill of enabledSkills) {
    const override = overrides[skill.id];
    if (!override) continue;
    const entry: { rule?: string; stateless?: boolean } = {};
    if (override.useRule) {
      const rule = override.rule.trim();
      if (rule) entry.rule = rule;
    }
    if (override.stateless === 1) entry.stateless = true;
    if (override.stateless === 0) entry.stateless = false;
    if (entry.rule !== undefined || entry.stateless !== undefined) skillSettings[skill.id] = entry;
  }

  const toolsChanged = JSON.stringify(toolsSelection) !== JSON.stringify(chat.tools ?? []);
  const skillsChanged = JSON.stringify(skillsSelection) !== JSON.stringify(chat.skills ?? []);
  const settingsChanged = JSON.stringify(skillSettings) !== JSON.stringify(chat.skillSettings ?? {});

  const dirty =
    JSON.stringify(local) !== JSON.stringify(chat.response ?? {}) ||
    toolsChanged ||
    skillsChanged ||
    settingsChanged;

  const set = (key: keyof ChatResponseSettings, setting: number | boolean) => setLocal((current) => ({ ...current, [key]: setting }));

  const reset = () => {
    setLocal({ ...DEFAULTS });
    setAllTools(true);
    setSelectedTools([]);
    setAllSkills(true);
    setSelectedSkills([]);
    const next: Record<string, SkillOverride> = {};
    for (const skill of enabledSkills) {
      next[skill.id] = { useRule: false, rule: "", stateless: -1 };
    }
    setOverrides(next);
  };

  const save = () => {
    onSave({ ...DEFAULTS, ...local }, { tools: toolsSelection, skills: skillsSelection, skillSettings });
    onClose();
  };

  const toggle = (list: string[], setList: (next: string[]) => void, value: string) =>
    setList(list.includes(value) ? list.filter((entry) => entry !== value) : [...list, value]);

  const toggleGroup = (group: { tools: string[] }, checked: boolean) => {
    setSelectedTools((current) => {
      const members = new Set(group.tools);
      const kept = current.filter((name) => !members.has(name));
      return checked ? [...kept, ...group.tools] : kept;
    });
  };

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
                Tools are grouped as they appear to you — an MCP server such as Playwright is one entry.
              </p>
              <label className="check-row">
                <input type="checkbox" checked={allTools} onChange={(event) => setAllTools(event.target.checked)} />
                All tools
              </label>
              {!allTools && (
                <div className="check-grid">
                  {toolGroups.map((group) => {
                    const selected = group.tools.every((name) => selectedTools.includes(name));
                    const partial = !selected && group.tools.some((name) => selectedTools.includes(name));
                    return (
                      <label key={group.name} className="tool-group">
                        <span className="check-row">
                          <input
                            type="checkbox"
                            checked={selected}
                            ref={(input) => {
                              if (input) input.indeterminate = partial;
                            }}
                            onChange={(event) => toggleGroup(group, event.target.checked)}
                          />
                          <span className="tool-group__name">
                            {group.name}
                            {group.tools.length > 1 ? ` (${group.tools.length} tools)` : ""}
                          </span>
                        </span>
                        <span className="hint tool-group__members">{group.tools.slice(0, 4).join(", ")}{group.tools.length > 4 ? "…" : ""}</span>
                      </label>
                    );
                  })}
                </div>
              )}
              {toolServers.length > 0 && (
                <div className="stack">
                  <p className="hint">MCP servers</p>
                  {toolServers.map((server) => (
                    <p
                      key={server.name}
                      className={server.ready ? "hint" : "hint warn"}
                      title={server.error ?? undefined}
                    >
                      {server.name}:{" "}
                      {server.disabled ? "disabled" : server.ready ? `${server.tools} tools connected` : "not connected"}
                      {server.error ? ` — ${server.error}` : ""}
                    </p>
                  ))}
                </div>
              )}
            </div>
          )}

          {tab === "skills" && (
            <div className="stack">
              <p className="hint">
                This chat can use {skillsSelection.length === 0 ? `all ${enabledSkills.length} enabled skills` : `${skillsSelection.length} of ${enabledSkills.length} enabled skills`}.
                A chat's own trigger rule replaces the skill's global rule; Stateless answers from the current
                message alone instead of the chat history.
              </p>
              <label className="check-row">
                <input type="checkbox" checked={allSkills} onChange={(event) => setAllSkills(event.target.checked)} />
                All skills
              </label>
              <div className="stack">
                {enabledSkills.map((skill) => {
                  const included = allSkills || selectedSkills.includes(skill.id);
                  const override = overrides[skill.id] ?? { useRule: false, rule: "", stateless: -1 as const };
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
                      </div>
                      <label className="check-row">
                        <input
                          type="checkbox"
                          checked={override.useRule}
                          disabled={!included}
                          onChange={(event) =>
                            setOverrides((current) => ({
                              ...current,
                              [skill.id]: { ...override, useRule: event.target.checked },
                            }))
                          }
                        />
                        Override the skill's trigger rule
                      </label>
                      <TriggerBuilder
                        value={override.useRule ? override.rule : skill.triggerRule ?? ""}
                        disabled={!included || !override.useRule}
                        onChange={(rule) =>
                          setOverrides((current) => ({
                            ...current,
                            [skill.id]: { ...override, rule },
                          }))
                        }
                      />
                      <label className="field">
                        <span>Stateless</span>
                        <select
                          value={String(override.stateless)}
                          disabled={!included}
                          onChange={(event) =>
                            setOverrides((current) => ({
                              ...current,
                              [skill.id]: { ...override, stateless: Number(event.target.value) as -1 | 0 | 1 },
                            }))
                          }
                        >
                          <option value="-1">Follow the skill</option>
                          <option value="1">Always on</option>
                          <option value="0">Always off</option>
                        </select>
                        <small className="hint">On: answer from the current message alone, without the chat history.</small>
                      </label>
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
