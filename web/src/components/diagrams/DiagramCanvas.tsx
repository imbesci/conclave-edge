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
import type {
  AppState,
  Collaborator,
  ExcalidrawImperativeAPI,
  SocketId,
} from "@excalidraw/excalidraw/types";
import {
  forwardRef,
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

// Ensure Excalidraw loads fonts strictly from Conclave's self-hosted static directory (zero external CDN calls).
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

function elementSig(el: ExcalidrawElementLike): string {
  return `${el.version ?? 1}:${el.versionNonce ?? 0}:${el.isDeleted ? 1 : 0}`;
}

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

export const DiagramCanvas = forwardRef<DiagramCanvasHandle, DiagramCanvasProps>(
  function DiagramCanvas(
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
    const apiRef = useRef<ExcalidrawImperativeAPI | null>(null);
    const liveRef = useRef<DiagramLiveHandle | null>(null);
    const selfClientIdRef = useRef<string | null>(null);
    const collabListRef = useRef<Map<string, DiagramCollaboratorWire>>(new Map());
    // M11 / N6 / N7:
    // - `ackedSigRef`: signatures confirmed live/stored on the server.
    // - `inFlightRef`: unacked batches currently in flight over WS.
    // - `rejectedSigRef`: non-retryable rejected signatures (e.g. DLP) suppressed from resending until modified (N7).
    const ackedSigRef = useRef<Map<string, string>>(new Map());
    const ackedSeqRef = useRef<Map<string, number>>(new Map());
    const inFlightRef = useRef<Map<string, Map<string, string>>>(new Map());
    const rejectedSigRef = useRef<Map<string, string>>(new Map());
    const batchSeqRef = useRef(0);
    const dirtyRef = useRef(false);
    const applyingRemoteRef = useRef(false);
    const livePausedRef = useRef(false);
    const pendingSendRef = useRef<ExcalidrawElementLike[] | null>(null);
    const sendTimerRef = useRef<number | undefined>(undefined);
    const retryTimerRef = useRef<number | undefined>(undefined);
    const lastCursorSentRef = useRef(0);
    const latestDiagramIdRef = useRef(diagramId);
    latestDiagramIdRef.current = diagramId;
    const prevSeriesRef = useRef(seriesId);
    const prevDiagramIdRef = useRef(diagramId);
    const prevLiveEnabledRef = useRef(effectiveLive);
    const readOnlyRef = useRef(readOnly);
    readOnlyRef.current = readOnly;
    const lastSelectionKeyRef = useRef("");
    const [ready, setReady] = useState(false);

    const onDirtyRef = useRef(onDirtyChange);
    onDirtyRef.current = onDirtyChange;
    const onSelectionRef = useRef(onSelectionChange);
    onSelectionRef.current = onSelectionChange;

    // Clear parent selection state whenever the canvas unmounts (e.g. switching drawer tabs).
    useEffect(() => {
      return () => {
        onSelectionRef.current?.([]);
      };
    }, []);
    const onCollabRef = useRef(onCollaboratorsChange);
    onCollabRef.current = onCollaboratorsChange;
    const onStatusRef = useRef(onStatusChange);
    onStatusRef.current = onStatusChange;
    const onRemoteVerRef = useRef(onRemoteVersion);
    onRemoteVerRef.current = onRemoteVersion;

    const setDirty = useCallback((next: boolean) => {
      if (dirtyRef.current !== next) {
        dirtyRef.current = next;
        onDirtyRef.current?.(next);
      }
    }, []);

    const recordAckedBaseline = useCallback((els: readonly ExcalidrawElementLike[]) => {
      const m = new Map<string, string>();
      for (const e of els) {
        if (!e.isDeleted) {
          m.set(e.id, elementSig(e));
        }
      }
      ackedSigRef.current = m;
      ackedSeqRef.current.clear();
      inFlightRef.current.clear();
      rejectedSigRef.current.clear();
    }, []);

    const isKnownOrInFlight = useCallback((el: ExcalidrawElementLike, sig: string): boolean => {
      // N6: Never send tombstones for elements the server does not currently hold!
      if (el.isDeleted && !ackedSigRef.current.has(el.id)) return true;
      if (ackedSigRef.current.get(el.id) === sig) return true;
      if (rejectedSigRef.current.get(el.id) === sig) return true;
      for (const batch of inFlightRef.current.values()) {
        if (batch.get(el.id) === sig) return true;
      }
      return false;
    }, []);

    const pushCollaboratorsToCanvas = useCallback(() => {
      const list = [...collabListRef.current.values()];
      onCollabRef.current?.(list);
      const api = apiRef.current;
      if (api) {
        api.updateScene({
          collaborators: toCollaboratorMap(list, selfClientIdRef.current),
        });
      }
    }, []);

    const transmitElements = useCallback(
      (els: readonly ExcalidrawElementLike[], resendUnacked = false) => {
        if (readOnlyRef.current || livePausedRef.current || !liveRef.current) return;
        const changed: ExcalidrawElementLike[] = [];
        const batchMap = new Map<string, string>();
        for (const el of els) {
          const sig = elementSig(el);
          // N6: Never send tombstones for elements that do not exist on the server.
          if (el.isDeleted && !ackedSigRef.current.has(el.id)) continue;
          // N7: Suppress re-sending exact signature rejected as non-retryable (e.g. DLP) until user edits it.
          if (rejectedSigRef.current.get(el.id) === sig) continue;
          const already = resendUnacked
            ? ackedSigRef.current.get(el.id) === sig
            : isKnownOrInFlight(el, sig);
          if (!already) {
            changed.push(el);
            batchMap.set(el.id, sig);
          }
        }
        if (changed.length === 0) return;
        const batchId = `b_${++batchSeqRef.current}`;
        const sent = liveRef.current.sendElements(changed, batchId);
        if (sent) {
          inFlightRef.current.set(batchId, batchMap);
        }
        setDirty(true);
      },
      [isKnownOrInFlight, setDirty],
    );

    const flushPendingElements = useCallback(() => {
      if (sendTimerRef.current !== undefined) {
        window.clearTimeout(sendTimerRef.current);
        sendTimerRef.current = undefined;
      }
      const els = pendingSendRef.current;
      pendingSendRef.current = null;
      if (!els) return;
      transmitElements(els, false);
    }, [transmitElements]);

    // Sync scene ONLY when switching to a different series, toggling historical/live mode, or switching historical versions (M9, M10).
    useEffect(() => {
      const api = apiRef.current;
      const seriesChanged = prevSeriesRef.current !== seriesId;
      const liveModeChanged = prevLiveEnabledRef.current !== effectiveLive;
      const versionChangedWhileStatic = !effectiveLive && prevDiagramIdRef.current !== diagramId;
      prevSeriesRef.current = seriesId;
      prevDiagramIdRef.current = diagramId;
      prevLiveEnabledRef.current = effectiveLive;
      if (!api || (!seriesChanged && !liveModeChanged && !versionChangedWhileStatic)) return;

      applyingRemoteRef.current = true;
      try {
        api.updateScene({
          elements: (initialDocument.elements ?? []) as never,
          captureUpdate: CaptureUpdateAction.NEVER,
        });
        // M7: Record baseline from Excalidraw's normalized scene elements (after syncInvalidIndices).
        const mounted = api.getSceneElementsIncludingDeleted() as unknown as ExcalidrawElementLike[];
        recordAckedBaseline(mounted);
        lastSelectionKeyRef.current = "";
        onSelectionRef.current?.([]);
        setDirty(false);
        window.setTimeout(() => {
          try {
            api.scrollToContent(undefined, { fitToContent: true });
          } catch {
            /* ignore */
          }
        }, 40);
      } finally {
        applyingRemoteRef.current = false;
      }
    }, [diagramId, seriesId, effectiveLive, initialDocument, recordAckedBaseline, setDirty]);

    // Connect live multiplayer WebSocket keyed on `seriesId` + `effectiveLive` + `reconnectKey` (M9, M10, H4, Low).
    useEffect(() => {
      livePausedRef.current = false;
      if (!seriesId || !effectiveLive) {
        collabListRef.current.clear();
        pushCollaboratorsToCanvas();
        onStatusRef.current?.("offline");
        return;
      }
      collabListRef.current.clear();
      const connectId = latestDiagramIdRef.current;
      const handle = liveDiagram(connectId, (msg) => {
        if (msg.type === "status") {
          if (msg.state === "paused") {
            livePausedRef.current = true;
            collabListRef.current.clear();
            pushCollaboratorsToCanvas();
          }
          onStatusRef.current?.(msg.state);
          return;
        }
        if (msg.type === "hello") {
          selfClientIdRef.current = msg.client_id;
          pushCollaboratorsToCanvas();
          return;
        }
        if (msg.type === "ack") {
          // M11: Mark elements as server-confirmed ONLY upon explicit server acknowledgement.
          const batch = inFlightRef.current.get(msg.batch_id);
          const ackSeq = typeof msg.seq === "number" ? msg.seq : 0;
          if (batch) {
            for (const [elId, sig] of batch.entries()) {
              if (sig.endsWith(":1")) {
                ackedSigRef.current.delete(elId);
              } else {
                ackedSigRef.current.set(elId, sig);
              }
              if (ackSeq > 0) ackedSeqRef.current.set(elId, ackSeq);
            }
            inFlightRef.current.delete(msg.batch_id);
          }
          // N3: If the server clamped versions or resolved a race winner, apply authoritative elements back onto sender!
          if (Array.isArray(msg.sync_elements) && msg.sync_elements.length > 0 && apiRef.current) {
            const api = apiRef.current;
            const syncById = new Map<string, ExcalidrawElementLike>();
            for (const se of msg.sync_elements) syncById.set(se.id, se);
            applyingRemoteRef.current = true;
            try {
              const cur = api.getSceneElementsIncludingDeleted() as unknown as ExcalidrawElementLike[];
              const replaced = cur.map((el) => syncById.get(el.id) ?? el);
              for (const [sid, se] of syncById.entries()) {
                if (!cur.some((el) => el.id === sid)) replaced.push(se);
              }
              api.updateScene({
                elements: replaced as never,
                captureUpdate: CaptureUpdateAction.NEVER,
              });
              const post = api.getSceneElementsIncludingDeleted() as unknown as ExcalidrawElementLike[];
              for (const el of post) {
                if (syncById.has(el.id)) {
                  if (el.isDeleted) ackedSigRef.current.delete(el.id);
                  else ackedSigRef.current.set(el.id, elementSig(el));
                }
              }
            } finally {
              applyingRemoteRef.current = false;
            }
          }
          return;
        }
        if (msg.type === "nack") {
          // N7: Retryable failures drop only that batch and schedule one backoff resend; non-retryable failures
          // (e.g. DLP) suppress that exact signature until the user edits the element (prevents toast storms!).
          const failedBatch = inFlightRef.current.get(msg.batch_id);
          inFlightRef.current.delete(msg.batch_id);
          if (msg.retryable) {
            if (retryTimerRef.current === undefined) {
              retryTimerRef.current = window.setTimeout(() => {
                retryTimerRef.current = undefined;
                const api = apiRef.current;
                if (!api || readOnlyRef.current || livePausedRef.current) return;
                const cur = api.getSceneElementsIncludingDeleted() as unknown as ExcalidrawElementLike[];
                transmitElements(cur, true);
              }, 1500);
            }
          } else {
            if (failedBatch) {
              for (const [elId, sig] of failedBatch.entries()) {
                rejectedSigRef.current.set(elId, sig);
              }
            }
            toast.error(msg.detail || "Live diagram update rejected");
          }
          return;
        }
        if (msg.type === "live_paused") {
          // L11: A restricted newer version superseded this live room — stop syncing cleanly.
          livePausedRef.current = true;
          collabListRef.current.clear();
          pushCollaboratorsToCanvas();
          onStatusRef.current?.("paused");
          return;
        }
        if (msg.type === "error") {
          toast.error(msg.detail || "Live diagram update rejected");
          return;
        }
        if (msg.type === "diagram_collaborators") {
          collabListRef.current.clear();
          for (const c of msg.collaborators) collabListRef.current.set(c.client_id, c);
          pushCollaboratorsToCanvas();
          return;
        }
        if (msg.type === "diagram_cursor") {
          collabListRef.current.set(msg.collaborator.client_id, msg.collaborator);
          pushCollaboratorsToCanvas();
          return;
        }
        if (msg.type === "diagram_snapshot") {
          inFlightRef.current.clear();
          if (msg.live === false) {
            // C1 / M10: Server explicitly declined live mode (historical or restricted-superseded).
            livePausedRef.current = true;
            collabListRef.current.clear();
            pushCollaboratorsToCanvas();
            onStatusRef.current?.("paused");
            const api = apiRef.current;
            if (api && Array.isArray(msg.elements)) {
              applyingRemoteRef.current = true;
              try {
                api.updateScene({
                  elements: msg.elements as never,
                  captureUpdate: CaptureUpdateAction.NEVER,
                });
                const mounted = api.getSceneElementsIncludingDeleted() as unknown as ExcalidrawElementLike[];
                recordAckedBaseline(mounted);
                setDirty(false);
              } finally {
                applyingRemoteRef.current = false;
              }
            }
            return;
          }
          collabListRef.current.clear();
          for (const c of msg.collaborators) collabListRef.current.set(c.client_id, c);
          pushCollaboratorsToCanvas();
          const api = apiRef.current;
          if (api && Array.isArray(msg.elements)) {
            applyingRemoteRef.current = true;
            let unsentLocal: ExcalidrawElementLike[] = [];
            try {
              const prevAcked = ackedSigRef.current;
              const local = api.getSceneElementsIncludingDeleted() as unknown as ExcalidrawElementLike[];
              // Preserve ONLY genuine unacked local edits (not previously-acked elements that disappeared on server).
              const localUnacked = local.filter((el) => {
                const sig = elementSig(el);
                if (el.isDeleted) return prevAcked.has(el.id);
                return prevAcked.get(el.id) !== sig;
              });
              const merged =
                localUnacked.length > 0
                  ? reconcileElements(localUnacked as never, msg.elements as never, api.getAppState())
                  : (msg.elements as never);
              api.updateScene({
                elements: merged,
                captureUpdate: CaptureUpdateAction.NEVER,
              });
              // M11: Record ONLY server snapshot elements as acked (preserving server's live sig if locally deleted offline!).
              const serverById = new Map(msg.elements.filter((e) => !e.isDeleted).map((e) => [e.id, e]));
              const post = api.getSceneElementsIncludingDeleted() as unknown as ExcalidrawElementLike[];
              const snapAck = new Map<string, string>();
              for (const el of post) {
                const srv = serverById.get(el.id);
                if (srv && !el.isDeleted && elementSig(srv) === elementSig(el)) {
                  snapAck.set(el.id, elementSig(el));
                }
              }
              for (const [sid, srv] of serverById.entries()) {
                if (!snapAck.has(sid)) {
                  snapAck.set(sid, elementSig(srv));
                }
              }
              ackedSigRef.current = snapAck;
              ackedSeqRef.current.clear();
              const snapSeqNum = typeof msg.seq === "number" ? msg.seq : 0;
              if (snapSeqNum > 0) {
                for (const id of snapAck.keys()) ackedSeqRef.current.set(id, snapSeqNum);
              }
              unsentLocal = post.filter((el) => {
                if (el.isDeleted) return snapAck.has(el.id);
                return snapAck.get(el.id) !== elementSig(el);
              });
              if (msg.dirty || unsentLocal.length > 0) setDirty(true);
            } finally {
              applyingRemoteRef.current = false;
            }
            // M11: Resend any local edits that were created offline or dropped before reconnect.
            if (!readOnlyRef.current && unsentLocal.length > 0) {
              transmitElements(unsentLocal, true);
            }
          }
          return;
        }
        if (msg.type === "diagram_elements") {
          const api = apiRef.current;
          if (!api || !Array.isArray(msg.elements)) return;
          applyingRemoteRef.current = true;
          try {
            const local = api.getSceneElementsIncludingDeleted();
            const merged = reconcileElements(
              local as never,
              msg.elements as never,
              api.getAppState(),
            );
            api.updateScene({
              elements: merged,
              captureUpdate: CaptureUpdateAction.NEVER,
            });
            const mergedById = new Map<string, ExcalidrawElementLike>();
            for (const el of api.getSceneElementsIncludingDeleted() as unknown as ExcalidrawElementLike[]) {
              mergedById.set(el.id, el);
            }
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
          } finally {
            applyingRemoteRef.current = false;
          }
          return;
        }
        if (msg.type === "diagram_version") {
          // M9 + N1 + N2 + N6:
          // - Base scene on committed `msg.elements` (NEVER resurrect deleted/agent-removed elements or v2 elements after restore!).
          // - When `!msg.replace`, preserve ONLY genuine unacked local edits (elements whose sig differed from `prevAcked`).
          // - Never snap viewport with `scrollToContent`; ignore self-save toasts via `sender_client_id`.
          const isSelf = Boolean(msg.sender_client_id && msg.sender_client_id === selfClientIdRef.current);
          const api = apiRef.current;
          if (api && Array.isArray(msg.elements)) {
            applyingRemoteRef.current = true;
            let remainingUnsent: ExcalidrawElementLike[] = [];
            try {
              const prevAcked = ackedSigRef.current;
              const prevSeqs = ackedSeqRef.current;
              const verSeq = typeof msg.seq === "number" ? msg.seq : 0;
              const local = api.getSceneElementsIncludingDeleted() as unknown as ExcalidrawElementLike[];
              // Preserve genuine unacked local edits (including unacked local deletes!) AND any elements already
              // confirmed/received at a server `seq` strictly greater than `verSeq` (handles cross-pod reorder & ack races).
              const localPreserve = local.filter((el) => {
                const elSeq = prevSeqs.get(el.id) ?? 0;
                if (verSeq > 0 && elSeq > verSeq) return true;
                if (msg.replace || isSelf) return false;
                if (el.isDeleted) return prevAcked.has(el.id);
                return prevAcked.get(el.id) !== elementSig(el);
              });

              // Pass local edits as Excalidraw's `local` arg so active in-progress text/resize edits are favored.
              const nextElements =
                localPreserve.length > 0
                  ? reconcileElements(localPreserve as never, msg.elements as never, api.getAppState())
                  : (msg.elements as never);

              api.updateScene({
                elements: nextElements,
                captureUpdate: CaptureUpdateAction.NEVER,
              });

              const post = api.getSceneElementsIncludingDeleted() as unknown as ExcalidrawElementLike[];
              const unackedIds = new Set(
                localPreserve
                  .filter((e) => !(verSeq > 0 && (prevSeqs.get(e.id) ?? 0) > verSeq))
                  .map((e) => e.id),
              );
              const postSeqIds = new Set(
                localPreserve
                  .filter((e) => verSeq > 0 && (prevSeqs.get(e.id) ?? 0) > verSeq)
                  .map((e) => e.id),
              );
              const serverById = new Map(msg.elements.filter((e) => !e.isDeleted).map((e) => [e.id, e]));
              const verAck = new Map<string, string>();
              const nextSeqs = new Map<string, number>();
              for (const el of post) {
                if (postSeqIds.has(el.id)) {
                  if (!el.isDeleted) verAck.set(el.id, elementSig(el));
                  const s = prevSeqs.get(el.id);
                  if (s) nextSeqs.set(el.id, s);
                } else if (!el.isDeleted && serverById.has(el.id) && !unackedIds.has(el.id)) {
                  verAck.set(el.id, elementSig(el));
                  if (verSeq > 0) nextSeqs.set(el.id, verSeq);
                }
              }
              for (const [sid, srv] of serverById.entries()) {
                if (!verAck.has(sid) && !postSeqIds.has(sid)) {
                  verAck.set(sid, elementSig(srv));
                  if (verSeq > 0) nextSeqs.set(sid, verSeq);
                }
              }
              ackedSigRef.current = verAck;
              ackedSeqRef.current = nextSeqs;
              inFlightRef.current.clear();
              rejectedSigRef.current.clear();

              remainingUnsent = post.filter((el) => {
                if (postSeqIds.has(el.id)) return false;
                if (el.isDeleted) return verAck.has(el.id);
                return verAck.get(el.id) !== elementSig(el);
              });
              setDirty(remainingUnsent.length > 0 || postSeqIds.size > 0);
            } finally {
              applyingRemoteRef.current = false;
            }
            if (!isSelf && !msg.replace && remainingUnsent.length > 0 && !readOnlyRef.current) {
              transmitElements(remainingUnsent, true);
            }
          }
          if (!isSelf) {
            onRemoteVerRef.current?.(msg);
          }
        }
      });
      liveRef.current = handle;
      return () => {
        if (retryTimerRef.current !== undefined) {
          window.clearTimeout(retryTimerRef.current);
          retryTimerRef.current = undefined;
        }
        // H4: Always flush pending edits AND clear + reset sendTimerRef before closing socket!
        if (sendTimerRef.current !== undefined) {
          window.clearTimeout(sendTimerRef.current);
          sendTimerRef.current = undefined;
          const pending = pendingSendRef.current;
          pendingSendRef.current = null;
          if (pending && !readOnlyRef.current && !livePausedRef.current) {
            const changed = pending.filter((el) => !isKnownOrInFlight(el, elementSig(el)));
            if (changed.length > 0) {
              handle.sendElements(changed, `b_${++batchSeqRef.current}`);
            }
          }
        }
        handle.close();
        liveRef.current = null;
      };
    }, [
      seriesId,
      effectiveLive,
      reconnectKey,
      pushCollaboratorsToCanvas,
      recordAckedBaseline,
      isKnownOrInFlight,
      transmitElements,
      setDirty,
    ]);

    const handleChange = useCallback(
      (elements: readonly unknown[], appState?: AppState) => {
        const list = elements as ExcalidrawElementLike[];
        // Track native Excalidraw selection changes without marking the scene dirty.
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
            onSelectionRef.current?.(summarizeSelectedElements(list, selMap));
          }
        }
        if (readOnly || !effectiveLive || livePausedRef.current || applyingRemoteRef.current) return;
        // Quick scan to see if anything actually changed since acked/in-flight state (avoid noise on zoom/pan).
        let anyDiff = false;
        for (const el of list) {
          if (!isKnownOrInFlight(el, elementSig(el))) {
            anyDiff = true;
            break;
          }
        }
        if (!anyDiff) return;
        pendingSendRef.current = list;
        if (sendTimerRef.current === undefined) {
          sendTimerRef.current = window.setTimeout(flushPendingElements, 120);
        }
      },
      [readOnly, effectiveLive, isKnownOrInFlight, flushPendingElements],
    );

    const handlePointerUpdate = useCallback(
      (payload: { pointer: { x: number; y: number; tool: "pointer" | "laser" }; button: "up" | "down" }) => {
        if (!liveRef.current || !effectiveLive || livePausedRef.current) return;
        const now = performance.now();
        if (now - lastCursorSentRef.current < 100 && payload.button !== "down") return;
        lastCursorSentRef.current = now;
        const appState = apiRef.current?.getAppState();
        liveRef.current.sendCursor({
          pointer: payload.pointer,
          button: payload.button,
          selectedElementIds: (appState?.selectedElementIds as Record<string, boolean>) ?? {},
        });
      },
      [effectiveLive],
    );

    useImperativeHandle(
      ref,
      () => ({
        getElements() {
          const api = apiRef.current;
          if (!api) return initialDocument.elements ?? [];
          return api.getSceneElementsIncludingDeleted() as unknown as ExcalidrawElementLike[];
        },
        getAppState() {
          const st = apiRef.current?.getAppState();
          return {
            viewBackgroundColor: st?.viewBackgroundColor ?? "#ffffff",
            gridSize: st?.gridSize ?? null,
          };
        },
        getSelectedElements() {
          const api = apiRef.current;
          if (!api) return [];
          const els = api.getSceneElements() as unknown as ExcalidrawElementLike[];
          const st = api.getAppState();
          return summarizeSelectedElements(els, st.selectedElementIds as Record<string, boolean> | undefined);
        },
        isDirty() {
          return dirtyRef.current;
        },
        getClientId() {
          return selfClientIdRef.current;
        },
        markClean(els) {
          const current =
            els ?? ((apiRef.current?.getSceneElementsIncludingDeleted() as unknown as ExcalidrawElementLike[]) ?? []);
          recordAckedBaseline(current);
          setDirty(false);
        },
        notifySavedVersion(nextDiagramId, savedElements) {
          latestDiagramIdRef.current = nextDiagramId;
          prevDiagramIdRef.current = nextDiagramId;
          liveRef.current?.syncVersion(nextDiagramId);
          // N6: Strip tombstones cleanly from active baseline so post-save Excalidraw events never re-send tombstones!
          const current =
            savedElements ??
            ((apiRef.current?.getSceneElementsIncludingDeleted() as unknown as ExcalidrawElementLike[]) ?? []);
          recordAckedBaseline(current);
          setDirty(false);
        },
        zoomToFit() {
          try {
            apiRef.current?.scrollToContent(undefined, { fitToContent: true });
          } catch {
            /* ignore */
          }
        },
        async exportSvgString() {
          const api = apiRef.current;
          const elements = api ? api.getSceneElements() : (initialDocument.elements as never);
          const appState: Partial<AppState> = api
            ? { ...api.getAppState(), exportWithDarkMode: isDark, exportBackground: true }
            : { viewBackgroundColor: "#ffffff", exportBackground: true };
          const svg = await exportToSvg({
            elements,
            appState,
            files: api?.getFiles() ?? null,
          });
          return new XMLSerializer().serializeToString(svg);
        },
        async exportPngBlob() {
          const api = apiRef.current;
          const elements = api ? api.getSceneElements() : (initialDocument.elements as never);
          const appState: Partial<AppState> = api
            ? { ...api.getAppState(), exportWithDarkMode: isDark, exportBackground: true }
            : { viewBackgroundColor: "#ffffff", exportBackground: true };
          return await exportToBlob({
            elements,
            appState,
            files: api?.getFiles() ?? null,
            mimeType: "image/png",
          });
        },
        async exportJpegBlob() {
          const api = apiRef.current;
          const elements = api ? api.getSceneElements() : (initialDocument.elements as never);
          const st = api?.getAppState();
          const rawBg = st?.viewBackgroundColor;
          const safeBg = rawBg && rawBg !== "transparent" ? rawBg : "#ffffff";
          const appState: Partial<AppState> = st
            ? {
                ...st,
                viewBackgroundColor: safeBg,
                exportWithDarkMode: isDark,
                exportBackground: true,
              }
            : { viewBackgroundColor: "#ffffff", exportBackground: true };
          return await exportToBlob({
            elements,
            appState,
            files: api?.getFiles() ?? null,
            mimeType: "image/jpeg",
            quality: 0.92,
          });
        },
        exportJsonString(title: string, description = "") {
          const api = apiRef.current;
          const elements = api ? api.getSceneElements() : (initialDocument.elements ?? []);
          const st = api?.getAppState();
          return JSON.stringify(
            {
              type: "excalidraw",
              version: 2,
              source: "conclave",
              title,
              description,
              elements,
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
      [initialDocument, isDark, recordAckedBaseline, setDirty],
    );

    const handleExcalidrawApi = useCallback(
      (api: ExcalidrawImperativeAPI) => {
        apiRef.current = api;
        // M7: Record initial baseline from Excalidraw's own post-mount scene (after syncInvalidIndices), preventing phantom diffs!
        const mounted = api.getSceneElementsIncludingDeleted() as unknown as ExcalidrawElementLike[];
        recordAckedBaseline(mounted);
        setDirty(false);
        setReady(true);
        pushCollaboratorsToCanvas();
        if (mounted.length > 0) {
          window.setTimeout(() => {
            try {
              api.scrollToContent(undefined, { fitToContent: true });
            } catch {
              /* ignore */
            }
          }, 50);
        }
      },
      [pushCollaboratorsToCanvas, recordAckedBaseline, setDirty],
    );

    return (
      <div className="dg-canvas-stage" data-testid="conclave-diagram-canvas" data-ready={ready ? "true" : "false"}>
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
            tools: {
              image: false,
            },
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
  },
);
