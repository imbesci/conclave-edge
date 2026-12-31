import type { Result, Run, Values } from "@/lib/calculators/engine/engine-types";
import type { ScenarioDetail, ScenarioCaseDoc } from "@/lib/calculators/scenario-types";
import { toast } from "sonner";
import { valuesEqual } from "../scenario-helpers";
import type { PendingSave } from "../scenario-types";
import type { AppRoute } from "@/lib/navigation/route-types";
import type { Dispatch, SetStateAction } from "react";
import { useCaseActions } from "./useCaseActions";
import { useScenarioLoader } from "./useScenarioLoader";
import { useScenarioSave } from "./useScenarioSave";

type UseSaveVersionOptions = {
  detail: ScenarioDetail | null;
  values: Values;
  saveModalMode: "base" | "closed" | "case";
  caseName: string;
  saveNote: string;
  postToRoom: boolean;
  saving: boolean;
  executeSave: (pending: PendingSave, overwriteNewer?: boolean) => Promise<void>;
};
export function useSaveVersion({
  detail,
  values,
  saveModalMode,
  caseName,
  saveNote,
  postToRoom,
  saving,
  executeSave,
}: UseSaveVersionOptions) {
  const handleSaveVersion = async () => {
    if (!detail || saving) return;
    if (saveModalMode === "case") {
      const trimmed = caseName.trim();
      if (!trimmed) return void toast.error("Enter a name for this case.");
      if (trimmed.toLowerCase() === "base case")
        return void toast.error("Choose a name other than Base case.");
      const overrides: Values = {};
      for (const inp of detail.document.inputs) {
        if (!valuesEqual(values[inp.name], inp.default)) overrides[inp.name] = values[inp.name]!;
      }
      const existing = [...(detail.document.cases ?? [])];
      const idx = existing.findIndex((c) => c.name.toLowerCase() === trimmed.toLowerCase());
      const nextCase: ScenarioCaseDoc = {
        name: trimmed,
        values: overrides,
        ...(saveNote.trim() ? { note: saveNote.trim() } : {}),
      };
      if (idx >= 0) existing[idx] = nextCase;
      else existing.push(nextCase);
      await executeSave({
        scenarioId: detail.scenario_id,
        kind: "case",
        caseName: trimmed,
        payload: {
          cases: existing,
          note: saveNote.trim() || `Saved case "${trimmed}"`,
          post_message: postToRoom,
          base_version: detail.version,
        },
      });
      return;
    }
    await executeSave({
      scenarioId: detail.scenario_id,
      kind: "base",
      payload: {
        defaults: values,
        note: saveNote.trim() || "Updated starting assumptions",
        post_message: postToRoom,
        base_version: detail.version,
      },
    });
  };
  return handleSaveVersion;
}
type UseScenarioSavingOptions = {
  navigate: (route: AppRoute, replace?: boolean) => void;
  refreshRoomList: (spaceId: string) => void;
  saveModalMode: "closed" | "base" | "case";
  setSaveModalMode: Dispatch<SetStateAction<"closed" | "base" | "case">>;
  detail: ScenarioDetail | null;
  setDetail: Dispatch<SetStateAction<ScenarioDetail | null>>;
  setErrorKind: Dispatch<SetStateAction<"none" | "error" | "access">>;
  setErrorMsg: Dispatch<SetStateAction<string>>;
  values: Values;
  activeCaseName: string;
  setActiveCaseName: Dispatch<SetStateAction<string>>;
  scenarioLoader: ReturnType<typeof useScenarioLoader>;
  liveRun: Run | null;
  liveResults: Result[];
  hasChanges: boolean;
  resetToBase: () => void;
  postToRoom: boolean;
  setPostToRoom: Dispatch<SetStateAction<boolean>>;
  caseName: string;
  setCaseName: Dispatch<SetStateAction<string>>;
  saveNote: string;
  setSaveNote: Dispatch<SetStateAction<string>>;
};
export function useScenarioSaving({
  navigate,
  refreshRoomList,
  saveModalMode,
  setSaveModalMode,
  detail,
  setDetail,
  setErrorKind,
  setErrorMsg,
  values,
  activeCaseName,
  setActiveCaseName,
  scenarioLoader,
  liveRun,
  liveResults,
  hasChanges,
  resetToBase,
  postToRoom,
  setPostToRoom,
  caseName,
  setCaseName,
  saveNote,
  setSaveNote,
}: UseScenarioSavingOptions) {
  const { setVersionConflict, setCopiedLink, engine } = scenarioLoader;

  const openSaveModal = (mode: "case" | "base") => {
    setVersionConflict(null);
    setSaveModalMode(mode);
    setCaseName(mode === "case" && activeCaseName !== "Base case" ? activeCaseName : "");
    setSaveNote("");
    setPostToRoom(false);
  };
  const scenarioSave = useScenarioSave({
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
  });
  const { saving, executeSave } = scenarioSave;
  const handleSaveVersion = useSaveVersion({
    detail,
    values,
    saveModalMode,
    caseName,
    saveNote,
    postToRoom,
    saving,
    executeSave,
  });
  const caseActions = useCaseActions({
    navigate,
    detail,
    setDetail,
    values,
    activeCaseName,
    setCopiedLink,
    engine,
    liveRun,
    liveResults,
    hasChanges,
    saving,
    executeSave,
  });
  return { openSaveModal, scenarioSave, saving, executeSave, handleSaveVersion, caseActions };
}
