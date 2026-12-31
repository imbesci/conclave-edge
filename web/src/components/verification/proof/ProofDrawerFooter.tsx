import { Button } from "@/components/ui/Button";
import type { Message } from "@/lib/api";
import type { DeskApproval } from "@/lib/verification/verification-types";
import { Stamp } from "lucide-react";
import { useVerificationActions } from "../shared/verification-shared";
import { DeskApproveForm } from "../shared/DeskApproveForm";
import { DeskApprovalsList } from "../shared/DeskApprovalsList";
import { DeskSignoffPill } from "../shared/DeskSignoffPill";

type ProofDrawerFooterProps = {
  closed: boolean | undefined;
  message: Message;
  actions: ReturnType<typeof useVerificationActions>;
  approvals: DeskApproval[];
  canSignOff: boolean;
};
export function ProofDrawerFooter({
  closed,
  message,
  actions,
  approvals,
  canSignOff,
}: ProofDrawerFooterProps) {
  return (
    <div className="aside-foot">
      {actions.approvalsExpanded && approvals.length > 0 && (
        <DeskApprovalsList
          approvals={approvals}
          closed={closed}
          className="mb-2"
          onWithdraw={(id) => void actions.handleWithdraw(id)}
        />
      )}

      {actions.approveOpen && canSignOff && (
        <DeskApproveForm
          inputId={`proof-desk-note-${message.message_id}`}
          label="Desk approval note (optional)"
          placeholder="e.g. Checked covenant math against Q4 filing…"
          note={actions.approveNote}
          approving={actions.approving}
          className="mb-2"
          onNoteChange={actions.setApproveNote}
          onCancel={() => actions.setApproveOpen(false)}
          onSubmit={(e) => void actions.handleDeskApprove(e)}
        />
      )}

      <div className="flex items-center justify-between gap-2">
        {approvals.length > 0 ? (
          <DeskSignoffPill
            approvals={approvals}
            expanded={actions.approvalsExpanded}
            onClick={() => actions.setApprovalsExpanded((o) => !o)}
          />
        ) : (
          <span className="lbl">Human sign-off</span>
        )}
        {canSignOff && !actions.approveOpen && (
          <Button size="sm" variant="outline" onClick={() => actions.setApproveOpen(true)}>
            <Stamp size={12} />
            Desk-approve
          </Button>
        )}
      </div>
    </div>
  );
}
