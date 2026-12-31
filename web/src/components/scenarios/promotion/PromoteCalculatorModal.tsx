import { CheckCircle2, Send, ShieldCheck } from "lucide-react";
import { type Dispatch, type SetStateAction, useState } from "react";

import type { Space } from "@/lib/api";
import { type LibraryCalculatorSummary, type PromotionScope } from "@/lib/calculators/library-types";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { ScDialog } from "../shared/ScDialog";
import { ScField } from "../shared/ScField";
import { SC_TEXTAREA } from "../shared/scenario-styles";
import { usePromotionRequest } from "./usePromotionRequest";
import { PromotionScopeField } from "./PromotionScopeField";
import { PromotionFigures } from "./PromotionFigures";

type PromoteCalculatorModalProps = {
  calculator: LibraryCalculatorSummary;
  requestKind?: "publish" | "update" | "enable_discovery";
  spaces: Space[];
  divisions: { division_id: string; name: string }[];
  groups: { group_id: string; display_name: string }[];
  agentsEnabled: boolean;
  onClose: () => void;
  onSubmitted: () => void;
};

type PromotionFormProps = {
  props: PromoteCalculatorModalProps;
  sharedSpaces: Space[];
  isEnableDiscovery: boolean;
  targetScope: PromotionScope;
  setTargetScope: Dispatch<SetStateAction<PromotionScope>>;
  targetDivisionId: string;
  setTargetDivisionId: Dispatch<SetStateAction<string>>;
  targetGroupId: string;
  setTargetGroupId: Dispatch<SetStateAction<string>>;
  targetSpaceId: string;
  setTargetSpaceId: Dispatch<SetStateAction<string>>;
  targetSlug: string;
  setTargetSlug: Dispatch<SetStateAction<string>>;
  promotionRequest: ReturnType<typeof usePromotionRequest>;
};

function PromotionForm({
  props,
  sharedSpaces,
  isEnableDiscovery,
  targetScope,
  setTargetScope,
  targetDivisionId,
  setTargetDivisionId,
  targetGroupId,
  setTargetGroupId,
  targetSpaceId,
  setTargetSpaceId,
  targetSlug,
  setTargetSlug,
  promotionRequest,
}: PromotionFormProps) {
  const { calculator, divisions, groups, agentsEnabled } = props;
  const { rationale, setRationale } = promotionRequest;
  return (
    <div className="flex flex-col gap-3 mt-3">
      {!isEnableDiscovery && (
        <PromotionScopeField
          divisions={divisions}
          groups={groups}
          sharedSpaces={sharedSpaces}
          targetScope={targetScope}
          setTargetScope={setTargetScope}
          targetDivisionId={targetDivisionId}
          setTargetDivisionId={setTargetDivisionId}
          targetGroupId={targetGroupId}
          setTargetGroupId={setTargetGroupId}
          targetSpaceId={targetSpaceId}
          setTargetSpaceId={setTargetSpaceId}
          targetSlug={targetSlug}
          setTargetSlug={setTargetSlug}
        />
      )}

      <PromotionFigures
        agentsEnabled={agentsEnabled}
        isEnableDiscovery={isEnableDiscovery}
        promotionRequest={promotionRequest}
      />

      <ScField label="Rationale for reviewers" htmlFor="promo-rationale">
        <textarea
          id="promo-rationale"
          rows={3}
          value={rationale}
          onChange={(e) => setRationale(e.target.value)}
          placeholder="Explain what this methodology computes, how it differs from generic formulas, and how you verified it…"
          maxLength={1000}
          className={SC_TEXTAREA}
        />
      </ScField>

      {calculator.test_cases_count > 0 && (
        <div className="flex items-center gap-1.5">
          <CheckCircle2 size={14} className="text-[var(--ok-ink)]" />
          <span className="lbl">
            {calculator.test_cases_count} golden test {calculator.test_cases_count === 1 ? "case" : "cases"}{" "}
            will be verified on submission.
          </span>
        </div>
      )}

      {targetScope === "global" && (
        <div className="flex items-center gap-1.5">
          <Badge variant="outline">Governed firm-wide review</Badge>
          <span className="lbl text-[11.5px]">
            Routed through your organization&apos;s configured firm-wide approval policy (default: Platform
            admin → Compliance).
          </span>
        </div>
      )}
    </div>
  );
}

export function PromoteCalculatorModal(props: PromoteCalculatorModalProps) {
  const { calculator, requestKind = "publish", spaces, divisions, groups, onClose, onSubmitted } = props;
  const sharedSpaces = spaces.filter((s) => s.member && !s.archived_at && s.kind !== "personal");
  const isEnableDiscovery = requestKind === "enable_discovery";
  const initialScope: PromotionScope = isEnableDiscovery
    ? ((calculator.scope === "personal" ? "division" : calculator.scope) as PromotionScope)
    : divisions.length > 0
      ? "division"
      : groups.length > 0
        ? "group"
        : sharedSpaces.length > 0
          ? "space"
          : "global";
  const figuresBefore = (calculator.required_for ?? []).join(", ");
  const [submitting, setSubmitting] = useState(false);
  const [targetScope, setTargetScope] = useState<PromotionScope>(initialScope);
  const [targetDivisionId, setTargetDivisionId] = useState(
    calculator.division_id || divisions[0]?.division_id || "",
  );
  const [targetGroupId, setTargetGroupId] = useState(calculator.group_id || groups[0]?.group_id || "");
  const [targetSpaceId, setTargetSpaceId] = useState(calculator.space_id || sharedSpaces[0]?.space_id || "");
  const [targetSlug, setTargetSlug] = useState(calculator.slug);
  const promotionRequest = usePromotionRequest({
    calculator,
    requestKind,
    onClose,
    onSubmitted,
    isEnableDiscovery,
    figuresBefore,
    submitting,
    setSubmitting,
    targetScope,
    targetDivisionId,
    targetGroupId,
    targetSpaceId,
    targetSlug,
  });
  const { canSubmit, handleSubmit } = promotionRequest;
  return (
    <ScDialog
      open
      onClose={onClose}
      title={
        isEnableDiscovery
          ? calculator.agent_discoverable
            ? "Change how agents use it"
            : "Request agent discovery approval"
          : "Share calculator to broader audience"
      }
      ariaLabel="Share calculator for approval"
      testId="promote-calculator-modal"
      icon={<ShieldCheck size={16} className="text-[var(--brand-accent)]" />}
    >
      <p className="lbl mt-1.5 leading-[1.45]">
        {isEnableDiscovery
          ? calculator.agent_discoverable
            ? `Changes to how agents use "${calculator.title}" (${calculator.scope_label}) go through the approval workflow. It stays as it is until they are approved.`
            : `Enabling agent discovery on "${calculator.title}" (${calculator.scope_label}) goes through the approval workflow so reviewers confirm when agents should invoke it.`
          : `Submits a frozen snapshot of "${calculator.title}" (v${calculator.active_version}) into the Temporal approval flow. Reviewers inspect the exact formulas and test cases; your personal draft stays private.`}
      </p>

      <PromotionForm
        props={props}
        sharedSpaces={sharedSpaces}
        isEnableDiscovery={isEnableDiscovery}
        targetScope={targetScope}
        setTargetScope={setTargetScope}
        targetDivisionId={targetDivisionId}
        setTargetDivisionId={setTargetDivisionId}
        targetGroupId={targetGroupId}
        setTargetGroupId={setTargetGroupId}
        targetSpaceId={targetSpaceId}
        setTargetSpaceId={setTargetSpaceId}
        targetSlug={targetSlug}
        setTargetSlug={setTargetSlug}
        promotionRequest={promotionRequest}
      />

      <div className="flex justify-end gap-2 mt-4">
        <Button variant="ghost" onClick={onClose}>
          Cancel
        </Button>
        <Button variant="accent" disabled={!canSubmit} onClick={() => void handleSubmit()}>
          <Send size={13} /> {submitting ? "Submitting…" : "Submit for approval"}
        </Button>
      </div>
    </ScDialog>
  );
}
