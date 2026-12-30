import { useState } from "react";

/**
 * Builds a trigger rule from structured rows instead of free text: terms combined with AND (all)
 * or OR (any). The stored value stays the rule string ("spelling AND \"email\""), so the global
 * skill and a chat's override share the same format.
 */
export function TriggerBuilder({
  value,
  onChange,
  disabled,
}: {
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean;
}) {
  const [draft, setDraft] = useState("");
  const parsed = parseExpression(value);

  const commit = (mode: "all" | "any", terms: string[]) => {
    const clean = terms.map((term) => term.trim()).filter(Boolean);
    onChange(clean.length === 0 ? "" : clean.join(mode === "all" ? " AND " : " OR "));
  };

  const addTerm = () => {
    const term = draft.trim();
    if (!term) return;
    setDraft("");
    commit(parsed.mode, [...parsed.terms, term]);
  };

  return (
    <div className={`trigger-builder${disabled ? " trigger-builder--disabled" : ""}`}>
      <div className="trigger-builder__mode">
        <label className="check-row">
          <input
            type="radio"
            checked={parsed.mode === "all"}
            disabled={disabled}
            onChange={() => commit("all", parsed.terms)}
          />
          Match all of these terms (AND)
        </label>
        <label className="check-row">
          <input
            type="radio"
            checked={parsed.mode === "any"}
            disabled={disabled}
            onChange={() => commit("any", parsed.terms)}
          />
          Match any of these terms (OR)
        </label>
      </div>
      {parsed.terms.map((term, index) => (
        <div key={`${term}-${index}`} className="trigger-builder__row">
          <input
            type="text"
            value={term}
            disabled={disabled}
            onChange={(event) =>
              commit(parsed.mode, parsed.terms.map((entry, at) => (at === index ? event.target.value : entry)))
            }
          />
          <button type="button" className="trigger-builder__remove" title="Remove term" disabled={disabled} onClick={() => commit(parsed.mode, parsed.terms.filter((_, at) => at !== index))}>
            ×
          </button>
        </div>
      ))}
      <div className="trigger-builder__row">
        <input
          type="text"
          value={draft}
          placeholder="Term or phrase"
          disabled={disabled}
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              event.preventDefault();
              addTerm();
            }
          }}
        />
        <button type="button" className="trigger-builder__add" disabled={disabled} onClick={addTerm}>
          Add term
        </button>
      </div>
      {parsed.terms.length === 0 && <p className="hint">No terms: the skill only fires when its name is called out.</p>}
    </div>
  );
}

/** Read a stored rule back into terms plus the operator that joins them. */
export function parseExpression(value: string): { mode: "all" | "any"; terms: string[] } {
  const expression = value.trim();
  if (!expression) return { mode: "all", terms: [] };
  const pieces = expression.replace(/[()]/g, " ").split(/\s+(AND|OR)\s+/i).filter(Boolean);
  const mode = pieces.find((piece) => /^OR$/i.test(piece)) && !pieces.some((piece) => /^AND$/i.test(piece)) ? "any" : "all";
  const terms = pieces.filter((piece) => !/^(AND|OR)$/i.test(piece)).map((piece) => piece.trim()).filter(Boolean);
  return { mode, terms };
}
