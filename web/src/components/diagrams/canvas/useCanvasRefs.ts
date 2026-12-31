import type { ExcalidrawElementLike } from "@/lib/diagrams/diagram-types";
import type { DiagramCollaboratorWire, DiagramLiveHandle } from "@/lib/diagrams/live-diagram";
import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import { useRef } from "react";

export function useCanvasRefs() {
  const apiRef = useRef<ExcalidrawImperativeAPI | null>(null);
  const waitingRef = useRef<(() => void)[]>([]);
  const liveRef = useRef<DiagramLiveHandle | null>(null);
  const selfClientIdRef = useRef<string | null>(null);
  const collabListRef = useRef<Map<string, DiagramCollaboratorWire>>(new Map());
  const ackedSigRef = useRef<Map<string, string>>(new Map());
  const ackedSeqRef = useRef<Map<string, number>>(new Map());
  const inFlightRef = useRef<Map<string, Map<string, string>>>(new Map());
  const rejectedSigRef = useRef<Map<string, string>>(new Map());
  const batchSeqRef = useRef(0);
  const livePausedRef = useRef(false);
  const pendingSendRef = useRef<ExcalidrawElementLike[] | null>(null);
  const sendTimerRef = useRef<number | undefined>(undefined);
  const retryTimerRef = useRef<number | undefined>(undefined);
  return {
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
    pendingSendRef,
    sendTimerRef,
    retryTimerRef,
  };
}
export type CanvasRefs = ReturnType<typeof useCanvasRefs>;
