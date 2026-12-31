import { AlertTriangle, Bot, Loader2, ShieldCheck } from "lucide-react";
import { useState } from "react";

import type { CalculatorDiff, CalculatorPromotionDetail } from "@/lib/calculators/library-types";
import { cn } from "@/lib/utils";
import { dateTime } from "@/lib/format/times";
import { Input } from "@/components/ui/Input";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { ScDialog } from "../shared/ScDialog";
import { usePromotionDecision } from "./usePromotionDecision";
import { PromotionSummary } from "./PromotionSummary";
import { PromotionChanges } from "./PromotionChanges";
import { PromotionEvidence } from "./PromotionEvidence";
import type { ScenarioDocument } from "@/lib/calculators/scenario-types";

type PromotionStagesProps = { detail: CalculatorPromotionDetail };

function PromotionStages({ detail }: PromotionStagesProps) {
  return (
    <div className="flex gap-2 flex-wrap">
      {detail.stages.map((st, idx) => (
        <div
          key={idx}
          className={cn(
            "aside-card flex-[1_1_180px]",
            st.status === "approved"
              ? "!border-[var(--ok-ink)]"
              : st.status === "declined"
                ? "!border-[var(--alert-ink)]"
                : idx === detail.current_stage &&
                  detail.status === "pending" &&
                  "!border-[var(--brand-accent)]",
          )}
        >
          <div className="flex justify-between items-center gap-1.5">
            <strong className="text-[12.5px]">
              Stage {st.stage}: {st.label || st.id || st.kind}
            </strong>
            <Badge
              variant={
                st.status === "approved" ? "accent" : st.status === "declined" ? "destructive" : "outline"
              }
            >
              {st.status}
            </Badge>
          </div>
          {st.decided_by && (
            <div className="lbl mt-1 text-[11.5px]">
              {st.decided_by} · {st.decided_at ? dateTime(st.decided_at) : ""}
            </div>
          )}
        </div>
      ))}
    </div>
  );
}

type PromotionDecisionFormProps = {
  onClose: () => void;
  detail: CalculatorPromotionDetail;
  promotionDecision: ReturnType<typeof usePromotionDecision>;
};

function PromotionDecisionForm({ onClose, detail, promotionDecision }: PromotionDecisionFormProps) {
  const { reviewedConfirmed, setReviewedConfirmed, reason, setReason, busy, decide, snap } =
    promotionDecision;

  return (
    <div className="border-t border-[var(--line)] pt-3 flex flex-col gap-2.5">
      <label className="flex items-center gap-2 text-[12.5px] cursor-pointer">
        <input
          type="checkbox"
          checked={reviewedConfirmed}
          onChange={(e) => setReviewedConfirmed(e.target.checked)}
          data-testid="confirm-snapshot-reviewed"
        />
        <span>
          I have reviewed the complete snapshot (inputs, tables, formulas, outputs, and test cases) for{" "}
          <code>{detail.document_sha256.slice(0, 12)}</code>.
        </span>
      </label>
      <Input
        value={reason}
        onChange={(e) => setReason(e.target.value)}
        placeholder="Optional approval note or decline reason…"
        maxLength={500}
      />
      <div className="flex justify-end gap-2">
        <Button variant="ghost" onClick={onClose}>
          Close
        </Button>
        <Button variant="outline" disabled={busy} onClick={() => void decide(false)}>
          Decline
        </Button>
        <Button
          variant="accent"
          disabled={busy || !reviewedConfirmed || !snap}
          onClick={() => void decide(true)}
        >
          {busy ? "Recording…" : "Approve"}
        </Button>
      </div>
    </div>
  );
}

type PromotionReviewSummaryProps = {
  onClose: () => void;
  detail: CalculatorPromotionDetail;
  promotionDecision: ReturnType<typeof usePromotionDecision>;
  snap: ScenarioDocument | null;
  diff: CalculatorDiff | undefined;
  hasAnyDiff: boolean;
};

function PromotionReviewSummary({
  onClose,
  detail,
  promotionDecision,
  snap,
  diff,
  hasAnyDiff,
}: PromotionReviewSummaryProps) {
  return (
    <div className="flex flex-col gap-3.5 mt-3">
      <div className="flex flex-wrap gap-2 items-center">
        <Badge variant="accent">{detail.target_scope_label}</Badge>
        <Badge variant="outline">slug: {detail.target_slug}</Badge>
        <Badge variant="outline">{detail.request_kind.replace("_", " ")}</Badge>
        <Badge variant="secondary">{detail.category || "Custom"}</Badge>
        <Badge variant={detail.desired_agent_discoverable ? "accent" : "secondary"}>
          <Bot size={11} />
          {detail.desired_agent_discoverable ? "Agent discoverable: ON" : "Agent discoverable: OFF"}
        </Badge>
        {detail.desired_required_for?.map((f) => (
          <Badge key={f} variant="accent">
            Required for {f}
          </Badge>
        ))}
        <span className="lbl">
          Requested by {detail.requested_by_name || detail.requested_by} · {dateTime(detail.created_at)}
        </span>
      </div>

      {detail.tags?.length > 0 && (
        <div className="flex gap-1.5 flex-wrap items-center">
          <span className="lbl text-[11.5px]">Tags:</span>
          {detail.tags.map((t) => (
            <Badge key={t} variant="outline">
              {t}
            </Badge>
          ))}
        </div>
      )}

      {(
        [
          ["Description", detail.description],
          ["Requester rationale", detail.rationale],
          ["Agent trigger guidance (when_to_use)", detail.when_to_use],
          [
            "What approving it requires",
            detail.desired_required_for?.length
              ? `Agents must use this calculator for ${detail.desired_required_for.join(", ")}. An answer that states one without it is marked for its readers.`
              : "",
          ],
        ] as const
      ).map(([heading, body]) =>
        body ? (
          <div key={heading} className="aside-card">
            <div className="lbl font-semibold mb-1">{heading}</div>
            <div className="text-[13px] leading-normal">{body}</div>
          </div>
        ) : null,
      )}

      <PromotionStages detail={detail} />

      {detail.test_results && <PromotionSummary detail={detail} />}

      {diff && !diff.is_new && <PromotionChanges diff={diff} hasAnyDiff={hasAnyDiff} />}

      {!snap ? (
        <div className="aside-card">
          <div className="lbl text-[12.5px]">
            Snapshot redacted or unavailable for this request status (<code>{detail.status}</code>). Immutable
            SHA-256: <code>{detail.document_sha256}</code>
          </div>
        </div>
      ) : (
        <PromotionEvidence detail={detail} snap={snap} />
      )}

      {detail.status === "pending" && detail.can_decide ? (
        <PromotionDecisionForm onClose={onClose} detail={detail} promotionDecision={promotionDecision} />
      ) : (
        <div className="flex justify-between items-center gap-2">
          {detail.why_not && (
            <span className="lbl inline-flex items-center gap-[5px]">
              <AlertTriangle size={13} />
              {detail.why_not}
            </span>
          )}
          <Button variant="outline" className="ml-auto" onClick={onClose}>
            Close
          </Button>
        </div>
      )}
    </div>
  );
}

export function CalculatorPromotionReviewModal({
  requestId,
  onClose,
  onDecided,
}: {
  requestId: string;
  onClose: () => void;
  onDecided?: () => void;
}) {
  const [detail, setDetail] = useState<CalculatorPromotionDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const promotionDecision = usePromotionDecision({
    requestId,
    onClose,
    onDecided,
    detail,
    setDetail,
    setLoading,
  });
  const { error, snap, diff, hasAnyDiff } = promotionDecision;
  return (
    <ScDialog
      open
      onClose={onClose}
      title={detail ? `Review: ${detail.title}` : "Review calculator promotion"}
      ariaLabel="Review calculator promotion"
      testId={`calculator-promotion-review-${requestId}`}
      widthClass="max-w-[860px]"
      icon={<ShieldCheck size={16} className="text-[var(--brand-accent)] shrink-0" />}
    >
      {loading && (
        <div className="lbl flex items-center gap-2 py-5">
          <Loader2 size={14} className="animate-spin" /> Loading calculator snapshot…
        </div>
      )}
      {error && <div className="alert-box mt-3">{error}</div>}

      {detail && !loading && (
        <PromotionReviewSummary
          onClose={onClose}
          detail={detail}
          promotionDecision={promotionDecision}
          snap={snap}
          diff={diff}
          hasAnyDiff={hasAnyDiff}
        />
      )}
    </ScDialog>
  );
}
