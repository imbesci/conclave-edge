import type { SpaceDetail, Artifact, Approval, Message } from "@/lib/api";
import { gridsApi } from "@/lib/grids/grids-api";
import { type RoomFileItem } from "@/lib/grids/grid-types";
import { isScenarioArtifact } from "@/lib/calculators/scenarios-api";
import { startVisibleInterval } from "@/lib/interface/visibility-poll";
import { type Dispatch, type SetStateAction, useMemo, useState, useCallback, useEffect } from "react";
import { ASIDE_WIDTH_KEY } from "../aside-types";

type UseAsideContentOptions = {
  space: SpaceDetail;
  files: Artifact[];
  approvals: Approval[];
  questions: Message[];
  asideWidth: number;
  setAsideWidth: Dispatch<SetStateAction<number>>;
  setResizing: Dispatch<SetStateAction<boolean>>;
};
type UseAsideFilesOptions = {
  space: SpaceDetail;
  files: Artifact[];
  approvals: Approval[];
  questions: Message[];
  asideWidth: number;
  setAsideWidth: Dispatch<SetStateAction<number>>;
  setResizing: Dispatch<SetStateAction<boolean>>;
};

function useAsideFiles({
  space,
  files,
  approvals,
  questions,
  asideWidth,
  setAsideWidth,
  setResizing,
}: UseAsideFilesOptions) {
  const nonScenarioFiles = useMemo(() => files.filter((f) => !isScenarioArtifact(f)), [files]);

  const latestFiles = useMemo(() => {
    const latest = new Map<string, Artifact>();
    for (const f of nonScenarioFiles) {
      const id = f.series_id ?? f.artifact_id;
      const seen = latest.get(id);
      if (!seen || (f.version ?? 1) > (seen.version ?? 1)) latest.set(id, f);
    }
    return [...latest.values()];
  }, [nonScenarioFiles]);

  const [fileTextStates, setFileTextStates] = useState<Map<string, RoomFileItem>>(() => new Map());

  const loadFileStates = useCallback(async () => {
    if (nonScenarioFiles.length === 0) {
      setFileTextStates(new Map());
      return;
    }
    try {
      const page = await gridsApi.listRoomFiles(space.space_id, { limit: 200 });
      setFileTextStates(new Map(page.files.map((item) => [item.artifact_id, item])));
    } catch {}
  }, [space.space_id, nonScenarioFiles.length]);

  useEffect(() => {
    void loadFileStates();
  }, [loadFileStates, nonScenarioFiles]);

  const anyFileReading = useMemo(() => {
    for (const st of fileTextStates.values()) {
      if (st.text_state === "waiting" || st.text_state === "reading") return true;
    }
    return false;
  }, [fileTextStates]);

  useEffect(() => {
    if (!anyFileReading) return;
    return startVisibleInterval(() => void loadFileStates(), 3000);
  }, [anyFileReading, loadFileStates]);

  const persistWidth = useCallback((w: number) => {
    const clamped = Math.max(256, Math.min(520, Math.round(w)));
    setAsideWidth(clamped);
    try {
      localStorage.setItem(ASIDE_WIDTH_KEY, String(clamped));
    } catch {}
  }, []);

  const startResize = (e: React.PointerEvent) => {
    e.preventDefault();
    const startX = e.clientX;
    const startW = asideWidth;
    setResizing(true);
    const onMove = (ev: PointerEvent) => {
      persistWidth(startW + (startX - ev.clientX));
    };
    const onUp = () => {
      setResizing(false);
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  };

  const pendingApprovals = approvals.filter((a) => a.status === "pending");
  const waitingWords = [
    pendingApprovals.length > 0 && `${pendingApprovals.length} waiting for approval`,
    questions.length > 0 && `${questions.length} waiting for an answer`,
  ]
    .filter(Boolean)
    .join(", ");
  return { nonScenarioFiles, latestFiles, fileTextStates, startResize, pendingApprovals, waitingWords };
}

export function useAsideContent({
  space,
  files,
  approvals,
  questions,
  asideWidth,
  setAsideWidth,
  setResizing,
}: UseAsideContentOptions) {
  const roomScenarios = useMemo(() => {
    const bySeries = new Map<string, Artifact>();
    for (const f of files) {
      if (!isScenarioArtifact(f)) continue;
      const key = f.series_id || f.artifact_id;
      const prev = bySeries.get(key);
      if (!prev || (f.version ?? 1) > (prev.version ?? 1)) {
        bySeries.set(key, f);
      }
    }
    return [...bySeries.values()];
  }, [files]);

  const { nonScenarioFiles, latestFiles, fileTextStates, startResize, pendingApprovals, waitingWords } =
    useAsideFiles({ space, files, approvals, questions, asideWidth, setAsideWidth, setResizing });
  return {
    roomScenarios,
    nonScenarioFiles,
    latestFiles,
    fileTextStates,
    startResize,
    pendingApprovals,
    waitingWords,
  };
}
