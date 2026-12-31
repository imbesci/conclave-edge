import { ShimmerText } from "@/components/affectui/thinking-state/ShimmerText";
import { MatrixLoader } from "@/components/affectui/thinking-state/MatrixLoader";
import { Button } from "@/components/ui/Button";
import { dateTime } from "@/lib/format/times";
import type { AnswerVerification, VerifiedClaim } from "@/lib/verification/verification-types";
import { ChevronDown, ChevronRight, RotateCcw } from "lucide-react";
import type { Dispatch, SetStateAction, JSX } from "react";
import { useVerificationActions } from "../shared/verification-shared";
import { scoreLabel } from "../shared/verification-shared-helpers";

type VerificationPanelProps = {
  state: AnswerVerification;
  setPanelOpen: (open: boolean) => void;
  actions: ReturnType<typeof useVerificationActions>;
  claims: VerifiedClaim[];
  flaggedInline: VerifiedClaim[];
  passingInline: VerifiedClaim[];
  loadingClaims: boolean;
  showInlineVerified: boolean;
  setShowInlineVerified: Dispatch<SetStateAction<boolean>>;
  hasCheckedClaims: boolean;
  isWorking: boolean;
  renderInlineClaim: (c: VerifiedClaim, allowReport: boolean) => JSX.Element;
};
export function VerificationPanel({
  state,
  setPanelOpen,
  actions,
  claims,
  flaggedInline,
  passingInline,
  loadingClaims,
  showInlineVerified,
  setShowInlineVerified,
  hasCheckedClaims,
  isWorking,
  renderInlineClaim,
}: VerificationPanelProps) {
  return (
    <div
      className="verif-panel flex flex-col gap-2 rounded-[10px] border border-[var(--line)] bg-[var(--card)] px-3 py-2.5"
      role="region"
      aria-label="Claim verification details"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--line)] pb-1.5">
        <div className="flex flex-wrap items-center gap-2">
          <strong className="text-[12.5px]">
            {hasCheckedClaims
              ? scoreLabel(state.passed, state.total)
              : isWorking
                ? "Checking claims…"
                : "Verification details"}
          </strong>
          {state.finished_at && <span className="lbl">Checked {dateTime(state.finished_at)}</span>}
        </div>
        <div className="flex items-center gap-1.5">
          {state.can_check && (
            <Button
              size="sm"
              variant="ghost"
              disabled={actions.startingCheck}
              onClick={() => void actions.handleCheckNow()}
            >
              <RotateCcw size={11} />
              Re-check
            </Button>
          )}
          <Button size="sm" variant="ghost" onClick={() => setPanelOpen(false)}>
            Hide
          </Button>
        </div>
      </div>

      {loadingClaims && claims.length === 0 && (
        <div className="lbl flex items-center gap-1.5">
          <MatrixLoader size={12} active /> <ShimmerText active>Loading claims…</ShimmerText>
        </div>
      )}

      {flaggedInline.length > 0 && (
        <div className="flex flex-col gap-2">{flaggedInline.map((c) => renderInlineClaim(c, true))}</div>
      )}

      {passingInline.length > 0 && (
        <>
          {flaggedInline.length > 0 && (
            <button
              type="button"
              className="verif-quiet-btn"
              aria-expanded={showInlineVerified}
              onClick={() => setShowInlineVerified((v) => !v)}
            >
              {showInlineVerified ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
              <span>
                {showInlineVerified ? "Hide" : "Show"} {passingInline.length} verified claim
                {passingInline.length === 1 ? "" : "s"}
              </span>
            </button>
          )}
          {(flaggedInline.length === 0 || showInlineVerified) && (
            <div className="flex flex-col gap-2">{passingInline.map((c) => renderInlineClaim(c, false))}</div>
          )}
        </>
      )}
    </div>
  );
}
