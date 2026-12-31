import type { Space } from "@/lib/api";
import type { LibraryListResponse, LibraryCalculatorSummary } from "@/lib/calculators/library-types";
import type { AppRoute } from "@/lib/navigation/route-types";
import type { Dispatch, SetStateAction } from "react";
import { CalculatorPromotionReviewModal } from "../promotion/CalculatorPromotionReviewModal";
import { PromoteCalculatorModal } from "../promotion/PromoteCalculatorModal";
import { TemplatePickerModal } from "./TemplatePickerModal";
import { useCalculatorDirectory } from "./useCalculatorDirectory";

type PromoteDialogProps = {
  spaces: Space[];
  effectiveAgentsOn: boolean;
  library: LibraryListResponse | null;
  loadAll: () => void;
  promoteTarget: { calc: LibraryCalculatorSummary; kind: "publish" | "update" | "enable_discovery" };
  setPromoteTarget: Dispatch<
    SetStateAction<{ calc: LibraryCalculatorSummary; kind: "publish" | "update" | "enable_discovery" } | null>
  >;
};
function PromoteDialog({
  spaces,
  effectiveAgentsOn,
  library,
  loadAll,
  promoteTarget,
  setPromoteTarget,
}: PromoteDialogProps) {
  return (
    <PromoteCalculatorModal
      calculator={promoteTarget.calc}
      requestKind={promoteTarget.kind}
      spaces={spaces}
      divisions={library?.divisions ?? []}
      groups={library?.groups ?? []}
      agentsEnabled={effectiveAgentsOn}
      onClose={() => setPromoteTarget(null)}
      onSubmitted={loadAll}
    />
  );
}
type LibraryDialogsProps = {
  spaces: Space[];
  navigate: (route: AppRoute, replace?: boolean) => void;
  onApprovalsChanged: (() => void) | undefined;
  calculatorDirectory: ReturnType<typeof useCalculatorDirectory>;
};
export function LibraryDialogs({
  spaces,
  navigate,
  onApprovalsChanged,
  calculatorDirectory,
}: LibraryDialogsProps) {
  const {
    effectiveAgentsOn,
    reviewPromoId,
    setReviewPromoId,
    pickerOpen,
    setPickerOpen,
    calculatorLibrary,
    calculatorSharing,
  } = calculatorDirectory;
  const { library, loadAll } = calculatorLibrary;
  const { promoteTarget, setPromoteTarget } = calculatorSharing;
  return (
    <>
      {pickerOpen && (
        <TemplatePickerModal
          spaces={spaces}
          onClose={() => setPickerOpen(false)}
          onCreated={(id) => navigate({ view: "scenario", scenarioId: id })}
        />
      )}

      {promoteTarget && (
        <PromoteDialog
          spaces={spaces}
          effectiveAgentsOn={effectiveAgentsOn}
          library={library}
          loadAll={loadAll}
          promoteTarget={promoteTarget}
          setPromoteTarget={setPromoteTarget}
        />
      )}

      {reviewPromoId && (
        <CalculatorPromotionReviewModal
          requestId={reviewPromoId}
          onClose={() => setReviewPromoId(null)}
          onDecided={() => {
            loadAll();
            onApprovalsChanged?.();
          }}
        />
      )}
    </>
  );
}
