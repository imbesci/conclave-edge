import type { Message } from "@/lib/api";
import type {
  AnswerVerification,
  VerifiedClaim,
  DeskApproval,
  CitationReport,
} from "@/lib/verification/verification-types";
import type { Dispatch, SetStateAction, JSX } from "react";
import type { ProofInspectorApi } from "../proof/ProofContext";
import { useVerificationActions } from "../shared/verification-shared";
import { DeskApproveForm } from "../shared/DeskApproveForm";
import { DeskApprovalsList } from "../shared/DeskApprovalsList";
import { VerificationPanel } from "./VerificationPanel";
import { VerificationSummaryRow } from "./VerificationSummaryRow";

type VerificationFooterProps = {
  message: Message;
  closed: boolean | undefined;
  inspector: ProofInspectorApi | null;
  state: AnswerVerification;
  panelOpen: boolean;
  setPanelOpen: (open: boolean) => void;
  actions: ReturnType<typeof useVerificationActions>;
  claims: VerifiedClaim[];
  flaggedInline: VerifiedClaim[];
  passingInline: VerifiedClaim[];
  showInlineVerified: boolean;
  setShowInlineVerified: Dispatch<SetStateAction<boolean>>;
  loadingClaims: boolean;
  hasCheckedClaims: boolean;
  isWorking: boolean;
  isFailed: boolean;
  isStale: boolean;
  canManualCheck: boolean;
  approvals: DeskApproval[];
  reports: CitationReport[];
  canSignOff: boolean;
  nothingToCheck: boolean;
  hasSources: boolean;
  pendingCount: number;
  openInspectorOrToggle: (focusClaimN?: number | null) => Promise<void>;
  allPassed: boolean;
  inspectorOpenForThis: boolean;
  renderInlineClaim: (c: VerifiedClaim, allowReport: boolean) => JSX.Element;
};
export function VerificationFooter({
  message,
  closed,
  inspector,
  state,
  panelOpen,
  setPanelOpen,
  actions,
  claims,
  flaggedInline,
  passingInline,
  showInlineVerified,
  setShowInlineVerified,
  loadingClaims,
  hasCheckedClaims,
  isWorking,
  isFailed,
  isStale,
  canManualCheck,
  approvals,
  reports,
  canSignOff,
  nothingToCheck,
  hasSources,
  pendingCount,
  openInspectorOrToggle,
  allPassed,
  inspectorOpenForThis,
  renderInlineClaim,
}: VerificationFooterProps) {
  return (
    <div
      className="flex flex-col gap-2 has-[>:only-child:empty]:hidden"
      data-testid="conclave-message-verification"
    >
      <VerificationSummaryRow
        inspector={inspector}
        state={state}
        panelOpen={panelOpen}
        actions={actions}
        hasCheckedClaims={hasCheckedClaims}
        isWorking={isWorking}
        isFailed={isFailed}
        isStale={isStale}
        canManualCheck={canManualCheck}
        approvals={approvals}
        reports={reports}
        canSignOff={canSignOff}
        nothingToCheck={nothingToCheck}
        hasSources={hasSources}
        pendingCount={pendingCount}
        openInspectorOrToggle={openInspectorOrToggle}
        allPassed={allPassed}
        inspectorOpenForThis={inspectorOpenForThis}
      />

      {!inspector && actions.approvalsExpanded && approvals.length > 0 && (
        <DeskApprovalsList
          approvals={approvals}
          closed={closed}
          onWithdraw={(id) => void actions.handleWithdraw(id)}
        />
      )}

      {!inspector && actions.approveOpen && canSignOff && (
        <DeskApproveForm
          inputId={`desk-note-${message.message_id}`}
          label="Mark this answer as desk-approved (optional note)"
          placeholder="e.g. Checked figures against Q4 filing…"
          note={actions.approveNote}
          approving={actions.approving}
          onNoteChange={actions.setApproveNote}
          onCancel={() => actions.setApproveOpen(false)}
          onSubmit={(e) => void actions.handleDeskApprove(e)}
        />
      )}

      {!inspector && panelOpen && (
        <VerificationPanel
          state={state}
          setPanelOpen={setPanelOpen}
          actions={actions}
          claims={claims}
          flaggedInline={flaggedInline}
          passingInline={passingInline}
          loadingClaims={loadingClaims}
          showInlineVerified={showInlineVerified}
          setShowInlineVerified={setShowInlineVerified}
          hasCheckedClaims={hasCheckedClaims}
          isWorking={isWorking}
          renderInlineClaim={renderInlineClaim}
        />
      )}
    </div>
  );
}
