import { summarizeSelectedElements } from "@/lib/diagrams/selected-elements";
import { type DiagramDocument, type ExcalidrawElementLike } from "@/lib/diagrams/diagram-types";
import { exportToBlob, exportToSvg } from "@excalidraw/excalidraw";
import type { AppState, BinaryFiles, ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import { type ForwardedRef, type RefObject, useCallback, useImperativeHandle } from "react";
import { useCanvasConnection } from "./useCanvasConnection";
import { readAllElements, fitScene } from "./diagram-canvas-helpers";
import type { DiagramCanvasHandle } from "./diagram-canvas-types";
import type { DiagramLiveHandle } from "@/lib/diagrams/live-diagram";
import type { NonDeletedExcalidrawElement, Ordered } from "@excalidraw/excalidraw/element/types";

type UseExcalidrawApiOptions = {
  initialDocument: DiagramDocument;
  ref: ForwardedRef<DiagramCanvasHandle>;
  isDark: boolean;
  canvasConnection: ReturnType<typeof useCanvasConnection>;
  dirtyRef: RefObject<boolean>;
  latestDiagramIdRef: RefObject<string>;
  setDirty: (next: boolean) => void;
};
type UseExcalidrawBridgeOptions = {
  initialDocument: DiagramDocument;
  ref: ForwardedRef<DiagramCanvasHandle>;
  dirtyRef: RefObject<boolean>;
  latestDiagramIdRef: RefObject<string>;
  setDirty: (next: boolean) => void;
  apiRef: RefObject<ExcalidrawImperativeAPI | null>;
  loadingApiRef: RefObject<ExcalidrawImperativeAPI | null>;
  liveRef: RefObject<DiagramLiveHandle | null>;
  selfClientIdRef: RefObject<string | null>;
  prevRef: RefObject<{ seriesId: string; diagramId: string; effectiveLive: boolean }>;
  recordAckedBaseline: (els: readonly ExcalidrawElementLike[]) => void;
  openCanvas: (api: ExcalidrawImperativeAPI) => void;
  exportPayload: (opaqueBg?: boolean) => {
    elements: readonly Ordered<NonDeletedExcalidrawElement>[];
    appState: Partial<AppState>;
    files: BinaryFiles | null;
  };
};

function useExcalidrawBridge({
  initialDocument,
  ref,
  dirtyRef,
  latestDiagramIdRef,
  setDirty,
  apiRef,
  loadingApiRef,
  liveRef,
  selfClientIdRef,
  prevRef,
  recordAckedBaseline,
  openCanvas,
  exportPayload,
}: UseExcalidrawBridgeOptions) {
  useImperativeHandle(
    ref,
    () => ({
      getElements: () =>
        apiRef.current ? readAllElements(apiRef.current) : (initialDocument.elements ?? []),
      getAppState: () => {
        const st = apiRef.current?.getAppState();
        return { viewBackgroundColor: st?.viewBackgroundColor ?? "#ffffff", gridSize: st?.gridSize ?? null };
      },
      getSelectedElements: () => {
        const api = apiRef.current;
        if (!api) return [];
        return summarizeSelectedElements(
          api.getSceneElements() as unknown as ExcalidrawElementLike[],
          api.getAppState().selectedElementIds as Record<string, boolean> | undefined,
        );
      },
      isDirty: () => dirtyRef.current,
      getClientId: () => selfClientIdRef.current,
      markClean(els) {
        recordAckedBaseline(els ?? readAllElements(apiRef.current));
        setDirty(false);
      },
      notifySavedVersion(nextDiagramId, savedElements) {
        latestDiagramIdRef.current = nextDiagramId;
        prevRef.current.diagramId = nextDiagramId;
        liveRef.current?.syncVersion(nextDiagramId);
        recordAckedBaseline(savedElements ?? readAllElements(apiRef.current));
        setDirty(false);
      },
      zoomToFit: () => fitScene(apiRef.current),
      exportSvgString: async () => new XMLSerializer().serializeToString(await exportToSvg(exportPayload())),
      exportPngBlob: async () => exportToBlob({ ...exportPayload(), mimeType: "image/png" }),
      exportJpegBlob: async () =>
        exportToBlob({ ...exportPayload(true), mimeType: "image/jpeg", quality: 0.92 }),
      exportJsonString(title: string, description = "") {
        const api = apiRef.current;
        const st = api?.getAppState();
        return JSON.stringify(
          {
            type: "excalidraw",
            version: 2,
            source: "conclave",
            title,
            description,
            elements: api ? api.getSceneElements() : (initialDocument.elements ?? []),
            appState: {
              viewBackgroundColor: st?.viewBackgroundColor ?? "#ffffff",
              gridSize: st?.gridSize ?? null,
            },
          },
          null,
          2,
        );
      },
    }),
    [exportPayload, initialDocument, recordAckedBaseline, setDirty],
  );

  const handleExcalidrawApi = useCallback(
    (api: ExcalidrawImperativeAPI) => {
      if (api.getAppState().isLoading) loadingApiRef.current = api;
      else openCanvas(api);
    },
    [openCanvas],
  );
  return handleExcalidrawApi;
}

export function useExcalidrawApi({
  initialDocument,
  ref,
  isDark,
  canvasConnection,
  dirtyRef,
  latestDiagramIdRef,
  setDirty,
}: UseExcalidrawApiOptions) {
  const { apiRef, loadingApiRef, liveRef, selfClientIdRef, prevRef, recordAckedBaseline, openCanvas } =
    canvasConnection;

  const exportPayload = useCallback(
    (opaqueBg = false) => {
      const api = apiRef.current;
      const elements = api ? api.getSceneElements() : (initialDocument.elements as never);
      const st = api?.getAppState();
      const safeBg =
        opaqueBg && (!st?.viewBackgroundColor || st.viewBackgroundColor === "transparent")
          ? "#ffffff"
          : st?.viewBackgroundColor;
      const appState: Partial<AppState> = st
        ? {
            ...st,
            ...(opaqueBg ? { viewBackgroundColor: safeBg } : {}),
            exportWithDarkMode: isDark,
            exportBackground: true,
          }
        : { viewBackgroundColor: "#ffffff", exportBackground: true };
      return { elements, appState, files: api?.getFiles() ?? null };
    },
    [initialDocument, isDark],
  );

  const handleExcalidrawApi = useExcalidrawBridge({
    initialDocument,
    ref,
    dirtyRef,
    latestDiagramIdRef,
    setDirty,
    apiRef,
    loadingApiRef,
    liveRef,
    selfClientIdRef,
    prevRef,
    recordAckedBaseline,
    openCanvas,
    exportPayload,
  });
  return handleExcalidrawApi;
}
