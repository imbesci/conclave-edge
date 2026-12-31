import type { CanvasRefs } from "./useCanvasRefs";
import type { DiagramCollaboratorWire } from "@/lib/diagrams/live-diagram";
import type { ExcalidrawElementLike } from "@/lib/diagrams/diagram-types";
import type { SocketId, Collaborator } from "@excalidraw/excalidraw/types";
import { type RefObject, useCallback } from "react";
import { elementSig } from "./diagram-canvas-helpers";
import type { CanvasCallbacks } from "./diagram-canvas-types";

export function toCollaboratorMap(
  list: DiagramCollaboratorWire[],
  selfClientId: string | null,
): Map<SocketId, Collaborator> {
  const map = new Map<SocketId, Collaborator>();
  for (const c of list) {
    if (selfClientId && c.client_id === selfClientId) continue;
    map.set(c.client_id as SocketId, {
      id: c.principal_id,
      username: c.display_name,
      color: c.color,
      pointer: c.pointer
        ? { x: c.pointer.x, y: c.pointer.y, tool: c.pointer.tool === "laser" ? "laser" : "pointer" }
        : undefined,
      button: c.button ?? "up",
      selectedElementIds: Object.fromEntries(
        Object.entries(c.selectedElementIds ?? {})
          .filter(([, v]) => Boolean(v))
          .map(([k]) => [k, true as const]),
      ),
    });
  }
  return map;
}
type UseCanvasSyncOptions = {
  refs: CanvasRefs;
  readOnlyRef: RefObject<boolean>;
  cbRef: RefObject<CanvasCallbacks>;
  setDirty: (next: boolean) => void;
};

export function useCanvasSync({ refs, readOnlyRef, cbRef, setDirty }: UseCanvasSyncOptions) {
  const { apiRef, waitingRef, liveRef, selfClientIdRef, collabListRef, livePausedRef } = refs;
  const { ackedSigRef, ackedSeqRef, inFlightRef, rejectedSigRef, batchSeqRef } = refs;

  const whenLoaded = useCallback((apply: () => void) => {
    if (apiRef.current) apply();
    else waitingRef.current.push(apply);
  }, []);

  const recordAckedBaseline = useCallback((els: readonly ExcalidrawElementLike[]) => {
    const m = new Map<string, string>();
    for (const e of els) if (!e.isDeleted) m.set(e.id, elementSig(e));
    ackedSigRef.current = m;
    ackedSeqRef.current.clear();
    inFlightRef.current.clear();
    rejectedSigRef.current.clear();
  }, []);

  const isKnownOrInFlight = useCallback((el: ExcalidrawElementLike, sig: string): boolean => {
    if (el.isDeleted && !ackedSigRef.current.has(el.id)) return true;
    if (ackedSigRef.current.get(el.id) === sig || rejectedSigRef.current.get(el.id) === sig) return true;
    for (const batch of inFlightRef.current.values()) {
      if (batch.get(el.id) === sig) return true;
    }
    return false;
  }, []);

  const pushCollaborators = useCallback(() => {
    const list = [...collabListRef.current.values()];
    cbRef.current.onCollaboratorsChange?.(list);
    apiRef.current?.updateScene({ collaborators: toCollaboratorMap(list, selfClientIdRef.current) });
  }, []);

  const pauseLive = useCallback(() => {
    livePausedRef.current = true;
    collabListRef.current.clear();
    pushCollaborators();
    cbRef.current.onStatusChange?.("paused");
  }, [pushCollaborators]);

  const transmitElements = useCallback(
    (els: readonly ExcalidrawElementLike[], resendUnacked = false) => {
      if (readOnlyRef.current || livePausedRef.current || !liveRef.current) return;
      const changed: ExcalidrawElementLike[] = [];
      const batchMap = new Map<string, string>();
      for (const el of els) {
        const sig = elementSig(el);
        if (el.isDeleted && !ackedSigRef.current.has(el.id)) continue;
        if (rejectedSigRef.current.get(el.id) === sig) continue;
        const known = resendUnacked ? ackedSigRef.current.get(el.id) === sig : isKnownOrInFlight(el, sig);
        if (!known) {
          changed.push(el);
          batchMap.set(el.id, sig);
        }
      }
      if (changed.length === 0) return;
      const batchId = `b_${++batchSeqRef.current}`;
      if (liveRef.current.sendElements(changed, batchId)) inFlightRef.current.set(batchId, batchMap);
      setDirty(true);
    },
    [isKnownOrInFlight, setDirty],
  );
  return {
    whenLoaded,
    recordAckedBaseline,
    isKnownOrInFlight,
    pushCollaborators,
    pauseLive,
    transmitElements,
  };
}
