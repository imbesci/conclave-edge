import { type CanvasConnectionOptions, useCanvasSending } from "./useCanvasSending";
import { useCanvasRefs } from "./useCanvasRefs";
import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import { useRef, useState, useCallback } from "react";
import { readAllElements, fitScene } from "./diagram-canvas-helpers";
import { useCanvasSync } from "./useCanvasSync";

export function useCanvasConnection(options: CanvasConnectionOptions) {
  const { readOnlyRef, cbRef, setDirty } = options;
  const refs = useCanvasRefs();
  const canvasSync = useCanvasSync({ refs, readOnlyRef, cbRef, setDirty });
  const { recordAckedBaseline, isKnownOrInFlight, pushCollaborators } = canvasSync;
  const sending = useCanvasSending({ ...options, refs, canvasSync });
  const { apiRef, waitingRef } = refs;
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
    ...refs,
    ...sending,
    recordAckedBaseline,
    isKnownOrInFlight,
    loadingApiRef,
    ready,
    openCanvas,
  };
}
