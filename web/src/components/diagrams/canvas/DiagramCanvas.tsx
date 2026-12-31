import "@excalidraw/excalidraw/index.css";

import { forwardRef, type RefObject, useCallback, useEffect, useRef } from "react";

import { type SelectedDiagramElement } from "@/lib/diagrams/selected-elements";
import { type DiagramCollaboratorWire } from "@/lib/diagrams/live-diagram";
import { useTheme } from "@/lib/interface/theme";
import "../diagrams.css";
import type {
  DiagramCanvasProps,
  DiagramConnectionStatus,
  RemoteVersionEvent,
  DiagramCanvasHandle,
} from "./diagram-canvas-types";
import { useCanvasChange } from "./useCanvasChange";
import { useExcalidrawApi } from "./useExcalidrawApi";
import { CanvasStage } from "./CanvasStage";
import { useCanvasConnection } from "./useCanvasConnection";

if (typeof window !== "undefined") {
  (window as unknown as { EXCALIDRAW_ASSET_PATH?: string }).EXCALIDRAW_ASSET_PATH = "/assets/excalidraw/";
}

type UseRemoteUpdatesOptions = {
  onDirtyChange: ((dirty: boolean) => void) | undefined;
  onSelectionChange: ((selected: SelectedDiagramElement[]) => void) | undefined;
  onCollaboratorsChange: ((collaborators: DiagramCollaboratorWire[]) => void) | undefined;
  onStatusChange: ((status: DiagramConnectionStatus) => void) | undefined;
  onRemoteVersion: ((ev: RemoteVersionEvent) => void) | undefined;
  dirtyRef: RefObject<boolean>;
  applyingRemoteRef: RefObject<boolean>;
};

function useRemoteUpdates({
  onDirtyChange,
  onSelectionChange,
  onCollaboratorsChange,
  onStatusChange,
  onRemoteVersion,
  dirtyRef,
  applyingRemoteRef,
}: UseRemoteUpdatesOptions) {
  const cbRef = useRef({
    onDirtyChange,
    onSelectionChange,
    onCollaboratorsChange,
    onStatusChange,
    onRemoteVersion,
  });
  cbRef.current = {
    onDirtyChange,
    onSelectionChange,
    onCollaboratorsChange,
    onStatusChange,
    onRemoteVersion,
  };

  useEffect(() => () => cbRef.current.onSelectionChange?.([]), []);

  const setDirty = useCallback((next: boolean) => {
    if (dirtyRef.current !== next) {
      dirtyRef.current = next;
      cbRef.current.onDirtyChange?.(next);
    }
  }, []);

  const runRemote = useCallback(<T,>(fn: () => T): T => {
    applyingRemoteRef.current = true;
    try {
      return fn();
    } finally {
      applyingRemoteRef.current = false;
    }
  }, []);
  return { cbRef, setDirty, runRemote };
}

export const DiagramCanvas = forwardRef<DiagramCanvasHandle, DiagramCanvasProps>(function DiagramCanvas(
  {
    diagramId,
    seriesId,
    initialDocument,
    readOnly = false,
    liveEnabled,
    reconnectKey = 0,
    compact = false,
    onDirtyChange,
    onSelectionChange,
    onCollaboratorsChange,
    onStatusChange,
    onRemoteVersion,
  },
  ref,
) {
  const effectiveLive = liveEnabled ?? !readOnly;
  const { isDark } = useTheme();
  const latestDiagramIdRef = useRef(diagramId);
  latestDiagramIdRef.current = diagramId;
  const readOnlyRef = useRef(readOnly);
  readOnlyRef.current = readOnly;
  const dirtyRef = useRef(false);
  const applyingRemoteRef = useRef(false);
  const { cbRef, setDirty, runRemote } = useRemoteUpdates({
    onDirtyChange,
    onSelectionChange,
    onCollaboratorsChange,
    onStatusChange,
    onRemoteVersion,
    dirtyRef,
    applyingRemoteRef,
  });
  const canvasConnection = useCanvasConnection({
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
  });
  const { apiRef, liveRef, livePausedRef, ready } = canvasConnection;
  const handleChange = useCanvasChange({
    readOnly,
    effectiveLive,
    canvasConnection,
    applyingRemoteRef,
    cbRef,
  });
  const lastCursorSentRef = useRef(0);
  const handlePointerUpdate = useCallback(
    (payload: { pointer: { x: number; y: number; tool: "pointer" | "laser" }; button: "up" | "down" }) => {
      if (!liveRef.current || !effectiveLive || livePausedRef.current) return;
      const now = performance.now();
      if (now - lastCursorSentRef.current < 100 && payload.button !== "down") return;
      lastCursorSentRef.current = now;
      liveRef.current.sendCursor({
        pointer: payload.pointer,
        button: payload.button,
        selectedElementIds:
          (apiRef.current?.getAppState().selectedElementIds as Record<string, boolean>) ?? {},
      });
    },
    [effectiveLive],
  );
  const handleExcalidrawApi = useExcalidrawApi({
    initialDocument,
    ref,
    isDark,
    canvasConnection,
    dirtyRef,
    latestDiagramIdRef,
    setDirty,
  });
  return (
    <CanvasStage
      initialDocument={initialDocument}
      readOnly={readOnly}
      compact={compact}
      effectiveLive={effectiveLive}
      isDark={isDark}
      ready={ready}
      handleChange={handleChange}
      handlePointerUpdate={handlePointerUpdate}
      handleExcalidrawApi={handleExcalidrawApi}
    />
  );
});
