import { useFeature } from "@/lib/account/feature-flags";
import type { Values } from "@/lib/calculators/engine/engine-types";
import type { ScenarioSummary, ScenarioDetail } from "@/lib/calculators/scenario-types";
import { scenariosApi } from "@/lib/calculators/scenarios-api";
import { useState, useRef, useCallback } from "react";
import { useScenarioLoader } from "./useScenarioLoader";

export function useScenarioState(scenarioId: string) {
  const canUserAuthor = useFeature("calculators");
  const [roomScenarios, setRoomScenarios] = useState<ScenarioSummary[]>([]);
  const roomListSeq = useRef(0);
  const refreshRoomList = useCallback((spaceId: string) => {
    const seq = ++roomListSeq.current;
    void scenariosApi
      .listForSpace(spaceId)
      .then((list) => roomListSeq.current === seq && setRoomScenarios(list))
      .catch(() => roomListSeq.current === seq && setRoomScenarios([]));
  }, []);
  const [saveModalMode, setSaveModalMode] = useState<"closed" | "case" | "base">("closed");
  const [detail, setDetail] = useState<ScenarioDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [errorKind, setErrorKind] = useState<"none" | "access" | "error">("none");
  const [errorMsg, setErrorMsg] = useState("");
  const [values, setValues] = useState<Values>({});
  const [activeCaseName, setActiveCaseName] = useState("Base case");
  const [detailTab, setDetailTab] = useState<"working" | "sources" | "periods">("working");
  const scenarioLoader = useScenarioLoader({
    scenarioId,
    refreshRoomList,
    detail,
    setDetail,
    setLoading,
    setErrorKind,
    setErrorMsg,
    setValues,
    setActiveCaseName,
    setDetailTab,
    saveModalMode,
    setSaveModalMode,
  });
  return {
    canUserAuthor,
    roomScenarios,
    refreshRoomList,
    saveModalMode,
    setSaveModalMode,
    detail,
    setDetail,
    loading,
    errorKind,
    setErrorKind,
    errorMsg,
    setErrorMsg,
    values,
    setValues,
    activeCaseName,
    setActiveCaseName,
    detailTab,
    setDetailTab,
    scenarioLoader,
  };
}
