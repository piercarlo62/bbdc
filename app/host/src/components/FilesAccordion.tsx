import type { Deliverable, PreviewArtifact } from "../types";
import { FileCard } from "./FileCard";

interface Props {
  files: Deliverable[];
  workspace: string;
  history: Map<string, Deliverable[]>;
  onPreview?: (artifact: PreviewArtifact) => void;
  onAttach?: (abs: string) => void;
}

/**
 * The working files a turn wrote on the way to its answer, in one collapsed row: they are the
 * research and scratch files, not the output. Expanded, the cards behave exactly like the normal
 * ones; collapsed, the conversation stays readable.
 */
export function FilesAccordion({ files, workspace, history, onPreview, onAttach }: Props) {
  const created = files.filter((file) => file.status === "created").length;
  const changed = files.length - created;
  return (
    <details className="file-run">
      <summary>
        <span className="file-run__count">{files.length} working {files.length === 1 ? "file" : "files"}</span>
        <span className="hint">
          {created > 0 ? `${created} created` : ""}
          {changed > 0 ? `${created > 0 ? ", " : ""}${changed} changed` : ""}
          {created + changed === 0 ? "" : " · "}written while working
        </span>
        <span className="hint file-run__names">{files.slice(0, 3).map((file) => file.name).join(", ")}
          {files.length > 3 ? "…" : ""}</span>
      </summary>
      <div className="deliverables">
        {files.map((file) => (
          <FileCard
            key={file.abs}
            file={file}
            workspace={workspace}
            history={history.get(file.abs)}
            onPreview={(artifact) => onPreview?.(artifact)}
            onAttach={(abs) => onAttach?.(abs)}
          />
        ))}
      </div>
    </details>
  );
}
