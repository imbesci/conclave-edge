import { summarizeSelectedElements } from "@/lib/diagrams/selected-elements";
import { type ExcalidrawElementLike } from "@/lib/diagrams/diagram-types";
import type { AppState } from "@excalidraw/excalidraw/types";
import { type RefObject, useCallback } from "react";
import { useCanvasConnection } from "./useCanvasConnection";
import { elementSig } from "./diagram-canvas-helpers";
import type { CanvasCallbacks } from "./diagram-canvas-types";

type UseCanvasChangeOptions = {
  readOnly: boolean;
  effectiveLive: boolean;
  canvasConnection: ReturnType<typeof useCanvasConnection>;
  applyingRemoteRef: RefObject<boolean>;
  cbRef: RefObject<CanvasCallbacks>;
};
export function useCanvasChange({
  readOnly,
  effectiveLive,
  canvasConnection,
  applyingRemoteRef,
  cbRef,
}: UseCanvasChangeOptions) {
  const {
    loadingApiRef,
    livePausedRef,
    pendingSendRef,
    sendTimerRef,
    lastSelectionKeyRef,
    isKnownOrInFlight,
    flushPendingElements,
    openCanvas,
  } = canvasConnection;

  const handleChange = useCallback(
    (elements: readonly unknown[], appState?: AppState) => {
      if (loadingApiRef.current) {
        openCanvas(loadingApiRef.current);
        return;
      }
      const list = elements as ExcalidrawElementLike[];
      if (!applyingRemoteRef.current && appState) {
        const selMap = appState.selectedElementIds as Record<string, boolean> | undefined;
        const selKey = selMap
          ? Object.entries(selMap)
              .filter(([, on]) => Boolean(on))
              .map(([id]) => id)
              .sort()
              .join(",")
          : "";
        if (selKey !== lastSelectionKeyRef.current) {
          lastSelectionKeyRef.current = selKey;
          cbRef.current.onSelectionChange?.(summarizeSelectedElements(list, selMap));
        }
      }
      if (readOnly || !effectiveLive || livePausedRef.current || applyingRemoteRef.current) return;
      if (!list.some((el) => !isKnownOrInFlight(el, elementSig(el)))) return;
      pendingSendRef.current = list;
      if (sendTimerRef.current === undefined) {
        sendTimerRef.current = window.setTimeout(flushPendingElements, 120);
      }
    },
    [readOnly, effectiveLive, isKnownOrInFlight, flushPendingElements, openCanvas],
  );
  return handleChange;
}
