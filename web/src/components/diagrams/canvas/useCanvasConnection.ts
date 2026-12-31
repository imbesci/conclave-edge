import type { DiagramLiveHandle, DiagramCollaboratorWire } from "@/lib/diagrams/live-diagram";
import type { DiagramDocument, ExcalidrawElementLike } from "@/lib/diagrams/diagram-types";
import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import { type RefObject, useRef, useState, useCallback } from "react";
import { readAllElements, fitScene } from "./diagram-canvas-helpers";
import type { CanvasCallbacks } from "./diagram-canvas-types";
import { useCanvasSending } from "./useCanvasSending";
import { useCanvasSync } from "./useCanvasSync";

type UseCanvasConnectionOptions = {
  diagramId: string;
  seriesId: string;
  initialDocument: DiagramDocument;
  reconnectKey: number;
  effectiveLive: boolean;
  latestDiagramIdRef: RefObject<string>;
  readOnlyRef: RefObject<boolean>;
  cbRef: RefObject<CanvasCallbacks>;
  setDirty: (next: boolean) => void;
  runRemote: <T>(fn: () => T) => T;
};

export function useCanvasConnection({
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
}: UseCanvasConnectionOptions) {
  const apiRef = useRef<ExcalidrawImperativeAPI | null>(null);
  const waitingRef = useRef<Array<() => void>>([]);
  const liveRef = useRef<DiagramLiveHandle | null>(null);
  const selfClientIdRef = useRef<string | null>(null);
  const collabListRef = useRef<Map<string, DiagramCollaboratorWire>>(new Map());
  const ackedSigRef = useRef<Map<string, string>>(new Map());
  const ackedSeqRef = useRef<Map<string, number>>(new Map());
  const inFlightRef = useRef<Map<string, Map<string, string>>>(new Map());
  const rejectedSigRef = useRef<Map<string, string>>(new Map());
  const batchSeqRef = useRef(0);
  const livePausedRef = useRef(false);
  const canvasSync = useCanvasSync({
    apiRef,
    waitingRef,
    liveRef,
    selfClientIdRef,
    collabListRef,
    ackedSigRef,
    ackedSeqRef,
    inFlightRef,
    rejectedSigRef,
    batchSeqRef,
    livePausedRef,
    readOnlyRef,
    cbRef,
    setDirty,
  });
  const { recordAckedBaseline, isKnownOrInFlight, pushCollaborators, transmitElements } = canvasSync;
  const pendingSendRef = useRef<ExcalidrawElementLike[] | null>(null);
  const sendTimerRef = useRef<number | undefined>(undefined);
  const { flushPendingElements, prevRef, lastSelectionKeyRef } = useCanvasSending({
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
    apiRef,
    waitingRef,
    liveRef,
    selfClientIdRef,
    collabListRef,
    ackedSigRef,
    ackedSeqRef,
    inFlightRef,
    rejectedSigRef,
    batchSeqRef,
    livePausedRef,
    canvasSync,
    transmitElements,
    pendingSendRef,
    sendTimerRef,
  });
  const loadingApiRef = useRef<ExcalidrawImperativeAPI | null>(null);
  const [ready, setReady] = useState(false);
  const openCanvas = useCallback(
    (api: ExcalidrawImperativeAPI) => {
      loadingApiRef.current = null;
      apiRef.current = api;
      const mounted = readAllElements(api);
      recordAckedBaseline(mounted);
      setDirty(false);
      setReady(true);
      pushCollaborators();
      for (const apply of waitingRef.current.splice(0)) apply();
      if (mounted.length > 0) fitScene(api, 50);
    },
    [pushCollaborators, recordAckedBaseline, setDirty],
  );
  return {
    apiRef,
    liveRef,
    selfClientIdRef,
    livePausedRef,
    recordAckedBaseline,
    isKnownOrInFlight,
    pendingSendRef,
    sendTimerRef,
    flushPendingElements,
    prevRef,
    lastSelectionKeyRef,
    loadingApiRef,
    ready,
    openCanvas,
  };
}
