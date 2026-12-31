import { ApiError } from "@/lib/http/request";
import type { AppRoute } from "@/lib/navigation/route-types";
import { scenariosApi, parseScenarioVersionConflict } from "@/lib/calculators/scenarios-api";
import { type ScenarioDetail } from "@/lib/calculators/scenario-types";
import { type Dispatch, type SetStateAction, useState } from "react";
import { toast } from "sonner";
import type { PendingSave } from "../scenario-types";
import { useScenarioLoader } from "./useScenarioLoader";

type UseScenarioSaveOptions = {
  navigate: (route: AppRoute, replace?: boolean) => void;
  refreshRoomList: (spaceId: string) => void;
  detail: ScenarioDetail | null;
  setDetail: Dispatch<SetStateAction<ScenarioDetail | null>>;
  setErrorKind: Dispatch<SetStateAction<"none" | "error" | "access">>;
  setErrorMsg: Dispatch<SetStateAction<string>>;
  activeCaseName: string;
  setActiveCaseName: Dispatch<SetStateAction<string>>;
  setSaveModalMode: Dispatch<SetStateAction<"base" | "closed" | "case">>;
  scenarioLoader: ReturnType<typeof useScenarioLoader>;
  resetToBase: () => void;
};
export function useScenarioSave({
  navigate,
  refreshRoomList,
  detail,
  setDetail,
  setErrorKind,
  setErrorMsg,
  activeCaseName,
  setActiveCaseName,
  setSaveModalMode,
  scenarioLoader,
  resetToBase,
}: UseScenarioSaveOptions) {
  const { versionConflict, setVersionConflict, shownIdRef, loadScenario } = scenarioLoader;

  const [saving, setSaving] = useState(false);
  const executeSave = async (pending: PendingSave, overwriteNewer = false) => {
    setSaving(true);
    const before = shownIdRef.current;
    try {
      const created = await scenariosApi.saveVersion(pending.scenarioId, {
        ...pending.payload,
        ...(overwriteNewer ? { overwrite_newer: true } : {}),
      });
      setVersionConflict(null);
      if (shownIdRef.current !== before) return void toast.success(`Saved as v${created.version}`);
      setSaveModalMode("closed");
      shownIdRef.current = created.scenario_id;
      setDetail(created);
      refreshRoomList(created.space_id);
      if (pending.kind === "case") {
        toast.success(`Saved "${pending.caseName}" as v${created.version}`);
        setActiveCaseName(pending.caseName || "Base case");
      } else if (pending.kind === "base") {
        toast.success(`Saved starting assumptions as v${created.version}`);
        setActiveCaseName("Base case");
      } else {
        toast.success(`Removed "${pending.caseName}" (v${created.version})`);
        if (pending.caseName && activeCaseName.toLowerCase() === pending.caseName.toLowerCase())
          resetToBase();
      }
      navigate({ view: "scenario", scenarioId: created.scenario_id }, true);
    } catch (err) {
      const conflict = parseScenarioVersionConflict(err);
      if (conflict) return setVersionConflict({ conflict, pending });
      if (err instanceof ApiError && err.status === 404) {
        shownIdRef.current = null;
        setSaveModalMode("closed");
        setVersionConflict(null);
        setDetail(null);
        setErrorKind("access");
        setErrorMsg("This calculator was removed from the room.");
        toast.error("This calculator was removed from the room.");
        return;
      }
      toast.error(
        (err as Error).message ||
          (pending.kind === "case"
            ? "Could not save case."
            : pending.kind === "base"
              ? "Could not save new version."
              : "Could not remove case."),
      );
    } finally {
      setSaving(false);
    }
  };
  const [openingConflictVersion, setOpeningConflictVersion] = useState(false);
  const handleOpenConflictVersion = async () => {
    if (!detail || !versionConflict || openingConflictVersion) return;
    setOpeningConflictVersion(true);
    try {
      let targetId = versionConflict.conflict.scenario_id;
      if (!targetId) {
        const fresh = await scenariosApi.get(detail.scenario_id);
        targetId =
          fresh.versions.find((v) => v.version === versionConflict.conflict.version)?.scenario_id ||
          fresh.latest_scenario_id;
      }
      setVersionConflict(null);
      setSaveModalMode("closed");
      if (targetId && targetId !== detail.scenario_id) navigate({ view: "scenario", scenarioId: targetId });
      else if (targetId) void loadScenario(targetId);
    } catch (err) {
      toast.error((err as Error).message || "Could not open newer version.");
    } finally {
      setOpeningConflictVersion(false);
    }
  };
  return { saving, executeSave, openingConflictVersion, handleOpenConflictVersion };
}
