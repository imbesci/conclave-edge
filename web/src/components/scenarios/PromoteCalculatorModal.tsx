import { BadgeCheck, Bot, CheckCircle2, Send, ShieldCheck } from "lucide-react";
import { type Dispatch, type SetStateAction, useState } from "react";
import { toast } from "sonner";

import type { Space } from "@/lib/api";
import { calculatorLibraryApi, type LibraryCalculatorSummary, type PromotionScope } from "@/lib/scenarios";
import { cn } from "@/lib/utils";
import { Badge, Button, Input } from "../ui/primitives";
import { SC_TEXTAREA, ScDialog, ScField } from "./ui";

type UsePromotionRequestOptions = {
  calculator: LibraryCalculatorSummary;
  requestKind: "publish" | "update" | "enable_discovery";
  onClose: () => void;
  onSubmitted: () => void;
  isEnableDiscovery: boolean;
  figuresBefore: string;
  submitting: boolean;
  setSubmitting: Dispatch<SetStateAction<boolean>>;
  targetScope: PromotionScope;
  targetDivisionId: string;
  targetGroupId: string;
  targetSpaceId: string;
  targetSlug: string;
};

function usePromotionRequest({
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
}: UsePromotionRequestOptions) {
  const canSubmit =
    !submitting &&
    Boolean(targetSlug.trim()) &&
    (targetScope === "global" ||
      (targetScope === "division" && Boolean(targetDivisionId)) ||
      (targetScope === "group" && Boolean(targetGroupId)) ||
      (targetScope === "space" && Boolean(targetSpaceId)));
  const [whenToUse, setWhenToUse] = useState(calculator.when_to_use || "");
  const [desiredDiscoverable, setDesiredDiscoverable] = useState(
    isEnableDiscovery ? true : calculator.agent_discoverable,
  );
  const [figures, setFigures] = useState(figuresBefore);
  const [rationale, setRationale] = useState("");
  const handleSubmit = async () => {
    if (!canSubmit) return;
    setSubmitting(true);
    try {
      const res = await calculatorLibraryApi.promote(calculator.calc_id, {
        request_kind: requestKind,
        target_scope: targetScope,
        ...(targetScope === "division" ? { target_division_id: targetDivisionId } : {}),
        ...(targetScope === "group" ? { target_group_id: targetGroupId } : {}),
        ...(targetScope === "space" ? { target_space_id: targetSpaceId } : {}),
        target_slug: targetSlug.trim().toLowerCase(),
        desired_agent_discoverable: desiredDiscoverable,
        ...(desiredDiscoverable && figures.trim() !== figuresBefore
          ? {
              desired_required_for: figures
                .split(/[,;\n]/)
                .map((f) => f.trim())
                .filter(Boolean),
            }
          : {}),
        when_to_use: whenToUse.trim(),
        rationale: rationale.trim(),
      });
      toast.success(
        res.applied
          ? `Published "${calculator.title}" to ${res.request.target_scope_label}`
          : `Submitted "${calculator.title}" for approval (${res.request.target_scope_label})`,
      );
      onSubmitted();
      onClose();
    } catch (err) {
      toast.error((err as Error).message || "Could not submit promotion request.");
    } finally {
      setSubmitting(false);
    }
  };
  return {
    canSubmit,
    whenToUse,
    setWhenToUse,
    desiredDiscoverable,
    setDesiredDiscoverable,
    figures,
    setFigures,
    rationale,
    setRationale,
    handleSubmit,
  };
}

type PromotionScopeFieldProps = {
  divisions: { division_id: string; name: string }[];
  groups: { group_id: string; display_name: string }[];
  sharedSpaces: Space[];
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
};

function PromotionScopeField({
  divisions,
  groups,
  sharedSpaces,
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
}: PromotionScopeFieldProps) {
  return (
    <>
      <ScField label="Target audience" htmlFor="promo-scope">
        <select
          id="promo-scope"
          className="sc-select !w-full !max-w-none"
          value={targetScope}
          onChange={(e) => setTargetScope(e.target.value as PromotionScope)}
        >
          {divisions.length > 0 && <option value="division">Division</option>}
          {groups.length > 0 && <option value="group">Group (ACG)</option>}
          {sharedSpaces.length > 0 && <option value="space">Single shared space</option>}
          <option value="global">Firm-wide (Global)</option>
        </select>
      </ScField>

      {targetScope === "division" && (
        <ScField label="Division" htmlFor="promo-division">
          <select
            id="promo-division"
            className="sc-select !w-full !max-w-none"
            value={targetDivisionId}
            onChange={(e) => setTargetDivisionId(e.target.value)}
          >
            {divisions.map((d) => (
              <option key={d.division_id} value={d.division_id}>
                {d.name}
              </option>
            ))}
          </select>
        </ScField>
      )}

      {targetScope === "group" && (
        <ScField label="Group" htmlFor="promo-group">
          <select
            id="promo-group"
            className="sc-select !w-full !max-w-none"
            value={targetGroupId}
            onChange={(e) => setTargetGroupId(e.target.value)}
          >
            {groups.map((g) => (
              <option key={g.group_id} value={g.group_id}>
                {g.display_name}
              </option>
            ))}
          </select>
        </ScField>
      )}

      {targetScope === "space" && (
        <ScField label="Shared space" htmlFor="promo-space">
          <select
            id="promo-space"
            className="sc-select !w-full !max-w-none"
            value={targetSpaceId}
            onChange={(e) => setTargetSpaceId(e.target.value)}
          >
            {sharedSpaces.map((sp) => (
              <option key={sp.space_id} value={sp.space_id}>
                {sp.name}
              </option>
            ))}
          </select>
        </ScField>
      )}

      <ScField
        label="Published slug (how agents & users reference it)"
        htmlFor="promo-slug"
        hint="If this slug already exists at the target scope, approval publishes a new version."
      >
        <Input
          id="promo-slug"
          value={targetSlug}
          onChange={(e) => setTargetSlug(e.target.value)}
          placeholder="e.g. fund-iv-carry-waterfall"
          maxLength={48}
        />
      </ScField>
    </>
  );
}

type PromotionFiguresProps = {
  agentsEnabled: boolean;
  isEnableDiscovery: boolean;
  whenToUse: string;
  setWhenToUse: Dispatch<SetStateAction<string>>;
  desiredDiscoverable: boolean;
  setDesiredDiscoverable: Dispatch<SetStateAction<boolean>>;
  figures: string;
  setFigures: Dispatch<SetStateAction<string>>;
};

function PromotionFigures({
  agentsEnabled,
  isEnableDiscovery,
  whenToUse,
  setWhenToUse,
  desiredDiscoverable,
  setDesiredDiscoverable,
  figures,
  setFigures,
}: PromotionFiguresProps) {
  return (
    <div className="border border-[var(--line)] rounded-lg px-3 py-2.5 flex flex-col gap-2 bg-[var(--card)]">
      <label
        className={cn(
          "flex items-center justify-between gap-2 text-[13px] font-[550]",
          isEnableDiscovery ? "cursor-default" : "cursor-pointer",
        )}
      >
        <span className="inline-flex items-center gap-1.5">
          <Bot size={14} className="text-[var(--brand-accent)]" />
          Discoverable by agents once approved
        </span>
        <input
          type="checkbox"
          checked={desiredDiscoverable}
          disabled={isEnableDiscovery}
          onChange={(e) => setDesiredDiscoverable(e.target.checked)}
        />
      </label>
      {!agentsEnabled && desiredDiscoverable && (
        <span className="lbl text-[11.5px]">
          Note: &ldquo;Agent calculator use &amp; discovery&rdquo; is currently disabled by your admin; once
          enabled, agents will discover this calculator automatically.
        </span>
      )}
      <ScField label="When should agents use this calculator?" htmlFor="promo-when">
        <Input
          id="promo-when"
          value={whenToUse}
          onChange={(e) => setWhenToUse(e.target.value)}
          placeholder="e.g. Use whenever calculating adjusted EBITDA or covenant headroom for Credit funds"
          maxLength={400}
        />
      </ScField>
      {desiredDiscoverable && (
        <ScField
          label={
            <span className="inline-flex items-center gap-1.5">
              <BadgeCheck size={13} className="text-[var(--brand-accent)]" /> Required for these figures
            </span>
          }
          htmlFor="promo-required"
          hint={`Optional. Agents must then use this calculator whenever they state one of them, and an answer that doesn't is marked. Write each name the way people do, separated by commas: Net IRR, not just IRR.${isEnableDiscovery ? "" : " If this updates a calculator that is already required, leave it empty to keep its figures."}`}
        >
          <Input
            id="promo-required"
            value={figures}
            onChange={(e) => setFigures(e.target.value)}
            placeholder="e.g. Net IRR, Covenant headroom"
            maxLength={620}
          />
        </ScField>
      )}
    </div>
  );
}

export function PromoteCalculatorModal({
  calculator,
  requestKind = "publish",
  spaces,
  divisions,
  groups,
  agentsEnabled,
  onClose,
  onSubmitted,
}: {
  calculator: LibraryCalculatorSummary;
  requestKind?: "publish" | "update" | "enable_discovery";
  spaces: Space[];
  divisions: { division_id: string; name: string }[];
  groups: { group_id: string; display_name: string }[];
  agentsEnabled: boolean;
  onClose: () => void;
  onSubmitted: () => void;
}) {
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
  const {
    canSubmit,
    whenToUse,
    setWhenToUse,
    desiredDiscoverable,
    setDesiredDiscoverable,
    figures,
    setFigures,
    rationale,
    setRationale,
    handleSubmit,
  } = usePromotionRequest({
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
          whenToUse={whenToUse}
          setWhenToUse={setWhenToUse}
          desiredDiscoverable={desiredDiscoverable}
          setDesiredDiscoverable={setDesiredDiscoverable}
          figures={figures}
          setFigures={setFigures}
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
