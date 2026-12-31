import { Badge } from "@/components/ui/Badge";
import type { Approval } from "@/lib/api";
import { cn } from "@/lib/utils";
import { dateTime } from "@/lib/format/times";
import { Clock, ShieldAlert, ShieldCheck, ShieldX } from "lucide-react";
import type { Dispatch, SetStateAction } from "react";

type ApprovalCardHeadProps = {
  approval: Approval;
  localStatus: string;
  title: string;
  isPending: boolean;
  setPreviewOpen: Dispatch<SetStateAction<boolean>>;
  isApproved: boolean;
  isRejected: boolean;
};

export function ApprovalCardHead({
  approval,
  localStatus,
  title,
  isPending,
  setPreviewOpen,
  isApproved,
  isRejected,
}: ApprovalCardHeadProps) {
  return (
    <div className="approval-card-head">
      <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
        <span
          className={cn(
            "inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md border",
            isApproved
              ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400"
              : isRejected
                ? "border-rose-500/30 bg-rose-500/10 text-rose-600 dark:text-rose-400"
                : "border-amber-500/35 bg-amber-500/10 text-amber-700 dark:text-amber-300",
          )}
        >
          {isApproved ? (
            <ShieldCheck size={14} />
          ) : isRejected ? (
            <ShieldX size={14} />
          ) : (
            <ShieldAlert size={14} />
          )}
        </span>
        <strong style={{ fontSize: 13.5 }}>{title}</strong>
        {localStatus && (
          <Badge live={isPending} variant={isApproved ? "success" : isRejected ? "destructive" : "warning"}>
            {localStatus}
          </Badge>
        )}
        {approval.expires_at && isPending && (
          <Badge variant="outline">
            <Clock size={10} /> Expires {dateTime(approval.expires_at)}
          </Badge>
        )}
        {approval.space_name && <span className="lbl">in {approval.space_name}</span>}
      </div>
      <button type="button" className="link-btn" onClick={() => setPreviewOpen(true)}>
        Details
      </button>
    </div>
  );
}
