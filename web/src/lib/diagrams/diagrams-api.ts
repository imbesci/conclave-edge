import type { Artifact } from "@/lib/api";
import type {
  DiagramDetail,
  DiagramDocument,
  DiagramSummary,
  DiagramTemplate,
  DiagramVersionConflict,
  SaveDiagramVersionPayload,
} from "@/lib/diagrams/diagram-types";
import { downloadBlob } from "../http/downloads";
import { ApiError, enc, qs, req } from "../http/request";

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
