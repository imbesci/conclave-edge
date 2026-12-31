import { calculatorLibraryApi } from "@/lib/calculators/library-api";
import { type LibraryCalculatorSummary, type PromotionScope } from "@/lib/calculators/library-types";
import { type Dispatch, type SetStateAction, useState } from "react";
import { toast } from "sonner";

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
export function usePromotionRequest({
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
