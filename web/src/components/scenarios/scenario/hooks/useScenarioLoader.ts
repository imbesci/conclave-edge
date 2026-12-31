import { closeEvidencePanel } from "@/components/viewers/evidence/evidence-viewer-helpers";
import { ApiError } from "@/lib/http/request";
import { Engine } from "@/lib/calculators/engine/engine";
import { type Values } from "@/lib/calculators/engine/engine-types";
import { scenariosApi } from "@/lib/calculators/scenarios-api";
import { type ScenarioDetail, type ScenarioVersionConflict } from "@/lib/calculators/scenario-types";
import { type Dispatch, type SetStateAction, useState, useRef, useCallback, useEffect, useMemo } from "react";
import type { PendingSave } from "../scenario-types";

type UseScenarioLoaderOptions = {
  scenarioId: string;
  refreshRoomList: (spaceId: string) => void;
  detail: ScenarioDetail | null;
  setDetail: Dispatch<SetStateAction<ScenarioDetail | null>>;
  setLoading: Dispatch<SetStateAction<boolean>>;
  setErrorKind: Dispatch<SetStateAction<"none" | "error" | "access">>;
  setErrorMsg: Dispatch<SetStateAction<string>>;
  setValues: Dispatch<SetStateAction<Values>>;
  setActiveCaseName: Dispatch<SetStateAction<string>>;
  setDetailTab: Dispatch<SetStateAction<"working" | "sources" | "periods">>;
  saveModalMode: "base" | "closed" | "case";
  setSaveModalMode: Dispatch<SetStateAction<"base" | "closed" | "case">>;
};
export function useScenarioLoader({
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
}: UseScenarioLoaderOptions) {
  const [versionConflict, setVersionConflict] = useState<{
    conflict: ScenarioVersionConflict;
    pending: PendingSave;
  } | null>(null);
  const [copiedLink, setCopiedLink] = useState(false);
  const [templateModalOpen, setTemplateModalOpen] = useState(false);
  const shownIdRef = useRef<string | null>(null);
  const loadSeq = useRef(0);
  const loadScenario = useCallback(
    async (id: string) => {
      const seq = ++loadSeq.current;
      setLoading(true);
      setErrorKind("none");
      setErrorMsg("");
      setSaveModalMode("closed");
      setVersionConflict(null);
      setTemplateModalOpen(false);
      setCopiedLink(false);
      try {
        const data = await scenariosApi.get(id);
        if (loadSeq.current !== seq) return;
        shownIdRef.current = data.scenario_id;
        setDetail(data);
        const base: Values = {};
        for (const inp of data.document.inputs) base[inp.name] = inp.default;
        setValues(base);
        setActiveCaseName("Base case");
        setDetailTab("working");
        refreshRoomList(data.space_id);
      } catch (err) {
        if (loadSeq.current !== seq) return;
        shownIdRef.current = null;
        setDetail(null);
        if (err instanceof ApiError && (err.status === 404 || err.status === 403)) {
          setErrorKind("access");
          setErrorMsg(
            "This calculator is unavailable. It may have been removed, or you may no longer have access to its room.",
          );
        } else {
          setErrorKind("error");
          setErrorMsg((err as Error).message || "Could not load this calculator.");
        }
      } finally {
        if (loadSeq.current === seq) setLoading(false);
      }
    },
    [refreshRoomList],
  );
  useEffect(() => {
    if (shownIdRef.current === scenarioId) {
      loadSeq.current++;
      setLoading(false);
      return;
    }
    void loadScenario(scenarioId);
  }, [scenarioId, loadScenario]);
  useEffect(() => {
    if (saveModalMode !== "closed" || templateModalOpen || versionConflict) closeEvidencePanel();
  }, [saveModalMode, templateModalOpen, versionConflict]);
  const engine = useMemo(() => {
    if (!detail) return null;
    try {
      return new Engine(detail.document, detail.order);
    } catch {
      return null;
    }
  }, [detail]);
  return {
    versionConflict,
    setVersionConflict,
    copiedLink,
    setCopiedLink,
    templateModalOpen,
    setTemplateModalOpen,
    shownIdRef,
    loadScenario,
    engine,
  };
}
