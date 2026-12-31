import {
  liveDiagram,
  type DiagramCollaboratorWire,
  type DiagramLiveHandle,
} from "@/lib/diagrams/live-diagram";
import { type DiagramDocument, type ExcalidrawElementLike } from "@/lib/diagrams/diagram-types";
import { reconcileElements, CaptureUpdateAction } from "@excalidraw/excalidraw";
import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import { useEffect, useRef, type RefObject } from "react";
import {
  readAllElements,
  elementSig,
  applyAcknowledgedBatch,
  applyResyncedElements,
  fitScene,
} from "./diagram-canvas-helpers";
import { toast } from "sonner";
import type { CanvasCallbacks } from "./diagram-canvas-types";
import { useCanvasSync } from "./useCanvasSync";
import { usePendingElements } from "./usePendingElements";

type ApplyRemoteElementsOptions = {
  apiRef: RefObject<ExcalidrawImperativeAPI | null>;
  ackedSigRef: RefObject<Map<string, string>>;
  ackedSeqRef: RefObject<Map<string, number>>;
  setDirty: (next: boolean) => void;
  runRemote: <T>(fn: () => T) => T;
  whenLoaded: (apply: () => void) => void;
  msg: {
    type: "diagram_elements";
    series_id: string;
    seq?: number;
    sender_client_id?: string;
    actor?: string;
    actor_name?: string;
    elements: ExcalidrawElementLike[];
    dirty?: boolean;
  };
};
export function applyRemoteElements({
  apiRef,
  ackedSigRef,
  ackedSeqRef,
  setDirty,
  runRemote,
  whenLoaded,
  msg,
}: ApplyRemoteElementsOptions) {
  {
    if (!Array.isArray(msg.elements)) return;
    whenLoaded(() =>
      runRemote(() => {
        const api = apiRef.current!;
        const merged = reconcileElements(
          api.getSceneElementsIncludingDeleted() as never,
          msg.elements as never,
          api.getAppState(),
        );
        api.updateScene({ elements: merged, captureUpdate: CaptureUpdateAction.NEVER });
        const mergedById = new Map(readAllElements(api).map((el) => [el.id, el]));
        const elSeq = typeof msg.seq === "number" ? msg.seq : 0;
        for (const inc of msg.elements) {
          const cur = mergedById.get(inc.id);
          if (cur && elementSig(cur) === elementSig(inc)) {
            if (cur.isDeleted) ackedSigRef.current.delete(cur.id);
            else ackedSigRef.current.set(cur.id, elementSig(cur));
            if (elSeq > 0) ackedSeqRef.current.set(cur.id, elSeq);
          }
        }
        setDirty(true);
      }),
    );
    return;
  }
}
type UseCanvasSendingOptions = {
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
  apiRef: RefObject<ExcalidrawImperativeAPI | null>;
  waitingRef: RefObject<(() => void)[]>;
  liveRef: RefObject<DiagramLiveHandle | null>;
  selfClientIdRef: RefObject<string | null>;
  collabListRef: RefObject<Map<string, DiagramCollaboratorWire>>;
  ackedSigRef: RefObject<Map<string, string>>;
  ackedSeqRef: RefObject<Map<string, number>>;
  inFlightRef: RefObject<Map<string, Map<string, string>>>;
  rejectedSigRef: RefObject<Map<string, string>>;
  batchSeqRef: RefObject<number>;
  livePausedRef: RefObject<boolean>;
  canvasSync: ReturnType<typeof useCanvasSync>;
  transmitElements: (els: readonly ExcalidrawElementLike[], resendUnacked?: boolean) => void;
  pendingSendRef: RefObject<ExcalidrawElementLike[] | null>;
  sendTimerRef: RefObject<number | undefined>;
};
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
}: UseCanvasSendingOptions) {
  const { whenLoaded, recordAckedBaseline, isKnownOrInFlight, pushCollaborators, pauseLive } = canvasSync;

  const { flushPendingElements, reconcileBase } = usePendingElements({
    apiRef,
    ackedSigRef,
    ackedSeqRef,
    inFlightRef,
    rejectedSigRef,
    pendingSendRef,
    sendTimerRef,
    readOnlyRef,
    setDirty,
    runRemote,
    transmitElements,
  });
  const prevRef = useRef({ seriesId, diagramId, effectiveLive });
  const lastSelectionKeyRef = useRef("");
  useEffect(() => {
    const api = apiRef.current;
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
  const retryTimerRef = useRef<number | undefined>(undefined);
  useEffect(() => {
    livePausedRef.current = false;
    if (!seriesId || !effectiveLive) {
      collabListRef.current.clear();
      pushCollaborators();
      cbRef.current.onStatusChange?.("offline");
      return;
    }
    collabListRef.current.clear();
    const handle = liveDiagram(latestDiagramIdRef.current, (msg) => {
      switch (msg.type) {
        case "status":
          if (msg.state === "paused") pauseLive();
          else cbRef.current.onStatusChange?.(msg.state);
          return;
        case "hello":
          selfClientIdRef.current = msg.client_id;
          pushCollaborators();
          return;
        case "live_paused":
          pauseLive();
          return;
        case "error":
          toast.error(msg.detail || "Live diagram update rejected");
          return;
        case "diagram_collaborators":
          collabListRef.current.clear();
          for (const c of msg.collaborators) collabListRef.current.set(c.client_id, c);
          pushCollaborators();
          return;
        case "diagram_cursor":
          collabListRef.current.set(msg.collaborator.client_id, msg.collaborator);
          pushCollaborators();
          return;
        case "ack":
          applyAcknowledgedBatch({ apiRef, ackedSigRef, ackedSeqRef, inFlightRef, runRemote, msg });
          return;
        case "nack": {
          const failedBatch = inFlightRef.current.get(msg.batch_id);
          inFlightRef.current.delete(msg.batch_id);
          if (msg.retryable) {
            if (retryTimerRef.current === undefined) {
              retryTimerRef.current = window.setTimeout(() => {
                retryTimerRef.current = undefined;
                if (!apiRef.current || readOnlyRef.current || livePausedRef.current) return;
                transmitElements(readAllElements(apiRef.current), true);
              }, 1500);
            }
          } else {
            if (failedBatch) {
              for (const [elId, sig] of failedBatch.entries()) rejectedSigRef.current.set(elId, sig);
            }
            toast.error(msg.detail || "Live diagram update rejected");
          }
          return;
        }
        case "diagram_snapshot": {
          inFlightRef.current.clear();
          if (msg.live === false) {
            pauseLive();
            if (Array.isArray(msg.elements)) {
              whenLoaded(() =>
                runRemote(() => {
                  const api = apiRef.current!;
                  api.updateScene({
                    elements: msg.elements as never,
                    captureUpdate: CaptureUpdateAction.NEVER,
                  });
                  recordAckedBaseline(readAllElements(api));
                  setDirty(false);
                }),
              );
            }
            return;
          }
          collabListRef.current.clear();
          for (const c of msg.collaborators) collabListRef.current.set(c.client_id, c);
          pushCollaborators();
          applyResyncedElements(whenLoaded, reconcileBase, msg);
          return;
        }
        case "diagram_elements":
          applyRemoteElements({ apiRef, ackedSigRef, ackedSeqRef, setDirty, runRemote, whenLoaded, msg });
          return;
        case "diagram_version": {
          const isSelf = Boolean(msg.sender_client_id && msg.sender_client_id === selfClientIdRef.current);
          if (Array.isArray(msg.elements)) {
            whenLoaded(() =>
              reconcileBase(msg.elements, {
                seq: typeof msg.seq === "number" ? msg.seq : 0,
                replace: Boolean(msg.replace),
                isSelf,
                preserveHigherSeq: true,
                clearRejected: true,
              }),
            );
          }
          if (!isSelf) cbRef.current.onRemoteVersion?.(msg);
        }
      }
    });
    liveRef.current = handle;
    return () => {
      if (retryTimerRef.current !== undefined) {
        window.clearTimeout(retryTimerRef.current);
        retryTimerRef.current = undefined;
      }
      if (sendTimerRef.current !== undefined) {
        window.clearTimeout(sendTimerRef.current);
        sendTimerRef.current = undefined;
        const pending = pendingSendRef.current;
        pendingSendRef.current = null;
        if (pending && !readOnlyRef.current && !livePausedRef.current) {
          const changed = pending.filter((el) => !isKnownOrInFlight(el, elementSig(el)));
          if (changed.length > 0) handle.sendElements(changed, `b_${++batchSeqRef.current}`);
        }
      }
      handle.close();
      liveRef.current = null;
      waitingRef.current = [];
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
