import { invalidateSpaceCache } from "@/lib/api";
import { confirmDialog } from "@/lib/interface/confirm";
import { ApiError } from "@/lib/http/request";
import type { AppRoute } from "@/lib/navigation/route-types";
import { calculatorLibraryApi } from "@/lib/calculators/library-api";
import { type LibraryCalculatorSummary, type CalculatorPromotion } from "@/lib/calculators/library-types";
import { scenariosApi } from "@/lib/calculators/scenarios-api";
import { type ScenarioSummary } from "@/lib/calculators/scenario-types";
import { type Dispatch, type SetStateAction, useState } from "react";
import { toast } from "sonner";

function useCalculatorCommands(
  navigate: (route: AppRoute, replace?: boolean) => void,
  onApprovalsChanged: (() => void) | undefined,
  loadAll: () => void,
) {
  const forkToPersonal = async (calc: LibraryCalculatorSummary) => {
    try {
      const created = await calculatorLibraryApi.create({
        from_calc_id: calc.calc_id,
        title: `${calc.title} (Copy)`,
      });
      toast.success(`Saved personal copy "${created.title}"`);
      navigate({ view: "calculator-builder", calcId: created.calc_id });
    } catch (err) {
      toast.error((err as Error).message || "Could not fork calculator.");
    }
  };
  const archivePersonal = async (calc: LibraryCalculatorSummary) => {
    if (
      !(await confirmDialog({
        title: `Archive "${calc.title}"?`,
        body: "It will be removed from your library and agents will no longer discover it.",
        confirm: "Archive",
        danger: true,
      }))
    )
      return;
    try {
      await calculatorLibraryApi.archive(calc.calc_id);
      toast.success(`Archived "${calc.title}"`);
      loadAll();
    } catch (err) {
      toast.error((err as Error).message || "Could not archive calculator.");
    }
  };
  const [removingId, setRemovingId] = useState<string | null>(null);
  const removeRoomScenario = async (sc: ScenarioSummary) => {
    if (removingId) return;
    if (
      !(await confirmDialog({
        title: `Remove "${sc.title}" from ${sc.space_name}?`,
        body: "It will be removed from this room and agents here will no longer be able to use this room copy. Library calculators and exported Excel files are not removed.",
        confirm: "Remove",
        danger: true,
      }))
    )
      return;
    setRemovingId(sc.scenario_id);
    try {
      await scenariosApi.remove(sc.scenario_id);
      invalidateSpaceCache(sc.space_id);
      toast.success(`Removed "${sc.title}" from ${sc.space_name}`);
      loadAll();
    } catch (err) {
      if (err instanceof ApiError && err.status === 404) {
        invalidateSpaceCache(sc.space_id);
        toast.success(`Removed "${sc.title}" from ${sc.space_name}`);
        loadAll();
        return;
      }
      toast.error((err as Error).message || "Could not remove calculator.");
    } finally {
      setRemovingId(null);
    }
  };
  const withdrawPromotion = async (promo: CalculatorPromotion) => {
    try {
      await calculatorLibraryApi.cancelPromotion(promo.request_id, "Withdrawn by author");
      toast.success(`Withdrew promotion request for "${promo.title}"`);
      loadAll();
      onApprovalsChanged?.();
    } catch (err) {
      toast.error((err as Error).message || "Could not cancel promotion request.");
    }
  };
  return { forkToPersonal, archivePersonal, removingId, removeRoomScenario, withdrawPromotion };
}

export function useCalculatorActions(
  navigate: (route: AppRoute, replace?: boolean) => void,
  onApprovalsChanged: (() => void) | undefined,
  loadAll: () => void,
  setTogglingId: Dispatch<SetStateAction<string | null>>,
) {
  const stopRequiring = async (calc: LibraryCalculatorSummary) => {
    const ok = await confirmDialog({
      title: `Stop requiring "${calc.title}"?`,
      body: `Agents can then work out ${calc.required_for?.join(", ")} another way, and answers are no longer marked. Requiring it again needs approval.`,
      confirm: "Stop requiring",
      danger: true,
    });
    if (!ok) return;
    setTogglingId(calc.calc_id);
    try {
      await calculatorLibraryApi.patch(calc.calc_id, { required_for: [] });
      toast.success(`"${calc.title}" is no longer required`);
      loadAll();
    } catch (err) {
      toast.error((err as Error).message || "Could not change it.");
    } finally {
      setTogglingId(null);
    }
  };
  const { forkToPersonal, archivePersonal, removingId, removeRoomScenario, withdrawPromotion } =
    useCalculatorCommands(navigate, onApprovalsChanged, loadAll);
  return {
    stopRequiring,
    forkToPersonal,
    archivePersonal,
    removingId,
    removeRoomScenario,
    withdrawPromotion,
  };
}
