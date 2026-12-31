import { ApprovalCard } from "../feed/ApprovalCard";
import type { PendingApprovalsSectionProps } from "./aside-types";

export function PendingApprovalsSection({
  space,
  onApprovalsChanged,
  pendingApprovals,
}: PendingApprovalsSectionProps) {
  return (
    <section className="sidecard-sec" aria-label="Waiting for approval">
      <div className="sidecard-head">
        <span className="sidecard-title sidecard-title-warn">
          Waiting for approval · {pendingApprovals.length}
        </span>
      </div>
      <div className="sidecard-list">
        {pendingApprovals.map((a) => (
          <ApprovalCard
            key={a.approval_id}
            approval={{ ...a, space_id: a.space_id || space.space_id }}
            compact
            onDecided={() => onApprovalsChanged()}
          />
        ))}
      </div>
    </section>
  );
}
