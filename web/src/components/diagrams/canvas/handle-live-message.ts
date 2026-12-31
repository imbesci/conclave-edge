import type {
  DiagramCollaboratorWire,
  DiagramElementsMessage,
  DiagramLiveMessage,
  DiagramSnapshotMessage,
} from "@/lib/diagrams/live-diagram";
import { CaptureUpdateAction, reconcileElements } from "@excalidraw/excalidraw";
import type { RefObject } from "react";
import { toast } from "sonner";
import {
  applyAcknowledgedBatch,
  applyResyncedElements,
  elementSig,
  readAllElements,
} from "./diagram-canvas-helpers";
import type { CanvasCallbacks } from "./diagram-canvas-types";
import type { CanvasRefs } from "./useCanvasRefs";
import type { useCanvasSync } from "./useCanvasSync";
import type { usePendingElements } from "./usePendingElements";

const RETRY_REFUSED_BATCH_MS = 1500;

export type LiveCanvas = {
  refs: CanvasRefs;
  readOnlyRef: RefObject<boolean>;
  cbRef: RefObject<CanvasCallbacks>;
  setDirty: (next: boolean) => void;
  runRemote: <T>(fn: () => T) => T;
  canvasSync: ReturnType<typeof useCanvasSync>;
  reconcileBase: ReturnType<typeof usePendingElements>["reconcileBase"];
};

export function handleLiveMessage(canvas: LiveCanvas, msg: DiagramLiveMessage) {
  const { refs, cbRef, runRemote, canvasSync } = canvas;
  switch (msg.type) {
    case "status":
      if (msg.state === "paused") canvasSync.pauseLive();
      else cbRef.current.onStatusChange?.(msg.state);
      return;
    case "hello":
      refs.selfClientIdRef.current = msg.client_id;
      canvasSync.pushCollaborators();
      return;
    case "live_paused":
      canvasSync.pauseLive();
      return;
    case "error":
      toast.error(msg.detail || "Live diagram update rejected");
      return;
    case "diagram_collaborators":
      showCollaborators(canvas, msg.collaborators);
      return;
    case "diagram_cursor":
      refs.collabListRef.current.set(msg.collaborator.client_id, msg.collaborator);
      canvasSync.pushCollaborators();
      return;
    case "ack":
      applyAcknowledgedBatch({ ...refs, runRemote, msg });
      return;
    case "nack":
      handleRefusedBatch(canvas, msg);
      return;
    case "diagram_snapshot":
      applySnapshot(canvas, msg);
      return;
    case "diagram_elements":
      applyRemoteElements(canvas, msg);
      return;
    case "diagram_version":
      applySavedVersion(canvas, msg);
  }
}

function showCollaborators({ refs, canvasSync }: LiveCanvas, collaborators: DiagramCollaboratorWire[]) {
  refs.collabListRef.current.clear();
  for (const c of collaborators) refs.collabListRef.current.set(c.client_id, c);
  canvasSync.pushCollaborators();
}

function handleRefusedBatch(canvas: LiveCanvas, msg: Extract<DiagramLiveMessage, { type: "nack" }>) {
  const { inFlightRef, rejectedSigRef } = canvas.refs;
  const refused = inFlightRef.current.get(msg.batch_id);
  inFlightRef.current.delete(msg.batch_id);
  if (msg.retryable) {
    retryLater(canvas);
    return;
  }
  for (const [id, sig] of refused ?? []) rejectedSigRef.current.set(id, sig);
  toast.error(msg.detail || "Live diagram update rejected");
}

function retryLater({ refs, readOnlyRef, canvasSync }: LiveCanvas) {
  const { retryTimerRef, apiRef, livePausedRef } = refs;
  if (retryTimerRef.current !== undefined) return;
  retryTimerRef.current = window.setTimeout(() => {
    retryTimerRef.current = undefined;
    if (!apiRef.current || readOnlyRef.current || livePausedRef.current) return;
    canvasSync.transmitElements(readAllElements(apiRef.current), true);
  }, RETRY_REFUSED_BATCH_MS);
}

function applySnapshot(canvas: LiveCanvas, msg: DiagramSnapshotMessage) {
  const { refs, canvasSync, reconcileBase } = canvas;
  refs.inFlightRef.current.clear();
  if (msg.live === false) {
    canvasSync.pauseLive();
    if (Array.isArray(msg.elements)) showPausedSnapshot(canvas, msg);
    return;
  }
  showCollaborators(canvas, msg.collaborators);
  applyResyncedElements(canvasSync.whenLoaded, reconcileBase, msg);
}

function showPausedSnapshot(
  { refs, runRemote, setDirty, canvasSync }: LiveCanvas,
  msg: DiagramSnapshotMessage,
) {
  canvasSync.whenLoaded(() =>
    runRemote(() => {
      const api = refs.apiRef.current!;
      api.updateScene({ elements: msg.elements as never, captureUpdate: CaptureUpdateAction.NEVER });
      canvasSync.recordAckedBaseline(readAllElements(api));
      setDirty(false);
    }),
  );
}

function applyRemoteElements(
  { refs, runRemote, setDirty, canvasSync }: LiveCanvas,
  msg: DiagramElementsMessage,
) {
  if (!Array.isArray(msg.elements)) return;
  canvasSync.whenLoaded(() =>
    runRemote(() => {
      const api = refs.apiRef.current!;
      const merged = reconcileElements(
        api.getSceneElementsIncludingDeleted() as never,
        msg.elements as never,
        api.getAppState(),
      );
      api.updateScene({ elements: merged, captureUpdate: CaptureUpdateAction.NEVER });
      recordAcceptedElements(refs, msg);
      setDirty(true);
    }),
  );
}

function recordAcceptedElements(
  { apiRef, ackedSigRef, ackedSeqRef }: CanvasRefs,
  msg: DiagramElementsMessage,
) {
  const mergedById = new Map(readAllElements(apiRef.current).map((el) => [el.id, el]));
  const seq = typeof msg.seq === "number" ? msg.seq : 0;
  for (const incoming of msg.elements) {
    const current = mergedById.get(incoming.id);
    if (!current || elementSig(current) !== elementSig(incoming)) continue;
    if (current.isDeleted) ackedSigRef.current.delete(current.id);
    else ackedSigRef.current.set(current.id, elementSig(current));
    if (seq > 0) ackedSeqRef.current.set(current.id, seq);
  }
}

function applySavedVersion(
  { refs, cbRef, canvasSync, reconcileBase }: LiveCanvas,
  msg: Extract<DiagramLiveMessage, { type: "diagram_version" }>,
) {
  const isSelf = Boolean(msg.sender_client_id && msg.sender_client_id === refs.selfClientIdRef.current);
  if (Array.isArray(msg.elements)) {
    canvasSync.whenLoaded(() =>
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
