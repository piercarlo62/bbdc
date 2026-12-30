import { useState } from "react";
import type { Checkpoint, CheckpointStatus } from "../types";

interface Props {
  status: CheckpointStatus | null;
  checkpoints: Checkpoint[];
  enabled: boolean;
  onCreate: () => void;
  onRestore: (hash: string) => void;
  onRefresh: () => void;
}

export function CheckpointsPanel(props: Props) {
  // window.confirm is not an answerable dialog in this shell, so confirmation is done in-app.
  const [pending, setPending] = useState<Checkpoint | null>(null);
  return (
    <div className="checkpoints">
      <div className="row">
        <strong>Checkpoints</strong>
        <button onClick={props.onRefresh}>Refresh</button>
        <button onClick={props.onCreate} disabled={!props.enabled}>
          Checkpoint now
        </button>
      </div>
      {!props.enabled && <p className="hint">Enable checkpoints in Settings to save one around every turn.</p>}
      {props.status?.repo && (
        <p className="hint">{props.status.tracked} changed · {props.status.untracked} untracked</p>
      )}
      <div className="checkpoint-list">
        {props.checkpoints.map((checkpoint) => (
          <div key={checkpoint.hash} className="checkpoint-row">
            <span className="checkpoint-subject">{checkpoint.subject}</span>
            <span className="hint">{new Date(checkpoint.ts * 1000).toLocaleString()}</span>
            <button onClick={() => setPending(checkpoint)}>Restore</button>
          </div>
        ))}
        {props.checkpoints.length === 0 && <p className="hint">No checkpoints yet.</p>}
      </div>
      <p className="hint">
        A private git repository is created automatically for this chat and a checkpoint is saved before and after
        every turn. Restore puts the workspace back to that checkpoint, removing files a later checkpoint added.
      </p>
      {pending && (
        <div className="dialog-layer" role="presentation">
          <div className="dialog" role="dialog" aria-modal="true" aria-label="Restore checkpoint">
            <div className="dialog__head">
              <strong>Restore this checkpoint?</strong>
              <button type="button" className="dialog__close" onClick={() => setPending(null)}>×</button>
            </div>
            <div className="dialog__body">
              <p>The workspace goes back to “{pending.subject}”. Files added later are removed.</p>
            </div>
            <div className="dialog__actions">
              <button type="button" onClick={() => setPending(null)}>Cancel</button>
              <button
                type="button"
                className="danger"
                onClick={() => {
                  props.onRestore(pending.hash);
                  setPending(null);
                }}
              >
                Restore
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
