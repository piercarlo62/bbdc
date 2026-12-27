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
            <button
              onClick={() => {
                if (window.confirm(`Restore the workspace to this checkpoint?\n${checkpoint.subject}`)) {
                  props.onRestore(checkpoint.hash);
                }
              }}
            >
              Restore
            </button>
          </div>
        ))}
        {props.checkpoints.length === 0 && <p className="hint">No checkpoints yet.</p>}
      </div>
      <p className="hint">
        A private git repository is created automatically for this chat and a checkpoint is saved before and after
        every turn. Restore puts the workspace back to that checkpoint, removing files a later checkpoint added.
      </p>
    </div>
  );
}
