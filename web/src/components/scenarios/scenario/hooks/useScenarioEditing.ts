import type { AppRoute } from "@/lib/navigation/route-types";
import { useMemo, useState } from "react";
import { useScenarioInputs } from "./useScenarioInputs";
import { useScenarioSaving } from "./useScenarioSaving";
import { useScenarioState } from "./useScenarioState";

export function useScenarioEditing(
  navigate: (route: AppRoute, replace?: boolean) => void,
  scenarioState: ReturnType<typeof useScenarioState>,
) {
  const {
    refreshRoomList,
    saveModalMode,
    setSaveModalMode,
    detail,
    setDetail,
    setErrorKind,
    setErrorMsg,
    values,
    setValues,
    activeCaseName,
    setActiveCaseName,
    scenarioLoader,
  } = scenarioState;
  const { engine } = scenarioLoader;
  const liveRun = useMemo(() => (engine ? engine.run(values) : null), [engine, values]);
  const liveResults = useMemo(() => (engine && liveRun ? engine.results(liveRun) : []), [engine, liveRun]);
  const liveGrid = useMemo(
    () => (engine && liveRun && detail?.document.sensitivity ? engine.grid(liveRun) : null),
    [engine, liveRun, detail],
  );
  const scenarioInputs = useScenarioInputs(detail, values, setValues, setActiveCaseName);
  const { hasChanges, applyCase } = scenarioInputs;
  const resetToBase = () => applyCase("Base case", {});
  const [postToRoom, setPostToRoom] = useState(false);
  const [caseName, setCaseName] = useState("");
  const [saveNote, setSaveNote] = useState("");
  const scenarioSaving = useScenarioSaving({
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
  });

  const [compareOpen, setCompareOpen] = useState(true);
  return {
    liveRun,
    liveResults,
    liveGrid,
    scenarioInputs,
    resetToBase,
    postToRoom,
    setPostToRoom,
    caseName,
    setCaseName,
    saveNote,
    setSaveNote,
    scenarioSaving,
    compareOpen,
    setCompareOpen,
  };
}
