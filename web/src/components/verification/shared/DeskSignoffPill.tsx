import type { DeskApproval } from "@/lib/verification/verification-types";
import { Stamp } from "lucide-react";
import { VERIF_SIGNOFF_PILL_CLS } from "./verification-shared-constants";

export function DeskSignoffPill({
  approvals,
  expanded,
  onClick,
}: {
  approvals: DeskApproval[];
  expanded: boolean;
  onClick: () => void;
}) {
  return (
    <button type="button" className={VERIF_SIGNOFF_PILL_CLS} aria-expanded={expanded} onClick={onClick}>
      <Stamp size={11} />
      <span>
        Desk-approved by {approvals[0]!.approved_by_name}
        {approvals.length > 1 ? ` +${approvals.length - 1}` : ""}
      </span>
    </button>
  );
}
