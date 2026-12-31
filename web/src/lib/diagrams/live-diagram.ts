import type { ExcalidrawElementLike } from "./diagram-types";

import { openWsStream } from "../http/web-socket";
import { enc } from "../http/request";

export type DiagramCollaboratorWire = {
  client_id: string;
  principal_id: string;
  display_name: string;
  color: { stroke: string; background: string };
  pointer?: { x: number; y: number; tool?: "pointer" | "laser" };
  button?: "up" | "down";
  selectedElementIds?: Record<string, boolean>;
};
export type DiagramLiveStatus =
  "connecting" | "connected" | "reconnecting" | "revoked" | "expired" | "paused" | "offline";
export type DiagramLiveMessage =
  | { type: "hello"; client_id: string }
  | { type: "ack"; batch_id: string; seq: number; sync_elements?: ExcalidrawElementLike[] }
  | { type: "nack"; batch_id: string; retryable: boolean; detail: string }
  | { type: "live_paused"; series_id: string; reason?: string }
  | DiagramSnapshotMessage
  | { type: "diagram_collaborators"; series_id: string; collaborators: DiagramCollaboratorWire[] }
  | {
      type: "diagram_cursor";
      series_id: string;
      sender_client_id?: string;
      collaborator: DiagramCollaboratorWire;
    }
  | DiagramElementsMessage
  | {
      type: "diagram_version";
      series_id: string;
      seq?: number;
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
    }
  | { type: "error"; detail: string }
  | { type: "status"; state: DiagramLiveStatus };
export type DiagramLiveHandle = {
  sendElements: (elements: ExcalidrawElementLike[], batchId?: string) => boolean;
  sendCursor: (payload: {
    pointer?: { x: number; y: number; tool?: "pointer" | "laser" };
    button?: "up" | "down";
    selectedElementIds?: Record<string, boolean>;
  }) => void;
  syncVersion: (diagramId: string) => void;
  close: () => void;
};
export function liveDiagram(
  diagramId: string,
  onEvent: (msg: DiagramLiveMessage) => void,
): DiagramLiveHandle {
  let activeDiagramId = diagramId;
  const stream = openWsStream(() => `/api/diagrams/${enc(activeDiagramId)}/live`, {
    retryMs: 1000,
    backoffFactor: 1.6,
    maxRetryMs: 10000,
    onBeforeOpen: (retrying) => onEvent({ type: "status", state: retrying ? "reconnecting" : "connecting" }),
    onOpen: () => onEvent({ type: "status", state: "connected" }),
    onMessage: (parsed: DiagramLiveMessage) => {
      if (parsed.type === "diagram_version" && parsed.artifact_id) activeDiagramId = parsed.artifact_id;
      onEvent(parsed);
    },
    onClose: (code) => {
      if (code === 4401) {
        onEvent({ type: "status", state: "expired" });
        return true;
      }
      if (code === 4403 || code === 4404) {
        onEvent({ type: "status", state: "revoked" });
        return true;
      }
      if (code === 4409) {
        onEvent({ type: "status", state: "paused" });
        return true;
      }
      if (code === 4429) {
        onEvent({
          type: "error",
          detail: "Too many live diagram tabs open at once. Close another tab to resume live sync.",
        });
        onEvent({ type: "status", state: "paused" });
        return true;
      }
      onEvent({ type: "status", state: "reconnecting" });
    },
  });
  return {
    sendElements: (elements, batchId) =>
      elements.length > 0 &&
      stream.send({ type: "elements", elements, ...(batchId ? { batch_id: batchId } : {}) }),
    sendCursor: (payload) => {
      stream.send({ type: "cursor", ...payload });
    },
    syncVersion: (nextDiagramId) => {
      if (!nextDiagramId) return;
      activeDiagramId = nextDiagramId;
      stream.send({ type: "sync_version", diagram_id: nextDiagramId });
    },
    close: stream.close,
  };
}

export type DiagramSnapshotMessage = {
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
};

export type DiagramElementsMessage = {
  type: "diagram_elements";
  series_id: string;
  seq?: number;
  sender_client_id?: string;
  actor?: string;
  actor_name?: string;
  elements: ExcalidrawElementLike[];
  dirty?: boolean;
};
