import "@excalidraw/excalidraw/index.css";

import {
  CaptureUpdateAction,
  Excalidraw,
  exportToBlob,
  exportToSvg,
  MainMenu,
  reconcileElements,
  WelcomeScreen,
} from "@excalidraw/excalidraw";
import type { AppState, Collaborator, ExcalidrawImperativeAPI, SocketId } from "@excalidraw/excalidraw/types";
import {
  type ForwardedRef,
  forwardRef,
  type RefObject,
  useCallback,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
} from "react";
import { toast } from "sonner";

import {
  liveDiagram,
  summarizeSelectedElements,
  type DiagramCollaboratorWire,
  type DiagramDocument,
  type DiagramLiveHandle,
  type DiagramLiveStatus,
  type ExcalidrawElementLike,
  type SelectedDiagramElement,
} from "@/lib/diagrams";
import { useTheme } from "@/lib/theme";
import "./diagrams.css";

if (typeof window !== "undefined") {
  (window as unknown as { EXCALIDRAW_ASSET_PATH?: string }).EXCALIDRAW_ASSET_PATH = "/assets/excalidraw/";
}

export type DiagramConnectionStatus = DiagramLiveStatus;

export type RemoteVersionEvent = {
  artifact_id: string;
  version: number;
  title?: string;
  saved_by?: string;
  saved_by_name?: string;
  author_role?: string | null;
  save_note?: string;
  sender_client_id?: string;
  replace?: boolean;
  elements: ExcalidrawElementLike[];
};

export type DiagramCanvasHandle = {
  getElements: () => ExcalidrawElementLike[];
  getAppState: () => Record<string, unknown>;
  getSelectedElements: () => SelectedDiagramElement[];
  isDirty: () => boolean;
  getClientId: () => string | null;
  markClean: (elements?: ExcalidrawElementLike[]) => void;
  notifySavedVersion: (nextDiagramId: string, savedElements?: ExcalidrawElementLike[]) => void;
  zoomToFit: () => void;
  exportSvgString: () => Promise<string>;
  exportPngBlob: () => Promise<Blob>;
  exportJpegBlob: () => Promise<Blob>;
  exportJsonString: (title: string, description?: string) => string;
};

type DiagramCanvasProps = {
  diagramId: string;
  seriesId: string;
  initialDocument: DiagramDocument;
  readOnly?: boolean;
  liveEnabled?: boolean;
  reconnectKey?: number;
  compact?: boolean;
  onDirtyChange?: (dirty: boolean) => void;
  onSelectionChange?: (selected: SelectedDiagramElement[]) => void;
  onCollaboratorsChange?: (collaborators: DiagramCollaboratorWire[]) => void;
  onStatusChange?: (status: DiagramConnectionStatus) => void;
  onRemoteVersion?: (ev: RemoteVersionEvent) => void;
};

const elementSig = (el: ExcalidrawElementLike) =>
  `${el.version ?? 1}:${el.versionNonce ?? 0}:${el.isDeleted ? 1 : 0}`;

const readAllElements = (api: ExcalidrawImperativeAPI | null) =>
  (api?.getSceneElementsIncludingDeleted() as unknown as ExcalidrawElementLike[]) ?? [];

const fitScene = (api: ExcalidrawImperativeAPI | null, delayMs = 0) => {
  const run = () => {
    try {
      api?.scrollToContent(undefined, { fitToContent: true });
    } catch {}
  };
  if (delayMs > 0) window.setTimeout(run, delayMs);
  else run();
};

function toCollaboratorMap(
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
type CanvasCallbacks = Pick<
  DiagramCanvasProps,
  "onDirtyChange" | "onSelectionChange" | "onCollaboratorsChange" | "onStatusChange" | "onRemoteVersion"
>;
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

type UseCanvasSyncOptions = {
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
  readOnlyRef: RefObject<boolean>;
  cbRef: RefObject<CanvasCallbacks>;
  setDirty: (next: boolean) => void;
};

function useCanvasSync({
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
}: UseCanvasSyncOptions) {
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

type UsePendingElementsOptions = {
  apiRef: RefObject<ExcalidrawImperativeAPI | null>;
  ackedSigRef: RefObject<Map<string, string>>;
  ackedSeqRef: RefObject<Map<string, number>>;
  inFlightRef: RefObject<Map<string, Map<string, string>>>;
  rejectedSigRef: RefObject<Map<string, string>>;
  pendingSendRef: RefObject<ExcalidrawElementLike[] | null>;
  sendTimerRef: RefObject<number | undefined>;
  readOnlyRef: RefObject<boolean>;
  setDirty: (next: boolean) => void;
  runRemote: <T>(fn: () => T) => T;
  transmitElements: (els: readonly ExcalidrawElementLike[], resendUnacked?: boolean) => void;
};

function usePendingElements({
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
}: UsePendingElementsOptions) {
  const flushPendingElements = useCallback(() => {
    if (sendTimerRef.current !== undefined) {
      window.clearTimeout(sendTimerRef.current);
      sendTimerRef.current = undefined;
    }
    const els = pendingSendRef.current;
    pendingSendRef.current = null;
    if (els) transmitElements(els, false);
  }, [transmitElements]);

  const reconcileBase = useCallback(
    (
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
    ) => {
      const api = apiRef.current;
      if (!api) return;
      let unsent: ExcalidrawElementLike[] = [];
      runRemote(() => {
        const prevAcked = ackedSigRef.current;
        const prevSeqs = ackedSeqRef.current;
        const local = readAllElements(api);
        const isHigherSeq = (id: string) =>
          opts.preserveHigherSeq && opts.seq > 0 && (prevSeqs.get(id) ?? 0) > opts.seq;
        const localPreserve = local.filter((el) => {
          if (isHigherSeq(el.id)) return true;
          if (opts.replace || opts.isSelf) return false;
          return el.isDeleted ? prevAcked.has(el.id) : prevAcked.get(el.id) !== elementSig(el);
        });
        const merged =
          localPreserve.length > 0
            ? reconcileElements(localPreserve as never, serverElements as never, api.getAppState())
            : (serverElements as never);
        api.updateScene({ elements: merged, captureUpdate: CaptureUpdateAction.NEVER });

        const post = readAllElements(api);
        const postSeqIds = new Set(localPreserve.filter((e) => isHigherSeq(e.id)).map((e) => e.id));
        const unackedIds = new Set(localPreserve.filter((e) => !isHigherSeq(e.id)).map((e) => e.id));
        const serverById = new Map(serverElements.filter((e) => !e.isDeleted).map((e) => [e.id, e]));
        const nextAck = new Map<string, string>();
        const nextSeqs = new Map<string, number>();

        for (const el of post) {
          if (postSeqIds.has(el.id)) {
            if (!el.isDeleted) nextAck.set(el.id, elementSig(el));
            const s = prevSeqs.get(el.id);
            if (s) nextSeqs.set(el.id, s);
          } else {
            const srv = serverById.get(el.id);
            if (!el.isDeleted && srv && !unackedIds.has(el.id) && elementSig(srv) === elementSig(el)) {
              nextAck.set(el.id, elementSig(el));
              if (opts.seq > 0) nextSeqs.set(el.id, opts.seq);
            }
          }
        }
        for (const [sid, srv] of serverById.entries()) {
          if (!nextAck.has(sid) && !postSeqIds.has(sid)) {
            nextAck.set(sid, elementSig(srv));
            if (opts.seq > 0) nextSeqs.set(sid, opts.seq);
          }
        }
        ackedSigRef.current = nextAck;
        ackedSeqRef.current = nextSeqs;
        inFlightRef.current.clear();
        if (opts.clearRejected) rejectedSigRef.current.clear();

        unsent = post.filter(
          (el) =>
            !postSeqIds.has(el.id) &&
            (el.isDeleted ? nextAck.has(el.id) : nextAck.get(el.id) !== elementSig(el)),
        );
        const nextDirty = Boolean(opts.forceDirty) || unsent.length > 0 || postSeqIds.size > 0;
        if (nextDirty || !opts.keepDirtyIfClean) setDirty(nextDirty);
      });
      if (!opts.isSelf && !opts.replace && !readOnlyRef.current && unsent.length > 0) {
        transmitElements(unsent, true);
      }
    },
    [runRemote, setDirty, transmitElements],
  );
  return { flushPendingElements, reconcileBase };
}

type ApplyAcknowledgedBatchOptions = {
  apiRef: RefObject<ExcalidrawImperativeAPI | null>;
  ackedSigRef: RefObject<Map<string, string>>;
  ackedSeqRef: RefObject<Map<string, number>>;
  inFlightRef: RefObject<Map<string, Map<string, string>>>;
  runRemote: <T>(fn: () => T) => T;
  msg: { type: "ack"; batch_id: string; seq: number; sync_elements?: ExcalidrawElementLike[] };
};

function applyAcknowledgedBatch({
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

function applyResyncedElements(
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

function applyRemoteElements({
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

type UseCanvasChangeOptions = {
  readOnly: boolean;
  effectiveLive: boolean;
  canvasConnection: ReturnType<typeof useCanvasConnection>;
  applyingRemoteRef: RefObject<boolean>;
  cbRef: RefObject<CanvasCallbacks>;
};

function useCanvasChange({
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

type UseExcalidrawApiOptions = {
  initialDocument: DiagramDocument;
  ref: ForwardedRef<DiagramCanvasHandle>;
  isDark: boolean;
  canvasConnection: ReturnType<typeof useCanvasConnection>;
  dirtyRef: RefObject<boolean>;
  latestDiagramIdRef: RefObject<string>;
  setDirty: (next: boolean) => void;
};

function useExcalidrawApi({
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

type CanvasStageProps = {
  initialDocument: DiagramDocument;
  readOnly: boolean;
  compact: boolean;
  effectiveLive: boolean;
  isDark: boolean;
  ready: boolean;
  handleChange: (elements: readonly unknown[], appState?: AppState) => void;
  handlePointerUpdate: (payload: {
    pointer: { x: number; y: number; tool: "pointer" | "laser" };
    button: "up" | "down";
  }) => void;
  handleExcalidrawApi: (api: ExcalidrawImperativeAPI) => void;
};

function CanvasStage({
  initialDocument,
  readOnly,
  compact,
  effectiveLive,
  isDark,
  ready,
  handleChange,
  handlePointerUpdate,
  handleExcalidrawApi,
}: CanvasStageProps) {
  return (
    <div
      className="dg-canvas-stage relative flex-1 min-w-0 min-h-0 h-full"
      data-testid="conclave-diagram-canvas"
      data-ready={ready ? "true" : "false"}
    >
      <Excalidraw
        excalidrawAPI={handleExcalidrawApi}
        initialData={{
          elements: (initialDocument.elements ?? []) as never,
          appState: {
            viewBackgroundColor:
              (initialDocument.appState?.viewBackgroundColor as string | undefined) ?? "#ffffff",
            ...(typeof initialDocument.appState?.gridSize === "number"
              ? { gridSize: initialDocument.appState.gridSize }
              : {}),
          },
          scrollToContent: true,
        }}
        theme={isDark ? "dark" : "light"}
        viewModeEnabled={readOnly || !effectiveLive}
        isCollaborating={effectiveLive}
        aiEnabled={false}
        validateEmbeddable={() => false}
        onChange={handleChange}
        onPointerUpdate={handlePointerUpdate}
        UIOptions={{
          tools: { image: false },
          canvasActions: {
            loadScene: false,
            saveToActiveFile: false,
            saveAsImage: !compact,
            export: false,
            toggleTheme: false,
          },
        }}
      >
        <MainMenu>
          <MainMenu.DefaultItems.ClearCanvas />
          <MainMenu.DefaultItems.Export />
          <MainMenu.DefaultItems.SaveAsImage />
          <MainMenu.DefaultItems.ChangeCanvasBackground />
        </MainMenu>
        <WelcomeScreen>
          <WelcomeScreen.Hints.ToolbarHint />
          <WelcomeScreen.Center>
            <WelcomeScreen.Center.Heading>
              Draw with teammates &amp; Conclave agents
            </WelcomeScreen.Center.Heading>
          </WelcomeScreen.Center>
        </WelcomeScreen>
      </Excalidraw>
    </div>
  );
}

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

function useCanvasSending({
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

function useCanvasConnection({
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
