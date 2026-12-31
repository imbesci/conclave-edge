import type { DiagramCollaboratorWire } from "@/lib/diagrams/live-diagram";
import type { ExcalidrawElementLike } from "@/lib/diagrams/diagram-types";
import { CaptureUpdateAction } from "@excalidraw/excalidraw";
import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import type { ApplyAcknowledgedBatchOptions } from "./diagram-canvas-types";

export const elementSig = (el: ExcalidrawElementLike) =>
  `${el.version ?? 1}:${el.versionNonce ?? 0}:${el.isDeleted ? 1 : 0}`;
export const readAllElements = (api: ExcalidrawImperativeAPI | null) =>
  (api?.getSceneElementsIncludingDeleted() as unknown as ExcalidrawElementLike[]) ?? [];
export const fitScene = (api: ExcalidrawImperativeAPI | null, delayMs = 0) => {
  const run = () => {
    try {
      api?.scrollToContent(undefined, { fitToContent: true });
    } catch {}
  };
  if (delayMs > 0) window.setTimeout(run, delayMs);
  else run();
};
export function applyAcknowledgedBatch({
  apiRef,
  ackedSigRef,
  ackedSeqRef,
  inFlightRef,
  runRemote,
  msg,
}: ApplyAcknowledgedBatchOptions) {
  {
    const batch = inFlightRef.current.get(msg.batch_id);
    const ackSeq = typeof msg.seq === "number" ? msg.seq : 0;
    if (batch) {
      for (const [elId, sig] of batch.entries()) {
        if (sig.endsWith(":1")) ackedSigRef.current.delete(elId);
        else ackedSigRef.current.set(elId, sig);
        if (ackSeq > 0) ackedSeqRef.current.set(elId, ackSeq);
      }
      inFlightRef.current.delete(msg.batch_id);
    }
    if (Array.isArray(msg.sync_elements) && msg.sync_elements.length > 0 && apiRef.current) {
      const api = apiRef.current;
      const syncById = new Map(msg.sync_elements.map((se) => [se.id, se]));
      runRemote(() => {
        const cur = readAllElements(api);
        const replaced = cur.map((el) => syncById.get(el.id) ?? el);
        for (const [sid, se] of syncById.entries()) {
          if (!cur.some((el) => el.id === sid)) replaced.push(se);
        }
        api.updateScene({ elements: replaced as never, captureUpdate: CaptureUpdateAction.NEVER });
        for (const el of readAllElements(api)) {
          if (!syncById.has(el.id)) continue;
          if (el.isDeleted) ackedSigRef.current.delete(el.id);
          else ackedSigRef.current.set(el.id, elementSig(el));
        }
      });
    }
    return;
  }
}
export function applyResyncedElements(
  whenLoaded: (apply: () => void) => void,
  reconcileBase: (
    serverElements: ExcalidrawElementLike[],
    opts: {
      seq: number;
      replace: boolean;
      isSelf: boolean;
      preserveHigherSeq: boolean;
      clearRejected: boolean;
      forceDirty?: boolean;
      keepDirtyIfClean?: boolean;
    },
  ) => void,
  msg: {
    type: "diagram_snapshot";
    series_id: string;
    artifact_id: string;
    version: number;
    seq?: number;
    live?: boolean;
    paused_reason?: string;
    elements: ExcalidrawElementLike[];
    dirty: boolean;
    dirty_by?: string;
    collaborators: DiagramCollaboratorWire[];
  },
) {
  if (Array.isArray(msg.elements)) {
    whenLoaded(() =>
      reconcileBase(msg.elements, {
        seq: typeof msg.seq === "number" ? msg.seq : 0,
        replace: false,
        isSelf: false,
        preserveHigherSeq: false,
        clearRejected: false,
        forceDirty: Boolean(msg.dirty),
        keepDirtyIfClean: true,
      }),
    );
  }
  return;
}
