import { type FeatureChangeRequest, featureFlagsApi } from "@/lib/account/feature-flags";
import { ApiError } from "@/lib/http/request";
import { dateTime } from "@/lib/format/times";
import { useState } from "react";
import { toast } from "sonner";
import { Input } from "../ui/Input";
import { Badge } from "../ui/Badge";
import { Button } from "../ui/Button";

function describeFeatureChange(req: FeatureChangeRequest): string {
  const ds = req.desired_state || {};
  if (req.action === "enable") {
    return ds.lift_kill_switch ? "Lift emergency kill switch & enable globally" : "Enable globally";
  }
  if (req.action === "disable") return "Disable globally";
  if (req.action === "set_rule") {
    return `${ds.effect === "deny" ? "Deny" : "Allow"} for ${ds.scope_kind}: ${ds.scope_id}`;
  }
  if (req.action === "remove_rule") {
    return `Remove ${ds.scope_kind} rule (${ds.scope_id})`;
  }
  return req.action;
}

export function FeatureApprovalInboxCard({
  request,
  paused,
  onDecided,
}: {
  request: FeatureChangeRequest;
  paused?: boolean;
  onDecided: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");
  const currentStage = request.stages[request.current_stage];

  const decide = async (allow: boolean) => {
    if (busy || paused) return;
    setBusy(true);
    try {
      const res = await featureFlagsApi.decideRequest(request.request_id, allow, note);
      if (!allow) {
        toast.success(`Declined feature change for ${request.feature_name || request.feature_key}`);
      } else if (res.applied) {
        toast.success(`Approved and applied ${request.feature_name || request.feature_key}`);
      } else {
        toast.success(
          `Stage approved — advanced workflow for ${request.feature_name || request.feature_key}`,
        );
      }
      onDecided();
    } catch (err) {
      toast.error((err as Error).message || "Could not record decision");
      if (err instanceof ApiError && (err.status === 403 || err.status === 409)) onDecided();
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="policy-card grid gap-2 rounded-[10px] border border-[var(--line)] bg-[var(--card)] p-3.5 shadow-[var(--shadow-xs)]"
      data-testid={`feature-approval-card-${request.request_id}`}
    >
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 8,
          flexWrap: "wrap",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
          <Badge variant="outline">Feature flag</Badge>
          <strong style={{ fontSize: 13.5 }}>{request.feature_name || request.feature_key}</strong>
          <span className="lbl">{describeFeatureChange(request)}</span>
        </div>
        <span className="lbl">
          Stage {request.current_stage + 1} of {Math.max(1, request.stages.length)}
          {currentStage?.label ? ` · ${currentStage.label}` : ""}
        </span>
      </div>
      <div className="lbl" style={{ display: "flex", flexWrap: "wrap", gap: 10 }}>
        <span>Requested by {request.requested_by_name || request.requested_by}</span>
        <span>· {dateTime(request.created_at)}</span>
        {request.scheduled_for && <span>· Scheduled {dateTime(request.scheduled_for)}</span>}
        {request.expires_at && <span>· Time-boxed until {dateTime(request.expires_at)}</span>}
      </div>
      {request.reason && <p style={{ margin: 0, fontSize: 13 }}>{request.reason}</p>}
      <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
        <Input
          style={{ flex: "1 1 200px", maxWidth: 360 }}
          placeholder="Optional note or reason…"
          value={note}
          onChange={(e) => setNote(e.target.value)}
          disabled={busy}
        />
        <Button size="sm" variant="accent" disabled={busy || paused} onClick={() => void decide(true)}>
          Approve
        </Button>
        <Button size="sm" variant="outline" disabled={busy || paused} onClick={() => void decide(false)}>
          Decline
        </Button>
      </div>
    </div>
  );
}
