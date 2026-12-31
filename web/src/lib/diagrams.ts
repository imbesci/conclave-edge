import { ApiError, downloadBlob, enc, openWsStream, qs, req, type Artifact } from "./api";

export type ExcalidrawElementLike = Record<string, unknown> & {
  id: string;
  type: string;
  x: number;
  y: number;
  width: number;
  height: number;
  version?: number;
  versionNonce?: number;
  isDeleted?: boolean;
};
export type DiagramDocument = {
  type: "excalidraw";
  version: number;
  source?: string;
  title: string;
  description?: string;
  elements: ExcalidrawElementLike[];
  appState?: Record<string, unknown>;
};
export type DiagramSemanticSummary = {
  frames: Array<{ id: string; name: string; x: number; y: number; width: number; height: number }>;
  nodes: Array<{
    id: string;
    type: string;
    label: string;
    x: number;
    y: number;
    width: number;
    height: number;
    backgroundColor?: string;
    strokeColor?: string;
    frameId?: string;
  }>;
  edges: Array<{ id: string; from: string | null; to: string | null; label?: string }>;
  node_count: number;
  edge_count: number;
  frame_count: number;
  other_elements_count: number;
  element_count: number;
};
export type DiagramVersionItem = {
  diagram_id: string;
  series_id: string;
  version: number;
  parent_diagram_id: string | null;
  title: string;
  saved_by: string | null;
  saved_by_name: string;
  save_note: string;
  author_role?: string | null;
  node_count: number;
  edge_count: number;
  element_count: number;
  created_at: string;
};
export type DiagramDetail = {
  diagram_id: string;
  artifact_id: string;
  series_id: string;
  version: number;
  parent_diagram_id: string | null;
  latest_diagram_id: string;
  space_id: string;
  space_name: string;
  archived?: boolean;
  can_edit?: boolean;
  title: string;
  description: string;
  document: DiagramDocument;
  summary: DiagramSemanticSummary;
  versions: DiagramVersionItem[];
  saved_by: string | null;
  saved_by_name: string;
  save_note: string;
  template_id?: string | null;
  author_role?: string | null;
  task_id?: string | null;
  created_at: string;
  warnings?: string[];
};
export type DiagramSummary = {
  diagram_id: string;
  series_id: string;
  space_id: string;
  space_name: string;
  version: number;
  version_count: number;
  title: string;
  description: string;
  node_count: number;
  edge_count: number;
  element_count: number;
  saved_by: string | null;
  saved_by_name: string;
  author_role?: string | null;
  template_id?: string | null;
  created_at: string;
};
export type DiagramTemplate = {
  template_id: string;
  title: string;
  description: string;
  category: string;
  node_count: number;
  edge_count: number;
  document: DiagramDocument;
};
export type SaveDiagramVersionPayload = {
  document?: DiagramDocument;
  elements?: ExcalidrawElementLike[];
  app_state?: Record<string, unknown>;
  title?: string;
  description?: string;
  note?: string;
  post_message?: boolean;
  base_version?: number;
  overwrite_newer?: boolean;
  restore_version?: boolean;
  sender_client_id?: string;
};
export type DiagramVersionConflict = {
  code: "newer_version";
  message: string;
  version?: number;
  saved_by?: string;
  saved_at?: string;
  diagram_id?: string;
  opaque?: boolean;
};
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
  | {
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
    }
  | { type: "diagram_collaborators"; series_id: string; collaborators: DiagramCollaboratorWire[] }
  | {
      type: "diagram_cursor";
      series_id: string;
      sender_client_id?: string;
      collaborator: DiagramCollaboratorWire;
    }
  | {
      type: "diagram_elements";
      series_id: string;
      seq?: number;
      sender_client_id?: string;
      actor?: string;
      actor_name?: string;
      elements: ExcalidrawElementLike[];
      dirty?: boolean;
    }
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
export type SelectedDiagramElement = { id: string; type: string; label?: string };

export function parseDiagramVersionConflict(err: unknown): DiagramVersionConflict | null {
  if (!(err instanceof ApiError) || err.status !== 409 || !err.detail || typeof err.detail !== "object")
    return null;
  const d = err.detail as Record<string, unknown>;
  if (d.code !== "newer_version") return null;
  const version = d.version != null ? Number(d.version) : NaN;
  const hasVisibleVersion = Number.isFinite(version) && version >= 1;
  const savedBy = typeof d.saved_by === "string" ? d.saved_by : "";
  const savedAt = typeof d.saved_at === "string" ? d.saved_at : "";
  const message =
    typeof d.message === "string" && d.message.trim()
      ? d.message
      : hasVisibleVersion
        ? `${savedBy || "Someone"} saved version ${version} while you were editing.`
        : "This diagram was updated while you were editing.";
  const diagramId = typeof d.diagram_id === "string" && d.diagram_id ? d.diagram_id : undefined;
  return {
    code: "newer_version",
    message,
    ...(hasVisibleVersion ? { version, saved_by: savedBy, saved_at: savedAt } : { opaque: true }),
    ...(diagramId ? { diagram_id: diagramId } : {}),
  };
}

export const isDiagramArtifact = (a?: Partial<Artifact> | null): boolean =>
  Boolean(a && (a.kind === "diagram" || a.render_mode === "diagram"));

export function navigateToDiagram(diagramId: string): void {
  const url = `/diagrams/${enc(diagramId)}`;
  if (window.location.pathname !== url) window.history.pushState(null, "", url);
  window.dispatchEvent(new PopStateEvent("popstate"));
}

export function mergeExcalidrawElements(
  base: readonly ExcalidrawElementLike[],
  incoming: readonly ExcalidrawElementLike[],
): ExcalidrawElementLike[] {
  const out = base.map((e) => ({ ...e }));
  const idxById = new Map(out.map((e, i) => [e.id, i]));
  for (const el of incoming) {
    if (!el || typeof el.id !== "string") continue;
    const pos = idxById.get(el.id);
    if (pos === undefined) {
      idxById.set(el.id, out.length);
      out.push({ ...el });
    } else {
      const cur = out[pos]!;
      const curV = Number(cur.version ?? 1),
        incV = Number(el.version ?? 1);
      if (incV > curV || (incV === curV && Number(el.versionNonce ?? 0) < Number(cur.versionNonce ?? 0))) {
        out[pos] = { ...el };
      }
    }
  }
  return out;
}

export function liveDiagram(
  diagramId: string,
  onEvent: (msg: DiagramLiveMessage) => void,
): DiagramLiveHandle {
  let activeDiagramId = diagramId;
  const stream = openWsStream(() => `/api/diagrams/${enc(activeDiagramId)}/live`, {
    retryMs: 1000,
    backoffFactor: 1.6,
    maxRetryMs: 10_000,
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

export function summarizeSelectedElements(
  elements: readonly ExcalidrawElementLike[],
  selectedIds: Record<string, boolean> | undefined | null,
): SelectedDiagramElement[] {
  if (!selectedIds) return [];
  const selectedSet = new Set(
    Object.entries(selectedIds)
      .filter(([, on]) => Boolean(on))
      .map(([id]) => id),
  );
  if (selectedSet.size === 0) return [];
  const byId = new Map(elements.filter((el) => !el.isDeleted).map((el) => [el.id, el]));
  const out: SelectedDiagramElement[] = [];
  for (const el of elements) {
    if (el.isDeleted || !selectedSet.has(el.id)) continue;
    const containerId = typeof el.containerId === "string" ? el.containerId : null;
    if (el.type === "text" && containerId && selectedSet.has(containerId)) continue;
    let rawLabel = el.type === "text" && typeof el.text === "string" ? el.text : "";
    if (!rawLabel && Array.isArray(el.boundElements)) {
      for (const b of el.boundElements) {
        if (b && typeof b === "object" && (b as { type?: unknown }).type === "text") {
          const textId = (b as { id?: unknown }).id;
          const textEl = typeof textId === "string" ? byId.get(textId) : undefined;
          if (textEl && typeof textEl.text === "string" && textEl.text.trim()) {
            rawLabel = textEl.text;
            break;
          }
        }
      }
    }
    const clean = rawLabel.replace(/\s+/g, " ").trim().slice(0, 96);
    out.push({ id: el.id, type: String(el.type || "element"), ...(clean ? { label: clean } : {}) });
  }
  return out;
}

export const triggerBlobDownload = (blob: Blob, filename: string) => downloadBlob(blob, filename);

export const diagramsApi = {
  templates: () => req<DiagramTemplate[]>("GET", "/api/diagrams/templates"),
  listAll: (q = "") => req<DiagramSummary[]>("GET", `/api/diagrams${qs({ q: q.trim() })}`),
  listForSpace: (spaceId: string, q = "") =>
    req<DiagramSummary[]>("GET", `/api/spaces/${enc(spaceId)}/diagrams${qs({ q: q.trim() })}`),
  create: (
    spaceId: string,
    body: {
      template_id?: string;
      title?: string;
      description?: string;
      document?: DiagramDocument;
      post_message?: boolean;
    },
  ) => req<DiagramDetail>("POST", `/api/spaces/${enc(spaceId)}/diagrams`, body),
  get: (diagramId: string) => req<DiagramDetail>("GET", `/api/diagrams/${enc(diagramId)}`),
  saveVersion: (diagramId: string, body: SaveDiagramVersionPayload) =>
    req<DiagramDetail>("POST", `/api/diagrams/${enc(diagramId)}/versions`, body),
};
