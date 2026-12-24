import type { ApprovalRequest } from "../types";

interface Props {
  approval: ApprovalRequest;
  onRespond: (decision: "allow" | "deny" | "allow_always") => void;
}

export function ApprovalCard({ approval, onRespond }: Props) {
  return (
    <div className="approval-backdrop">
      <div className="approval-card">
        <h3>Approval needed</h3>
        <div className="approval-tool">{approval.tool}</div>
        <div className="approval-reason">{approval.reason}</div>
        <pre className="approval-args">{JSON.stringify(approval.args, null, 2)}</pre>
        <div className="approval-actions">
          <button className="primary" onClick={() => onRespond("allow")}>Allow</button>
          <button onClick={() => onRespond("allow_always")}>Always allow</button>
          <button className="danger" onClick={() => onRespond("deny")}>Deny</button>
        </div>
      </div>
    </div>
  );
}
