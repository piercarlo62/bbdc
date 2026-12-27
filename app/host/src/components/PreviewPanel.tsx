import { useState } from "react";
import type { PreviewArtifact } from "../types";
import { Markdown } from "../lib/markdown";
import { highlightCode, languageOf } from "../lib/highlight";
import "highlight.js/styles/github-dark.css";

const BADGE: Record<PreviewArtifact["kind"], string> = {
  website: "HTML",
  markdown: "MD",
  table: "CSV",
  pdf: "PDF",
  image: "Image",
  code: "Code",
  text: "Text",
};

function Icon({ d, size = 14 }: { d: string; size?: number }) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={d} />
    </svg>
  );
}

const ICONS = {
  close: "M18 6L6 18 M6 6l12 12",
  refresh: "M3 12a9 9 0 1 0 3-6.7L3 8 M3 3v5h5",
  copy: "M9 9h11v11H9z M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1",
};

function csvRows(text: string): string[][] {
  return text
    .split(/\r?\n/)
    .filter((line) => line.length > 0)
    .map((line) => {
      const cells: string[] = [];
      let current = "";
      let quoted = false;
      for (let i = 0; i < line.length; i++) {
        const ch = line[i];
        if (quoted) {
          if (ch === '"' && line[i + 1] === '"') {
            current += '"';
            i++;
          } else if (ch === '"') {
            quoted = false;
          } else {
            current += ch;
          }
        } else if (ch === '"') {
          quoted = true;
        } else if (ch === ",") {
          cells.push(current);
          current = "";
        } else {
          current += ch;
        }
      }
      cells.push(current);
      return cells;
    });
}

interface Props {
  items: PreviewArtifact[];
  selected: string | null;
  onSelect: (id: string) => void;
  onCloseTab: (id: string) => void;
}

export function PreviewPanel({ items, selected, onSelect, onCloseTab }: Props) {
  const [mode, setMode] = useState<"preview" | "source">("preview");
  const [revision, setRevision] = useState(0);
  const [copied, setCopied] = useState(false);
  const current = items.find((a) => a.id === selected) ?? null;

  if (!current) return null;

  const language = current.kind === "code" ? languageOf(current.title) : null;
  const highlighted =
    current.kind === "code" && mode === "preview" && current.content !== undefined
      ? highlightCode(current.content, language)
      : null;
  const canToggle =
    current.kind === "website" || current.kind === "markdown" || (current.kind === "code" && language !== null);
  const copyText =
    current.content !== undefined &&
    current.kind !== "image" &&
    current.kind !== "pdf"
      ? current.content
      : "";

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(copyText);
      setCopied(true);
      setTimeout(() => setCopied(false), 1200);
    } catch {
      /* clipboard unavailable */
    }
  };

  return (
    <aside className="preview-panel" aria-label="File preview">
      <div className="preview-tabs">
        {items.map((item) => (
          <div key={item.id} className={`preview-tab ${item.id === selected ? "active" : ""}`}>
            <button type="button" className="preview-tab__select" title={item.title} onClick={() => onSelect(item.id)}>
              {item.title}
            </button>
            <button type="button" className="preview-tab__close" title={`Close ${item.title}`} onClick={() => onCloseTab(item.id)}>
              <Icon d={ICONS.close} size={12} />
            </button>
          </div>
        ))}
      </div>

      <div className="preview-subbar">
        <span className="preview-badge">{BADGE[current.kind]}</span>
        <span className="preview-meta" title={current.title}>
          {current.kind === "website" ? "Live preview" : current.kind === "table" ? "Spreadsheet view" : current.title}
        </span>
        <div className="preview-actions">
          {canToggle && (
            <div className="seg">
              <button type="button" className={mode === "preview" ? "active" : ""} onClick={() => setMode("preview")}>
                {current.kind === "markdown" ? "Read" : current.kind === "code" ? "Formatted" : "Preview"}
              </button>
              <button type="button" className={mode === "source" ? "active" : ""} onClick={() => setMode("source")}>
                {current.kind === "markdown" ? "Source" : "Code"}
              </button>
            </div>
          )}
          {copyText ? (
            <button type="button" className="preview-icon" title={copied ? "Copied" : "Copy"} onClick={() => void copy()}>
              <Icon d={ICONS.copy} />
            </button>
          ) : null}
          {current.kind === "website" && mode === "preview" ? (
            <button type="button" className="preview-icon" title="Reload preview" onClick={() => setRevision((v) => v + 1)}>
              <Icon d={ICONS.refresh} />
            </button>
          ) : null}
        </div>
      </div>

      <div className="preview-content" key={`${current.id}-${revision}`}>
        {current.kind === "website" ? (
          mode === "source" && current.content !== undefined ? (
            <pre className="preview-code">{current.content}</pre>
          ) : (
            <iframe
              title={current.title}
              className="preview-frame"
              src={current.content !== undefined ? undefined : current.url}
              srcDoc={current.content}
              sandbox="allow-scripts"
              referrerPolicy="no-referrer"
            />
          )
        ) : current.kind === "markdown" ? (
          mode === "source" || current.content === undefined ? (
            <pre className="preview-code">{current.content ?? ""}</pre>
          ) : (
            <article className="md preview-md">
              <Markdown text={current.content} />
            </article>
          )
        ) : current.kind === "image" ? (
          current.url ? <img className="preview-image" src={current.url} alt={current.title} /> : <p className="preview-empty">No image to display.</p>
        ) : current.kind === "pdf" ? (
          current.url ? <iframe className="preview-frame" title={current.title} src={current.url} /> : <p className="preview-empty">No PDF to display.</p>
        ) : current.kind === "table" ? (
          current.content !== undefined ? (
            <table className="preview-table">
              <tbody>
                {csvRows(current.content).map((row, i) => (
                  <tr key={i} className={i === 0 ? "head" : undefined}>
                    {row.map((cell, j) => (
                      <td key={j}>{cell}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <p className="preview-empty">No table to display.</p>
          )
        ) : current.kind === "code" ? (
          mode === "source" || !highlighted ? (
            <pre className="preview-code">{current.content ?? ""}</pre>
          ) : (
            <div className={`preview-hl${language ? ` lang-${language}` : ""}`} data-language={language ?? undefined}>
              <pre>
                <code dangerouslySetInnerHTML={{ __html: highlighted }} />
              </pre>
            </div>
          )
        ) : (
          <pre className="preview-code">{current.content ?? ""}</pre>
        )}
      </div>
    </aside>
  );
}
