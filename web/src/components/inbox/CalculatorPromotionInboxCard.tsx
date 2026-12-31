import { ApiError } from "@/lib/http/request";
import { calculatorLibraryApi } from "@/lib/calculators/library-api";
import { type CalculatorPromotion } from "@/lib/calculators/library-types";
import { dateTime } from "@/lib/format/times";
import { useState } from "react";
import { toast } from "sonner";
import { CalculatorPromotionReviewModal } from "../scenarios/promotion/CalculatorPromotionReviewModal";
import { Input } from "../ui/Input";
import { Badge } from "../ui/Badge";
import { Button } from "../ui/Button";

export function CalculatorPromotionInboxCard({
  promotion,
  paused,
  onDecided,
}: {
  promotion: CalculatorPromotion;
  paused?: boolean;
  onDecided: () => void;
}) {
  const currentStage = promotion.stages[promotion.current_stage];
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");
  const decide = async (allow: boolean) => {
    if (busy || paused) return;
    setBusy(true);
    try {
      const res = await calculatorLibraryApi.decidePromotion(promotion.request_id, allow, note);
      if (!allow) {
        toast.success(`Declined calculator promotion "${promotion.title}"`);
      } else if (res.applied) {
        toast.success(`Approved and published "${promotion.title}" to ${promotion.target_scope_label}`);
      } else {
        toast.success(`Stage approved — advanced "${promotion.title}" to next stage`);
      }
      onDecided();
    } catch (err) {
      toast.error((err as Error).message || "Could not record decision");
      if (err instanceof ApiError && (err.status === 403 || err.status === 409)) onDecided();
    } finally {
      setBusy(false);
    }
  };
  const [reviewOpen, setReviewOpen] = useState(false);
  return (
    <>
      <div
        className="policy-card grid gap-2 rounded-[10px] border border-[var(--line)] bg-[var(--card)] p-3.5 shadow-[var(--shadow-xs)]"
        data-testid={`calculator-promotion-card-${promotion.request_id}`}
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
            <Badge variant="outline">Calculator</Badge>
            <strong style={{ fontSize: 13.5 }}>{promotion.title}</strong>
            <span className="lbl">
              {promotion.request_kind.replace("_", " ")} → {promotion.target_scope_label} (
              <code>{promotion.target_slug}</code>)
            </span>
            {promotion.desired_agent_discoverable && <Badge variant="accent">Agent discoverable</Badge>}
            {promotion.desired_required_for?.map((f) => (
              <Badge key={f} variant="accent">
                Required for {f}
              </Badge>
            ))}
          </div>
          <span className="lbl">
            Stage {promotion.current_stage + 1} of {Math.max(1, promotion.stages.length)}
            {currentStage?.label ? ` · ${currentStage.label}` : ""}
          </span>
        </div>
        <div className="lbl" style={{ display: "flex", flexWrap: "wrap", gap: 10 }}>
          <span>Requested by {promotion.requested_by_name || promotion.requested_by}</span>
          <span>· {dateTime(promotion.created_at)}</span>
        </div>
        {promotion.rationale && <p style={{ margin: 0, fontSize: 13 }}>{promotion.rationale}</p>}
        <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
          <Input
            style={{ flex: "1 1 200px", maxWidth: 320 }}
            placeholder="Optional decline reason…"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            disabled={busy}
          />
          <Button size="sm" variant="accent" disabled={busy || paused} onClick={() => setReviewOpen(true)}>
            Review snapshot &amp; decide
          </Button>
          <Button size="sm" variant="outline" disabled={busy || paused} onClick={() => void decide(false)}>
            Decline
          </Button>
        </div>
      </div>
      {reviewOpen && (
        <CalculatorPromotionReviewModal
          requestId={promotion.request_id}
          onClose={() => setReviewOpen(false)}
          onDecided={onDecided}
        />
      )}
    </>
  );
}
