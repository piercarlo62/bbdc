import { useState } from "react";
import { TriggerBuilder } from "./TriggerBuilder";
import type { Skill } from "../types";

function Icon({ d, size = 18 }: { d: string; size?: number }) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={d} />
    </svg>
  );
}

const ICONS = {
  skills: "M12 3l9 5-9 5-9-5z M3 13l9 5 9-5",
  plus: "M12 5v14 M5 12h14",
  folderPlus: "M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z M12 11v6 M9 14h6",
  search: "M11 19a8 8 0 1 0 0-16 8 8 0 0 0 0 16z M21 21l-4.3-4.3",
  refresh: "M3 12a9 9 0 1 0 3-6.7L3 8 M3 3v5h5",
  pencil: "M4 20h4L19 9a2.8 2.8 0 0 0-4-4L4 16z M13 6l4 4",
  trash: "M4 7h16 M9 7V4h6v3 M6 7l1 13h10l1-13",
};

export interface SkillWorkspace {
  id: string;
  name: string;
}

interface Props {
  skills: Skill[];
  workspaces: SkillWorkspace[];
  onSave: (patch: Partial<Skill> & { id?: string }) => void;
  onToggle: (id: string, enabled: boolean) => void;
  onDelete: (id: string) => void;
  onAddFolder: () => void;
  onRefresh: () => void;
}

type Tab = "details" | "instructions";

export function SkillsPage({ skills, workspaces, onSave, onToggle, onDelete, onAddFolder, onRefresh }: Props) {
  const [query, setQuery] = useState("");
  const [tab, setTab] = useState<Tab>("details");
  const [editing, setEditing] = useState<Skill | null>(null);
  const [triggerRule, setTriggerRule] = useState("");
  const [confirmDelete, setConfirmDelete] = useState<Skill | null>(null);
  const [error, setError] = useState("");

  const needle = query.trim().toLowerCase();
  const visible = needle
    ? skills.filter((skill) => `${skill.name} ${skill.description} ${skill.triggers.join(" ")}`.toLowerCase().includes(needle))
    : skills;

  const openNew = () => {
    setTab("details");
    setEditing({ id: "", name: "", description: "", body: "", triggers: [], enabled: true, onlyIn: null, source: "created", createdAt: 0, updatedAt: 0 });
    setTriggerRule("");
    setError("");
  };

  const openEditor = (skill: Skill) => {
    setTab("details");
    setEditing({ ...skill });
    setTriggerRule(skill.triggerRule ?? (skill.triggers.length ? skill.triggers.join(" OR ") : ""));
    setError("");
  };

  const save = () => {
    if (!editing) return;
    onSave({
      id: editing.id || undefined,
      name: editing.name.trim(),
      description: editing.description.trim(),
      body: editing.body,
      triggerRule: triggerRule.trim(),
      triggers: triggerRule.trim() ? [] : editing.triggers,
      enabled: editing.enabled,
      onlyIn: editing.onlyIn,
    });
    setEditing(null);
  };

  const canSave = Boolean(editing && editing.name.trim() && editing.body.trim());

  return (
    <div className="skills-page">
      <div className="skills-head">
        <div className="skills-head__title">
          <h2>Skills</h2>
          <span>Manage your skills library</span>
        </div>
        <div className="skills-head__actions">
          <button type="button" className="primary" onClick={openNew}>
            <Icon d={ICONS.plus} size={16} /> New skill
          </button>
          <button type="button" onClick={onAddFolder}>
            <Icon d={ICONS.folderPlus} size={16} /> Add skill
          </button>
          <input
            className="skills-head__search"
            type="search"
            placeholder="Search skills..."
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
          <button type="button" className="skills-head__refresh" title="Refresh skills" onClick={onRefresh}>
            <Icon d={ICONS.refresh} size={16} />
          </button>
        </div>
      </div>

      <div className="skills-list">
        {visible.map((skill) => (
          <article key={skill.id} className={`skill-row ${skill.enabled ? "" : "skill-row--off"}`}>
            <span className="skill-row__icon">
              <Icon d={ICONS.skills} size={24} />
            </span>
            <div className="skill-row__copy">
              <h3>{skill.name}</h3>
              <p>{skill.description || "No description."}</p>
            </div>
            <div className="skill-row__actions">
              <button type="button" title={`Edit ${skill.name}`} onClick={() => openEditor(skill)}>
                <Icon d={ICONS.pencil} size={17} />
              </button>
              <button type="button" title={`Delete ${skill.name}`} onClick={() => setConfirmDelete(skill)}>
                <Icon d={ICONS.trash} size={17} />
              </button>
              <button
                type="button"
                role="switch"
                aria-checked={skill.enabled}
                className={`toggle ${skill.enabled ? "on" : ""}`}
                title={skill.enabled ? `Disable ${skill.name}` : `Enable ${skill.name}`}
                onClick={() => onToggle(skill.id, !skill.enabled)}
              >
                <span />
              </button>
            </div>
          </article>
        ))}
        {visible.length === 0 && (
          <p className="skills-empty">{needle ? "No matching skills." : "No skills yet. Write one or add a folder with a SKILL.md."}</p>
        )}
      </div>

      {confirmDelete && (
        <div className="dialog-layer" role="presentation">
          <div className="dialog" role="dialog" aria-modal="true" aria-label="Delete skill">
            <div className="dialog__head">
              <strong>Delete skill?</strong>
              <button type="button" className="dialog__close" onClick={() => setConfirmDelete(null)}>×</button>
            </div>
            <div className="dialog__body">
              <p>Remove “{confirmDelete.name}” from your library?</p>
            </div>
            <div className="dialog__actions">
              <button type="button" onClick={() => setConfirmDelete(null)}>Cancel</button>
              <button
                type="button"
                className="danger"
                onClick={() => {
                  onDelete(confirmDelete.id);
                  setConfirmDelete(null);
                }}
              >
                Delete skill
              </button>
            </div>
          </div>
        </div>
      )}

      {editing && (
        <div className="dialog-layer" role="presentation">
          <div className="dialog skill-editor" role="dialog" aria-modal="true" aria-label="Skill editor">
            <div className="dialog__head">
              <strong>{editing.id ? "Edit skill" : "New skill"}</strong>
              <button type="button" className="dialog__close" onClick={() => setEditing(null)}>×</button>
            </div>

            <div className="editor-tabs" role="tablist" aria-label="Skill editor sections">
              {(["details", "instructions"] as const).map((name) => (
                <button
                  key={name}
                  type="button"
                  role="tab"
                  aria-selected={tab === name}
                  className={tab === name ? "active" : ""}
                  onClick={() => setTab(name)}
                >
                  {name === "details" ? "Details" : "Instructions"}
                </button>
              ))}
            </div>

            <div className="dialog__body">
              {tab === "details" ? (
                <div className="stack">
                  <div className="skill-detail-grid">
                    <label className="field">
                      <span>Name</span>
                      <input value={editing.name} maxLength={120} onChange={(event) => setEditing({ ...editing, name: event.target.value })} />
                    </label>
                    <div className="field skill-enable">
                      <span>Enabled</span>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={editing.enabled}
                        className={`toggle ${editing.enabled ? "on" : ""}`}
                        onClick={() => setEditing({ ...editing, enabled: !editing.enabled })}
                      >
                        <span />
                      </button>
                    </div>
                  </div>
                  <label className="field">
                    <span>Description</span>
                    <textarea rows={2} maxLength={500} value={editing.description} onChange={(event) => setEditing({ ...editing, description: event.target.value })} />
                  </label>
                  <div className="skill-detail-grid">
                    <div className="field">
                      <span>Available in</span>
                      <select
                        value={editing.onlyIn ?? "all"}
                        onChange={(event) => setEditing({ ...editing, onlyIn: event.target.value === "all" ? null : event.target.value })}
                      >
                        <option value="all">All workspaces</option>
                        {workspaces.map((workspace) => (
                          <option key={workspace.id} value={workspace.id}>{workspace.name}</option>
                        ))}
                      </select>
                    </div>
                    <div className="field">
                      <span>Trigger rule</span>
                      <TriggerBuilder value={triggerRule} onChange={setTriggerRule} />
                      <small className="hint">Terms joined by AND or OR; naming the skill always triggers it too.</small>
                    </div>
                  </div>
                </div>
              ) : (
                <label className="field">
                  <span className="sr-only">Instructions</span>
                  <textarea
                    className="skill-instructions"
                    rows={10}
                    maxLength={64000}
                    value={editing.body}
                    onChange={(event) => setEditing({ ...editing, body: event.target.value })}
                  />
                </label>
              )}
              {error && <p className="hint">{error}</p>}
            </div>

            <div className="dialog__actions">
              {!canSave && <span className="hint">Add a name and instructions to save.</span>}
              <button type="button" onClick={() => setEditing(null)}>Cancel</button>
              <button type="button" className="primary" disabled={!canSave} onClick={save}>
                {editing.id ? "Save changes" : "Save skill"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
