import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import type { Person } from "@/lib/api";
import type { CalculatorPromotion } from "@/lib/calculators/library-types";
import { dateTime } from "@/lib/format/times";
import { ShieldCheck } from "lucide-react";
import type { Dispatch, SetStateAction } from "react";
import { EmptyState } from "@/components/ui/EmptyState";

type PromotionsSectionProps = {
  me: Person;
  promotions: CalculatorPromotion[];
  withdrawPromotion: (promo: CalculatorPromotion) => Promise<void>;
  setReviewPromoId: Dispatch<SetStateAction<string | null>>;
};
export function PromotionsSection({
  me,
  promotions,
  withdrawPromotion,
  setReviewPromoId,
}: PromotionsSectionProps) {
  return (
    <section className="page-sec" aria-label="Calculator promotion approvals">
      {promotions.length === 0 ? (
        <EmptyState
          icon={<ShieldCheck size={20} />}
          title="No promotion requests"
          description="When you share a personal calculator for divisional or firm-wide approval, its progress shows up here."
        />
      ) : (
        <div className="flex flex-col gap-2.5">
          {promotions.map((pr) => (
            <div key={pr.request_id} className="policy-card" data-testid={`promo-row-${pr.request_id}`}>
              <div className="flex justify-between items-center gap-2 flex-wrap">
                <div className="flex items-center gap-2 flex-wrap">
                  <ShieldCheck size={14} className="text-[var(--brand-accent)]" />
                  <strong className="text-[13.5px]">{pr.title}</strong>
                  <Badge variant="outline">{pr.target_scope_label}</Badge>
                  <span className="lbl">
                    <code>{pr.target_slug}</code>
                  </span>
                  {pr.desired_agent_discoverable && <Badge variant="accent">Agent discoverable</Badge>}
                  {pr.desired_required_for?.map((f) => (
                    <Badge key={f} variant="accent">
                      Required for {f}
                    </Badge>
                  ))}
                </div>
                <Badge
                  variant={
                    pr.status === "applied"
                      ? "accent"
                      : pr.status === "declined" || pr.status === "expired"
                        ? "destructive"
                        : "outline"
                  }
                >
                  {pr.status}
                </Badge>
              </div>
              <div className="lbl flex gap-2.5 flex-wrap">
                <span>Requested by {pr.requested_by_name || pr.requested_by}</span>
                <span>· {dateTime(pr.created_at)}</span>
                {pr.status === "pending" && (
                  <span>
                    · Stage {pr.current_stage + 1} of {Math.max(1, pr.stages.length)}
                  </span>
                )}
              </div>
              {pr.rationale && <div className="text-[13px]">{pr.rationale}</div>}
              <div className="flex gap-2 flex-wrap">
                <Button size="sm" variant="outline" onClick={() => setReviewPromoId(pr.request_id)}>
                  {pr.can_decide ? "Review & decide" : "Inspect snapshot"}
                </Button>
                {pr.status === "pending" && pr.requested_by === me.principal_id && (
                  <Button size="sm" variant="ghost" onClick={() => void withdrawPromotion(pr)}>
                    Withdraw
                  </Button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
