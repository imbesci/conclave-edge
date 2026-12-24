import { ApiError, authHeaders, req, type Artifact, type EvidenceRef } from "./api";
import type {
  EngineDoc,
  Format,
  InputType,
  InputValue,
  Rule,
  ScenarioFormula,
  ScenarioInput,
  ScenarioOutput,
  ScenarioTable,
  Values,
} from "./scenario-engine";

export type ScenarioHeadline = {
  label: string;
  text: string;
  tone: "" | "good" | "bad";
};

export type ScenarioInputDoc = ScenarioInput & {
  group?: string;
  note?: string;
  source?: EvidenceRef;
  set_by?: { id?: string; name?: string };
};

export type ScenarioTableDoc = ScenarioTable & {
  key_label?: string;
  note?: string;
  source?: EvidenceRef;
};

export type ScenarioFormulaDoc = ScenarioFormula & {
  note?: string;
};

export type ScenarioOutputDoc = ScenarioOutput & {
  note?: string;
};

export type ScenarioChartDoc = {
  title: string;
  type: "line" | "bar";
  over: string;
  show: string[];
};

export type ScenarioCaseDoc = {
  name: string;
  values: Values;
  note?: string;
  by?: { id?: string; name?: string };
};

export type ScenarioDocument = Omit<EngineDoc, "inputs" | "tables" | "formulas" | "outputs"> & {
  format?: number;
  title: string;
  description?: string;
  inputs: ScenarioInputDoc[];
  tables?: ScenarioTableDoc[];
  formulas: ScenarioFormulaDoc[];
  outputs: ScenarioOutputDoc[];
  charts?: ScenarioChartDoc[];
  cases?: ScenarioCaseDoc[];
};

export type WorkingPart = string | { name: string };

export type WorkingRow = {
  name: string;
  label: string;
  per_period: boolean;
  parts: WorkingPart[];
  plain: string;
  format: Format;
  unit?: string;
  note?: string;
};

export type ScenarioVersionItem = {
  scenario_id: string;
  series_id: string;
  version: number;
  parent_scenario_id: string | null;
  title: string;
  saved_by: string | null;
  saved_by_name: string;
  save_note: string;
  author_role?: string | null;
  headline: ScenarioHeadline[];
  created_at: string;
};

export type ScenarioResultItem = {
  name: string;
  label: string;
  value: number | boolean | null;
  text: string;
  tone: "" | "good" | "bad";
  reason?: string;
};

export type ScenarioDetail = {
  scenario_id: string;
  artifact_id: string;
  series_id: string;
  version: number;
  parent_scenario_id: string | null;
  latest_scenario_id: string;
  space_id: string;
  space_name: string;
  archived?: boolean;
  can_edit?: boolean;
  can_save_export?: boolean;
  export_save_reason?: string;
  title: string;
  description: string;
  document: ScenarioDocument;
  order: string[][];
  per_period: string[];
  results: ScenarioResultItem[];
  headline: ScenarioHeadline[];
  working: WorkingRow[];
  period_rows: { name: string; label: string; values: string[] }[];
  versions: ScenarioVersionItem[];
  saved_by: string | null;
  saved_by_name: string;
  save_note: string;
  template_id?: string | null;
  author_role?: string | null;
  task_id?: string | null;
  created_at: string;
  warnings?: string[];
};

export type ScenarioSummary = {
  scenario_id: string;
  series_id: string;
  space_id: string;
  space_name: string;
  version: number;
  version_count: number;
  title: string;
  description: string;
  headline: ScenarioHeadline[];
  inputs_count: number;
  outputs_count: number;
  cases_count: number;
  has_sensitivity: boolean;
  has_periods: boolean;
  saved_by: string | null;
  saved_by_name: string;
  author_role?: string | null;
  template_id?: string | null;
  created_at: string;
};

export type ScenarioTemplate = {
  template_id: string;
  title: string;
  description: string;
  category: string;
  summary: string;
  headline: ScenarioHeadline[];
  inputs_count: number;
  outputs_count: number;
  has_periods: boolean;
  has_sensitivity: boolean;
  document: ScenarioDocument;
};

export type ExportExcelResult = {
  filename: string;
  saved: boolean;
  savedArtifactId: string | null;
  saveReason: string;
};

export type SaveScenarioVersionPayload = {
  document?: ScenarioDocument;
  title?: string;
  description?: string;
  defaults?: Values;
  cases?: ScenarioCaseDoc[];
  note?: string;
  post_message?: boolean;
  base_version?: number;
  overwrite_newer?: boolean;
};

export type ScenarioVersionConflict = {
  code: "newer_version";
  message: string;
  version: number;
  saved_by: string;
  saved_at: string;
  scenario_id?: string;
};

export function parseScenarioVersionConflict(err: unknown): ScenarioVersionConflict | null {
  if (!(err instanceof ApiError) || err.status !== 409 || !err.detail || typeof err.detail !== "object") {
    return null;
  }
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

async function parseError(r: Response): Promise<ApiError> {
  let message = r.statusText || "Request failed";
  let rawDetail: unknown;
  try {
    const d = await r.json();
    rawDetail = d.detail;
    if (typeof d.detail === "string") message = d.detail;
    else if (Array.isArray(d.detail) && d.detail[0]?.msg) message = String(d.detail[0].msg);
    else if (d.detail?.reason) message = String(d.detail.reason);
    else if (d.detail) message = JSON.stringify(d.detail);
  } catch {
    /* keep statusText */
  }
  return new ApiError(r.status, message, rawDetail);
}

export type { Format, InputType, InputValue, Rule, Values };

export function isScenarioArtifact(a?: Partial<Artifact> | null): boolean {
  if (!a) return false;
  return a.kind === "scenario" || a.render_mode === "scenario";
}

export function navigateToScenario(scenarioId: string): void {
  const url = `/scenarios/${encodeURIComponent(scenarioId)}`;
  if (window.location.pathname !== url) {
    window.history.pushState(null, "", url);
  }
  window.dispatchEvent(new PopStateEvent("popstate"));
}

export const scenariosApi = {
  templates: () => req<ScenarioTemplate[]>("GET", "/api/scenarios/templates"),
  listAll: (q = "") =>
    req<ScenarioSummary[]>(
      "GET",
      `/api/scenarios${q.trim() ? `?q=${encodeURIComponent(q.trim())}` : ""}`,
    ),
  listForSpace: (spaceId: string, q = "") =>
    req<ScenarioSummary[]>(
      "GET",
      `/api/spaces/${encodeURIComponent(spaceId)}/scenarios${q.trim() ? `?q=${encodeURIComponent(q.trim())}` : ""}`,
    ),
  create: (
    spaceId: string,
    body: { template_id?: string; title?: string; document?: ScenarioDocument; post_message?: boolean },
  ) =>
    req<ScenarioDetail>(
      "POST",
      `/api/spaces/${encodeURIComponent(spaceId)}/scenarios`,
      body,
    ),
  get: (scenarioId: string) =>
    req<ScenarioDetail>("GET", `/api/scenarios/${encodeURIComponent(scenarioId)}`),
  saveVersion: (
    scenarioId: string,
    body: SaveScenarioVersionPayload,
  ) =>
    req<ScenarioDetail>(
      "POST",
      `/api/scenarios/${encodeURIComponent(scenarioId)}/versions`,
      body,
    ),
  async exportExcel(
    scenarioId: string,
    body: { values?: Values; note?: string; post_message?: boolean } = {},
    save = true,
  ): Promise<ExportExcelResult> {
    const r = await fetch(
      `/api/scenarios/${encodeURIComponent(scenarioId)}/export-excel?save=${save ? "true" : "false"}`,
      {
        method: "POST",
        headers: { ...authHeaders(), "Content-Type": "application/json" },
        body: JSON.stringify(body),
      },
    );
    if (!r.ok) throw await parseError(r);
    const cd = r.headers.get("content-disposition") ?? "";
    const match = /filename="([^"]+)"/.exec(cd);
    const filename = match?.[1] ?? "calculator.xlsx";
    const savedArtifactId = r.headers.get("x-conclave-artifact-id");
    const saved = r.headers.get("x-conclave-saved") === "true" || Boolean(savedArtifactId);
    const saveReason = r.headers.get("x-conclave-save-reason") ?? "";
    const blob = await r.blob();
    const url = URL.createObjectURL(blob);
    const link = Object.assign(document.createElement("a"), { href: url, download: filename });
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
    return { filename, saved, savedArtifactId, saveReason };
  },
};
