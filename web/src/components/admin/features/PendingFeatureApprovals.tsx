import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { type FeatureChangeRequest, featureFlagsApi } from "@/lib/account/feature-flags";
import { dateTime } from "@/lib/format/times";
import { Check, Clock, X } from "lucide-react";
import { toast } from "sonner";
import { AdminCard } from "../shared/AdminCard";
import { summarizeRequest } from "./features-helpers";
import { useFeatureFilters } from "./useFeatureFilters";

type PendingFeatureApprovalsProps = {
  onApprovalsChanged: (() => void) | undefined;
  reloadAll: () => Promise<void>;
  featureFilters: ReturnType<typeof useFeatureFilters>;
  refreshStaleApproval: () => Promise<void>;
  decideRequest: (req: FeatureChangeRequest, allow: boolean) => Promise<void>;
};
export function PendingFeatureApprovals({
  onApprovalsChanged,
  reloadAll,
  featureFilters,
  refreshStaleApproval,
  decideRequest,
}: PendingFeatureApprovalsProps) {
  const { busyKey, runBusy, pendingRequests } = featureFilters;

  return (
    <AdminCard as="div" className="border-[var(--warn-line)]">
      <strong className="flex items-center gap-1.5 text-[13.5px]">
        <Clock size={14} /> Pending &amp; scheduled approvals ({pendingRequests.length})
      </strong>
      <div className="flex flex-col gap-2.5">
        {pendingRequests.map((req) => (
          <div
            key={req.request_id}
            className="flex flex-wrap items-center justify-between gap-2.5 rounded-lg bg-[var(--surface-subtle)] px-2.5 py-2"
          >
            <div className="flex min-w-0 flex-col gap-[3px]">
              <div className="flex flex-wrap items-center gap-1.5">
                <strong className="text-[13px]">{req.feature_name || req.feature_key}</strong>
                <Badge variant="outline">{summarizeRequest(req)}</Badge>
                <Badge variant={req.status === "scheduled" ? "secondary" : "warning"}>{req.status}</Badge>
              </div>
              <span className="lbl">
                By {req.requested_by_name || req.requested_by} · {dateTime(req.created_at)}
                {req.stages.length > 0 &&
                  ` · Stage ${Math.min(req.current_stage + 1, req.stages.length)}/${req.stages.length}`}
                {req.expires_at && ` · Time-boxed until ${dateTime(req.expires_at)}`}
                {req.reason ? ` · "${req.reason}"` : ""}
              </span>
            </div>
            <div className="flex items-center gap-1.5">
              {req.can_decide && req.status === "pending" && (
                <>
                  <Button
                    size="sm"
                    variant="accent"
                    disabled={busyKey === req.request_id}
                    onClick={() => void decideRequest(req, true)}
                  >
                    <Check size={12} /> Approve
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={busyKey === req.request_id}
                    onClick={() => void decideRequest(req, false)}
                  >
                    <X size={12} /> Decline
                  </Button>
                </>
              )}
              <Button
                size="sm"
                variant="ghost"
                disabled={busyKey === req.request_id}
                onClick={() =>
                  void runBusy(
                    req.request_id,
                    async () => {
                      await featureFlagsApi.cancelRequest(req.request_id);
                      toast.success("Request cancelled");
                      await reloadAll();
                      onApprovalsChanged?.();
                    },
                    "Could not cancel request",
                    refreshStaleApproval,
                  )
                }
              >
                Cancel
              </Button>
            </div>
          </div>
        ))}
      </div>
    </AdminCard>
  );
}
