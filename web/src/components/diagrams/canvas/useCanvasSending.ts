import type { DiagramDocument } from "@/lib/diagrams/diagram-types";
import { liveDiagram, type DiagramLiveHandle } from "@/lib/diagrams/live-diagram";
import { CaptureUpdateAction } from "@excalidraw/excalidraw";
import { useEffect, useRef, type RefObject } from "react";
import { elementSig, fitScene, readAllElements } from "./diagram-canvas-helpers";
import { handleLiveMessage, type LiveCanvas } from "./handle-live-message";
import { usePendingElements } from "./usePendingElements";

export type CanvasConnectionOptions = Omit<LiveCanvas, "refs" | "canvasSync" | "reconcileBase"> & {
  diagramId: string;
  seriesId: string;
  initialDocument: DiagramDocument;
  reconnectKey: number;
  effectiveLive: boolean;
  latestDiagramIdRef: RefObject<string>;
};

function stopRetrying({ retryTimerRef }: LiveCanvas["refs"]) {
  if (retryTimerRef.current === undefined) return;
  window.clearTimeout(retryTimerRef.current);
  retryTimerRef.current = undefined;
}

function sendLastChanges({ refs, readOnlyRef, canvasSync }: LiveCanvas, handle: DiagramLiveHandle) {
  const { sendTimerRef, pendingSendRef, livePausedRef, batchSeqRef } = refs;
  if (sendTimerRef.current === undefined) return;
  window.clearTimeout(sendTimerRef.current);
  sendTimerRef.current = undefined;
  const pending = pendingSendRef.current;
  pendingSendRef.current = null;
  if (!pending || readOnlyRef.current || livePausedRef.current) return;
  const changed = pending.filter((el) => !canvasSync.isKnownOrInFlight(el, elementSig(el)));
  if (changed.length > 0) handle.sendElements(changed, `b_${++batchSeqRef.current}`);
}

export function useCanvasSending({
  diagramId,
  seriesId,
  initialDocument,
  reconnectKey,
  effectiveLive,
  latestDiagramIdRef,
  readOnlyRef,
  cbRef,
  setDirty,
  runRemote,
  refs,
  canvasSync,
}: CanvasConnectionOptions & Pick<LiveCanvas, "refs" | "canvasSync">) {
  const { whenLoaded, recordAckedBaseline, isKnownOrInFlight, pushCollaborators, pauseLive } = canvasSync;
  const { transmitElements } = canvasSync;
  const { flushPendingElements, reconcileBase } = usePendingElements({
    refs,
    readOnlyRef,
    setDirty,
    runRemote,
    transmitElements,
  });

  const prevRef = useRef({ seriesId, diagramId, effectiveLive });
  const lastSelectionKeyRef = useRef("");
  useEffect(() => {
    const api = refs.apiRef.current;
    const prev = prevRef.current;
    const changed =
      prev.seriesId !== seriesId ||
      prev.effectiveLive !== effectiveLive ||
      (!effectiveLive && prev.diagramId !== diagramId);
    prevRef.current = { seriesId, diagramId, effectiveLive };
    if (!api || !changed) return;

    runRemote(() => {
      api.updateScene({
        elements: (initialDocument.elements ?? []) as never,
        captureUpdate: CaptureUpdateAction.NEVER,
      });
      recordAckedBaseline(readAllElements(api));
      lastSelectionKeyRef.current = "";
      cbRef.current.onSelectionChange?.([]);
      setDirty(false);
      fitScene(api, 40);
    });
  }, [diagramId, seriesId, effectiveLive, initialDocument, recordAckedBaseline, runRemote, setDirty]);

  useEffect(() => {
    refs.livePausedRef.current = false;
    refs.collabListRef.current.clear();
    if (!seriesId || !effectiveLive) {
      pushCollaborators();
      cbRef.current.onStatusChange?.("offline");
      return;
    }
    const canvas: LiveCanvas = { refs, readOnlyRef, cbRef, setDirty, runRemote, canvasSync, reconcileBase };
    const handle = liveDiagram(latestDiagramIdRef.current, (msg) => handleLiveMessage(canvas, msg));
    refs.liveRef.current = handle;
    return () => {
      stopRetrying(refs);
      sendLastChanges(canvas, handle);
      handle.close();
      refs.liveRef.current = null;
      refs.waitingRef.current = [];
    };
  }, [
    seriesId,
    effectiveLive,
    reconnectKey,
    pushCollaborators,
    pauseLive,
    recordAckedBaseline,
    reconcileBase,
    runRemote,
    whenLoaded,
    isKnownOrInFlight,
    transmitElements,
    setDirty,
  ]);
  return { flushPendingElements, prevRef, lastSelectionKeyRef };
}
