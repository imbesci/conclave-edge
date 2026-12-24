import { req, type Artifact, type EvidenceRef } from "./api";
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

export type ExportExcelResult = Artifact & {
  space_id: string;
  message_id?: string | null;
};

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
    body: {
      document?: ScenarioDocument;
      title?: string;
      description?: string;
      defaults?: Values;
      cases?: ScenarioCaseDoc[];
      note?: string;
      post_message?: boolean;
    },
  ) =>
    req<ScenarioDetail>(
      "POST",
      `/api/scenarios/${encodeURIComponent(scenarioId)}/versions`,
      body,
    ),
  exportExcel: (
    scenarioId: string,
    body: { values?: Values; note?: string; post_message?: boolean },
  ) =>
    req<ExportExcelResult>(
      "POST",
      `/api/scenarios/${encodeURIComponent(scenarioId)}/export-excel`,
      body,
    ),
};
