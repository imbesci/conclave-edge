import { cn } from "@/lib/utils";
import type { VerifiedClaim } from "@/lib/verification/verification-types";
import { CheckCircle2, ChevronDown, ChevronRight, RotateCcw } from "lucide-react";
import { ClaimListRow } from "./ClaimListRow";
import { useProofState } from "./useProofState";

export const COLLAPSE_LBL_CLS =
  "inline-flex min-h-6 items-center gap-[5px] border-0 bg-transparent py-0.5 font-[inherit] text-[11.5px] font-semibold text-[var(--muted-text)]";
type VerifiedClaimsSectionProps = {
  proofState: ReturnType<typeof useProofState>;
  flaggedClaims: VerifiedClaim[];
  passingClaims: VerifiedClaim[];
  activeClaim: VerifiedClaim | null;
  selectClaim: (n: number) => void;
  isWorking: boolean;
};

export function VerifiedClaimsSection({
  proofState,
  flaggedClaims,
  passingClaims,
  activeClaim,
  selectClaim,
  isWorking,
}: VerifiedClaimsSectionProps) {
  const { state, actions, showVerified, setShowVerified } = proofState;

  return (
    <section className="sidecard-sec" aria-label="Verified claims">
      <div className="sidecard-head">
        {flaggedClaims.length > 0 ? (
          <button
            type="button"
            className={cn(COLLAPSE_LBL_CLS, "cursor-pointer hover:text-[var(--text)]")}
            aria-expanded={showVerified}
            onClick={() => setShowVerified((v) => !v)}
          >
            <CheckCircle2 size={12} className="text-emerald-500 shrink-0" />
            <span>Verified · {passingClaims.length}</span>
            {showVerified ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
          </button>
        ) : (
          <span className={COLLAPSE_LBL_CLS}>
            <CheckCircle2 size={12} className="text-emerald-500 shrink-0" />
            <span>Verified · {passingClaims.length}</span>
          </span>
        )}
        {state?.can_check && !isWorking && (
          <button
            type="button"
            className="verif-quiet-btn"
            disabled={actions.startingCheck}
            onClick={() => void actions.handleCheckNow()}
          >
            <RotateCcw size={11} />
            Re-check
          </button>
        )}
      </div>
      {(flaggedClaims.length === 0 || showVerified) && (
        <div className="sidecard-list">
          {passingClaims.map((c) => (
            <ClaimListRow
              key={c.n}
              claim={c}
              selected={activeClaim?.n === c.n}
              tone="pass"
              meta={`${c.verdict === "calculated" || c.calculations.length > 0 ? "Calculated" : "Direct match"}${c.context ? ` · ${c.context}` : ""}`}
              onSelect={() => selectClaim(c.n)}
            />
          ))}
        </div>
      )}
    </section>
  );
}
