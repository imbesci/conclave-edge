import { Button } from "@/components/ui/Button";
import { cn } from "@/lib/utils";
import { dateTime } from "@/lib/format/times";
import type { DeskApproval } from "@/lib/verification/verification-types";
import { VERIF_INLINE_FORM_CLS } from "./verification-shared-constants";

export function DeskApprovalsList({
  approvals,
  closed,
  className,
  onWithdraw,
}: {
  approvals: DeskApproval[];
  closed?: boolean;
  className?: string;
  onWithdraw: (deskApprovalId: string) => void;
}) {
  return (
    <div className={cn(VERIF_INLINE_FORM_CLS, className)}>
      {approvals.map((a) => (
        <div key={a.desk_approval_id} className="flex flex-wrap items-start justify-between gap-2">
          <div className="text-[12px]">
            <strong>{a.approved_by_name}</strong> <span className="lbl">{dateTime(a.created_at)}</span>
            {a.note && <div className="mt-0.5 text-[var(--soft)]">{a.note}</div>}
          </div>
          {a.mine && !closed && (
            <Button size="sm" variant="ghost" onClick={() => onWithdraw(a.desk_approval_id)}>
              Withdraw
            </Button>
          )}
        </div>
      ))}
    </div>
  );
}
