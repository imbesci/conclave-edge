import type { EvidenceRef } from "@/lib/api";
import type {
  ScenarioInput,
  ScenarioTable,
  ScenarioFormula,
  ScenarioOutput,
  EngineDoc,
} from "@/lib/calculators/engine/engine-types";
import type { ExcelExportResult } from "../http/downloads";
import type { Values, Format } from "@/lib/calculators/engine/engine-types";

export type ScenarioHeadline = { label: string; text: string; tone: "" | "good" | "bad" };
export type ScenarioInputDoc = ScenarioInput & {
  group?: string;
  note?: string;
  source?: EvidenceRef;
  set_by?: { id?: string; name?: string };
  suggested?: { min?: number; max?: number };
};
export type ScenarioTableDoc = ScenarioTable & { key_label?: string; note?: string; source?: EvidenceRef };
export type ScenarioFormulaDoc = ScenarioFormula & { note?: string };
export type ScenarioOutputDoc = ScenarioOutput & { note?: string };
export type ScenarioChartDoc = { title: string; type: "line" | "bar"; over: string; show: string[] };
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
export type FormulaWorkingItem = {
  name: string;
  label: string;
  formula: string;
  per_period: boolean;
  plain: string;
  format: Format;
  unit?: string;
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
  can_remove?: boolean;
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
  can_remove?: boolean;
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
export type ExportExcelResult = ExcelExportResult;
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
