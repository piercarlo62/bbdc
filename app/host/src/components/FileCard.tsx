import { useRef, useState } from "react";
import type { Deliverable, PreviewArtifact } from "../types";

export const dirOf = (path: string): string => {
  const parts = path.replace(/\\/g, "/").split("/").filter(Boolean);
  parts.pop();
  return parts.join("/");
};

export const fileTypeLabel = (file: { kind: string; name: string }): string => {
  const ext = file.name.includes(".") ? file.name.split(".").at(-1)!.toUpperCase() : "";
  if (file.kind === "markdown") return "MD";
  if (file.kind === "html") return "HTML";
  if (file.kind === "csv") return "CSV";
  if (file.kind === "pdf") return "PDF";
  return ext && ext.length <= 10 ? ext : file.kind.toUpperCase();
};

export const fileSize = (bytes: number): string => {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(bytes < 10240 ? 1 : 0)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
};

const PREVIEW_REASONS: Record<string, string> = {
  "outside-root": "this file is outside the chat folder",
  "not-found": "file not found — it may have been moved or deleted",
  unreadable: "the file could not be read",
  binary: "no preview for this kind of binary file",
};

export async function previewOf(workspace: string, file: { abs: string; name: string }): Promise<PreviewArtifact> {
  const res = await fetch(`/api/files/preview?path=${encodeURIComponent(file.abs)}&root=${encodeURIComponent(workspace)}`);
  if (!res.ok) {
    const body = (await res.json().catch(() => null)) as { error?: string } | null;
    throw new Error(PREVIEW_REASONS[body?.error ?? ""] ?? "this file has no preview");
  }
  const a = (await res.json()) as {
    kind: string;
    name: string;
    path: string;
    size: number;
    mtime?: number;
    rawUrl?: string;
    text?: string;
  };
  const id = `file:${a.path}`;
  const title = a.name || file.name;
  if (a.kind === "image" && a.rawUrl) return { id, kind: "image", title, url: a.rawUrl };
  if (a.kind === "pdf" && a.rawUrl) return { id, kind: "pdf", title, url: a.rawUrl };
  if (a.kind === "html" && a.text !== undefined) return { id, kind: "website", title, content: a.text };
  if (a.kind === "markdown" && a.text !== undefined) return { id, kind: "markdown", title, content: a.text };
  if (a.kind === "csv" && a.text !== undefined) return { id, kind: "table", title, content: a.text };
  if (a.text !== undefined) return { id, kind: "code", title, content: a.text };
  throw new Error(
    a.kind === "other"
      ? "no preview for this kind of binary file"
      : "this file has no preview — its contents could not be read",
  );
}

function Icon({ d, size = 14 }: { d: string; size?: number }) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={d} />
    </svg>
  );
}

const ICONS = {
  panel: "M4 5h16v14H4z M4 9h16",
  folder: "M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z",
  link: "M10 13a5 5 0 0 0 7 0l3-3a5 5 0 0 0-7-7l-1 1 M14 11a5 5 0 0 0-7 0l-3 3a5 5 0 0 0 7 7l1-1",
  attach: "M20 11H8a4 4 0 0 0 0 8h8 M16 7l-8 8",
  chevron: "M6 9l6 6 6-6",
  refresh: "M3 12a9 9 0 1 0 3-6.7L3 8 M3 3v5h5",
};

function Plusminus({ added, removed }: { added: number; removed: number }) {
  return (
    <span className="pm" title={`${added} lines added, ${removed} removed`}>
      <span className="pm__a">+{added}</span>
      <span className="pm__d">−{removed}</span>
    </span>
  );
}

interface Props {
  file: Deliverable;
  workspace: string;
  /** Every version of this file seen during the chat, oldest first. */
  history?: Deliverable[];
  onPreview: (artifact: PreviewArtifact) => void;
  onAttach: (abs: string) => void;
}

export function FileCard({ file, workspace, history, onPreview, onAttach }: Props) {
  const [menu, setMenu] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const moreRef = useRef<HTMLButtonElement>(null);
  const dir = dirOf(file.path);
  const previewable = file.kind !== "other";
  const root = encodeURIComponent(workspace);
  const abs = encodeURIComponent(file.abs);

  const showPreview = async () => {
    setError("");
    try {
      onPreview(await previewOf(workspace, file));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };

  const runOpen = async (how: "app" | "folder") => {
    setError("");
    setBusy(true);
    try {
      await fetch(`/api/files/open?path=${abs}&root=${root}&how=${how}`);
    } catch {
      setError("the file could not be opened");
    } finally {
      setBusy(false);
    }
  };

  const copyPath = async () => {
    try {
      await navigator.clipboard.writeText(file.abs);
    } catch {
      /* clipboard unavailable */
    }
  };

  return (
    <div className="fcard">
      <span className="fcard__type">{fileTypeLabel(file)}</span>
      <span className="fcard__name">
        <button type="button" className="fcard__link" disabled={busy} title={file.abs} onClick={() => void runOpen("app")}>
          <strong>{file.name}</strong>
        </button>
        <span>
          {dir ? <em className="fcard__dir">{dir}</em> : null}
          {fileSize(file.size)}
          {file.added || file.removed ? <Plusminus added={file.added} removed={file.removed} /> : null}
        </span>
      </span>
      {previewable && (
        <button type="button" className="fcard__preview" title="Open in sidebar" onClick={() => void showPreview()}>
          <Icon d={ICONS.panel} />
          <span>Preview</span>
        </button>
      )}
      <span className="fcard__split">
        <button type="button" className="fcard__open" disabled={busy} onClick={() => void runOpen("app")}>
          Open
        </button>
        <button
          ref={moreRef}
          type="button"
          className="fcard__more"
          title="More ways to open"
          aria-haspopup="menu"
          aria-expanded={menu}
          onClick={() => setMenu((v) => !v)}
        >
          <Icon d={ICONS.chevron} size={14} />
        </button>
      </span>
      {menu && (
        <div className="fcard__menu" role="menu">
          <button type="button" role="menuitem" disabled={!previewable} onClick={() => { setMenu(false); void showPreview(); }}>
            <Icon d={ICONS.panel} /> Open in sidebar
          </button>
          <button type="button" role="menuitem" onClick={() => { setMenu(false); void runOpen("folder"); }}>
            <Icon d={ICONS.folder} /> Show in folder
          </button>
          <button type="button" role="menuitem" onClick={() => { setMenu(false); void copyPath(); }}>
            <Icon d={ICONS.link} /> Copy path
          </button>
          <button type="button" role="menuitem" onClick={() => { setMenu(false); onAttach(file.abs); }}>
            <Icon d={ICONS.attach} /> Attach as context
          </button>
        </div>
      )}
      {error && <p className="fcard__error">{error}</p>}
      {history && history.length > 1 && (
        <div className="fcard__history" title={history.map((entry) => `${fileSize(entry.size)} · +${entry.added} −${entry.removed}`).join("\n")}>
          {history.map((entry, index) => (
            <span key={`${entry.abs}-${index}`}>
              {index + 1}. {entry.status === "created" ? "created" : entry.status === "changed" ? "edited" : "touched"}
              {entry.added || entry.removed ? ` +${entry.added} −${entry.removed}` : ""}
            </span>
          ))}
        </div>
      )}
    </div>
  );
}
