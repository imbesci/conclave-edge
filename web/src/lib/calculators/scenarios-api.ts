import type { Artifact } from "@/lib/api";
import type {
  ScenarioVersionConflict,
  ScenarioTemplate,
  ScenarioSummary,
  ScenarioDocument,
  ScenarioDetail,
  SaveScenarioVersionPayload,
  ExportExcelResult,
} from "@/lib/calculators/scenario-types";
import { exportExcelFile } from "../http/downloads";
import { ApiError, enc, req, qs } from "../http/request";
import type { Values } from "@/lib/calculators/engine/engine-types";

export function parseScenarioVersionConflict(err: unknown): ScenarioVersionConflict | null {
  if (!(err instanceof ApiError) || err.status !== 409 || !err.detail || typeof err.detail !== "object")
    return null;
  const d = err.detail as Record<string, unknown>;
  if (d.code !== "newer_version") return null;
  const version = typeof d.version === "number" && Number.isFinite(d.version) ? d.version : Number(d.version);
  if (!Number.isFinite(version) || version < 1) return null;
  const savedBy = typeof d.saved_by === "string" ? d.saved_by : "";
  const savedAt = typeof d.saved_at === "string" ? d.saved_at : "";
  const message =
    typeof d.message === "string" && d.message.trim()
      ? d.message
      : `${savedBy || "Someone"} saved version ${version} while you were editing.`;
  const scenarioId = typeof d.scenario_id === "string" && d.scenario_id ? d.scenario_id : undefined;
  return {
    code: "newer_version",
    message,
    version,
    saved_by: savedBy,
    saved_at: savedAt,
    ...(scenarioId ? { scenario_id: scenarioId } : {}),
  };
}

export const isScenarioArtifact = (a?: Partial<Artifact> | null): boolean =>
  Boolean(a && (a.kind === "scenario" || a.render_mode === "scenario"));

export function navigateToScenario(scenarioId: string): void {
  const url = `/scenarios/${enc(scenarioId)}`;
  if (window.location.pathname !== url) window.history.pushState(null, "", url);
  window.dispatchEvent(new PopStateEvent("popstate"));
}

export const scenariosApi = {
  templates: () => req<ScenarioTemplate[]>("GET", "/api/scenarios/templates"),
  listAll: (q = "") => req<ScenarioSummary[]>("GET", `/api/scenarios${qs({ q: q.trim() })}`),
  listForSpace: (spaceId: string, q = "") =>
    req<ScenarioSummary[]>("GET", `/api/spaces/${enc(spaceId)}/scenarios${qs({ q: q.trim() })}`),
  create: (
    spaceId: string,
    body: { template_id?: string; title?: string; document?: ScenarioDocument; post_message?: boolean },
  ) => req<ScenarioDetail>("POST", `/api/spaces/${enc(spaceId)}/scenarios`, body),
  get: (scenarioId: string) => req<ScenarioDetail>("GET", `/api/scenarios/${enc(scenarioId)}`),
  remove: (scenarioId: string) =>
    req<{ removed: boolean; scenario_id: string; series_id: string; versions_removed: number }>(
      "DELETE",
      `/api/scenarios/${enc(scenarioId)}`,
    ),
  saveVersion: (scenarioId: string, body: SaveScenarioVersionPayload) =>
    req<ScenarioDetail>("POST", `/api/scenarios/${enc(scenarioId)}/versions`, body),
  exportExcel: (
    scenarioId: string,
    body: { values?: Values; note?: string; post_message?: boolean } = {},
    save = true,
  ): Promise<ExportExcelResult> =>
    exportExcelFile(
      `/api/scenarios/${enc(scenarioId)}/export-excel?save=${save ? "true" : "false"}`,
      "calculator.xlsx",
      body,
    ),
};
