import { ShimmerText } from "@/components/affectui/thinking-state/ShimmerText";
import { MatrixLoader } from "@/components/affectui/thinking-state/MatrixLoader";
import { Button } from "@/components/ui/Button";
import type { SendCheckView, VerifiedClaim } from "@/lib/verification/verification-types";
import { AlertCircle, AlertTriangle, CheckCircle2, ChevronDown, ChevronRight, RotateCcw } from "lucide-react";
import type { Dispatch, SetStateAction } from "react";

type SendCheckHeaderProps = {
  isPending: boolean;
  data: SendCheckView;
  expanded: boolean;
  setExpanded: Dispatch<SetStateAction<boolean>>;
  retrying: boolean;
  claims: VerifiedClaim[];
  total: number;
  passed: number;
  acceptedCount: number;
  openFailing: VerifiedClaim[];
  handleRetry: () => Promise<void>;
};
export function SendCheckHeader({
  isPending,
  data,
  expanded,
  setExpanded,
  retrying,
  claims,
  total,
  passed,
  acceptedCount,
  openFailing,
  handleRetry,
}: SendCheckHeaderProps) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2">
      <div className="flex flex-wrap items-center gap-1.5 text-[12.5px]">
        {data.state === "waiting" && <MatrixLoader size={13} active />}
        {data.state === "passed" && <CheckCircle2 size={13} className="text-[var(--ok)]" />}
        {data.state === "needs_look" && <AlertTriangle size={13} className="text-[var(--warn-ink)]" />}
        {data.state === "failed" && <AlertCircle size={13} className="text-[var(--alert-ink)]" />}

        <strong>
          {data.state === "waiting" ? (
            <ShimmerText active>Checking sources before approval…</ShimmerText>
          ) : data.state === "passed" ? (
            total === 0 ? (
              "Source check passed (no figures to check)"
            ) : acceptedCount > 0 ? (
              `${passed} of ${total} claims verified, ${acceptedCount} accepted with reason`
            ) : (
              `${passed} of ${total} claim${total === 1 ? "" : "s"} verified`
            )
          ) : data.state === "needs_look" ? (
            `${passed} of ${total} verified — ${openFailing.length} need${openFailing.length === 1 ? "s" : ""} a look`
          ) : (
            "Source check blocked"
          )}
        </strong>
      </div>

      <div className="flex items-center gap-1.5">
        {data.state === "failed" && isPending && (
          <Button size="sm" variant="outline" disabled={retrying} onClick={() => void handleRetry()}>
            <RotateCcw size={11} />
            {retrying ? "Starting…" : "Try again"}
          </Button>
        )}
        {claims.length > 0 && (
          <button
            type="button"
            className="link-btn inline-flex items-center gap-[3px] whitespace-nowrap"
            onClick={() => setExpanded((o) => !o)}
          >
            {expanded ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
            {expanded ? "Hide claims" : `View ${claims.length} claim${claims.length === 1 ? "" : "s"}`}
          </button>
        )}
      </div>
    </div>
  );
}
