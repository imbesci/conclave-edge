import { Button } from "@/components/ui/Button";
import { cn } from "@/lib/utils";
import type { AnswerVerification, VerifiedClaim } from "@/lib/verification/verification-types";
import { ShieldCheck, X } from "lucide-react";
import { scoreLabel } from "../shared/verification-shared-helpers";

type ProofDrawerHeaderProps = {
  onClose: () => void;
  state: AnswerVerification | undefined;
  flaggedClaims: VerifiedClaim[];
  isWorking: boolean;
  hasCheckedClaims: boolean;
  allPassed: boolean;
  pendingCount: number;
};
export function ProofDrawerHeader({
  onClose,
  state,
  flaggedClaims,
  isWorking,
  hasCheckedClaims,
  allPassed,
  pendingCount,
}: ProofDrawerHeaderProps) {
  return (
    <div className="flex flex-none items-center justify-between gap-2 px-3.5 pt-[13px] pb-1">
      <div className="flex min-w-0 items-center gap-2">
        <ShieldCheck
          size={15}
          className={cn(
            "shrink-0",
            allPassed
              ? "text-emerald-500"
              : flaggedClaims.length > 0
                ? "text-amber-500"
                : "text-muted-foreground",
          )}
        />
        <div className="flex min-w-0 flex-col gap-px">
          <h2 className="m-0 text-[13.5px] font-[620] tracking-[-0.01em] text-[var(--text)]">Answer check</h2>
          {hasCheckedClaims && (
            <span className="truncate text-[11.5px] text-[var(--muted-text)]">
              {scoreLabel(state!.passed, state!.total)}
            </span>
          )}
          {isWorking && (
            <span className="truncate text-[11.5px] text-[var(--muted-text)]">
              {state!.total > 0 && pendingCount > 0
                ? `${state!.passed} verified · checking ${pendingCount} more…`
                : "Checking claims against sources…"}
            </span>
          )}
        </div>
      </div>
      <Button
        size="icon"
        variant="ghost"
        className="h-7 w-7 shrink-0"
        aria-label="Close proof panel"
        onClick={onClose}
      >
        <X size={14} />
      </Button>
    </div>
  );
}
