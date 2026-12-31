import type { SelectedDiagramElement } from "@/lib/diagrams/selected-elements";
import type { DiagramLiveStatus, DiagramCollaboratorWire } from "@/lib/diagrams/live-diagram";
import type { ExcalidrawElementLike, DiagramDocument } from "@/lib/diagrams/diagram-types";

import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import type { RefObject } from "react";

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
export type DiagramCanvasProps = {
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
export type CanvasCallbacks = Pick<
  DiagramCanvasProps,
  "onDirtyChange" | "onSelectionChange" | "onCollaboratorsChange" | "onStatusChange" | "onRemoteVersion"
>;
export type ApplyAcknowledgedBatchOptions = {
  apiRef: RefObject<ExcalidrawImperativeAPI | null>;
  ackedSigRef: RefObject<Map<string, string>>;
  ackedSeqRef: RefObject<Map<string, number>>;
  inFlightRef: RefObject<Map<string, Map<string, string>>>;
  runRemote: <T>(fn: () => T) => T;
  msg: { type: "ack"; batch_id: string; seq: number; sync_elements?: ExcalidrawElementLike[] };
};

export type ElementMergeOptions = {
  seq: number;
  replace: boolean;
  isSelf: boolean;
  preserveHigherSeq: boolean;
  clearRejected: boolean;
  forceDirty?: boolean;
  keepDirtyIfClean?: boolean;
};
