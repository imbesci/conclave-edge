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

// ---------------------------------------------------------------- Governed Calculator Library & Promotions

export type CalculatorScope = "personal" | "space" | "group" | "division" | "global";
export type PromotionScope = "space" | "group" | "division" | "global";

export type CalculatorTestExpect = {
  value: number | boolean;
  tolerance?: number;
};

export type CalculatorTestCase = {
  name: string;
  inputs: Values;
  expect: Record<string, CalculatorTestExpect>;
};

export type CalculatorTestCheckResult = {
  output: string;
  label: string;
  expected: number | boolean;
  tolerance?: number;
  actual: number | boolean | null;
  actual_text: string;
  passed: boolean;
  detail?: string;
};

export type CalculatorTestResults = {
  total: number;
  passed: number;
  failed: number;
  all_passed: boolean;
  cases: {
    name: string;
    passed: boolean;
    checks: CalculatorTestCheckResult[];
  }[];
  existing_target_test_results?: {
    total: number;
    passed: number;
    failed: number;
    all_passed: boolean;
    incompatible?: boolean;
    error?: string;
    cases: {
      name: string;
      passed: boolean;
      checks: CalculatorTestCheckResult[];
    }[];
  };
  dropped_target_tests?: string[];
};

export type PromotionStage = {
  stage: number;
  kind: "role" | "permission" | "group" | "user" | "room_peer";
  id?: string;
  label?: string;
  status: "pending" | "approved" | "declined";
  decided_by?: string | null;
  decided_at?: string | null;
  reason?: string | null;
};

export type CalculatorDiff = {
  is_new: boolean;
  inputs_added: string[];
  inputs_removed: string[];
  inputs_changed: string[];
  inputs_changed_detail?: { name: string; before: Record<string, unknown>; after: Record<string, unknown> }[];
  formulas_added: { name: string; formula: string }[];
  formulas_removed: { name: string; formula: string }[];
  formulas_changed: { name: string; before: string; after: string }[];
  outputs_added: string[];
  outputs_removed: string[];
  outputs_changed?: { name: string; before: Record<string, unknown>; after: Record<string, unknown> }[];
  tables_added?: string[];
  tables_removed?: string[];
  tables_changed: string[];
  tables_changed_detail?: { name: string; before?: Record<string, unknown> | null; after?: Record<string, unknown> | null }[];
  cases_changed?: string[];
  periods_changed: boolean;
  periods_before?: unknown;
  periods_after?: unknown;
  metadata_changed?: { field: string; before: unknown; after: unknown }[];
};

export type CalculatorPromotion = {
  request_id: string;
  request_kind: "publish" | "update" | "enable_discovery";
  source_calc_id: string;
  source_version: number;
  target_scope: PromotionScope;
  target_scope_label: string;
  target_space_id?: string | null;
  target_group_id?: string | null;
  target_division_id?: string | null;
  target_slug: string;
  target_calc_id?: string | null;
  desired_agent_discoverable: boolean;
  title: string;
  description: string;
  when_to_use: string;
  category: string;
  tags: string[];
  document_sha256: string;
  test_results: CalculatorTestResults;
  rationale: string;
  requested_by: string;
  requested_by_name?: string | null;
  workflow_id: string;
  stages: PromotionStage[];
  current_stage: number;
  status: "pending" | "approved" | "applied" | "declined" | "expired" | "cancelled";
  decision_reason?: string | null;
  applied_calc_id?: string | null;
  applied_version?: number | null;
  applied_at?: string | null;
  created_at: string;
  can_decide?: boolean;
  why_not?: string;
};

export type CalculatorPromotionDetail = CalculatorPromotion & {
  document_snapshot?: ScenarioDocument | null;
  test_cases_snapshot?: CalculatorTestCase[] | null;
  results?: ScenarioResultItem[];
  headline?: ScenarioHeadline[];
  working?: {
    name: string;
    label: string;
    formula: string;
    per_period: boolean;
    plain: string;
    format: Format;
    unit?: string;
  }[];
  diff?: CalculatorDiff;
};

export type LibraryCalculatorSummary = {
  calc_id: string;
  slug: string;
  scope: CalculatorScope;
  scope_label: string;
  owner_id?: string | null;
  space_id?: string | null;
  group_id?: string | null;
  division_id?: string | null;
  title: string;
  description: string;
  when_to_use: string;
  category: string;
  tags: string[];
  agent_discoverable: boolean;
  effectively_agent_discoverable: boolean;
  status: "active" | "deprecated" | "archived";
  active_version: number;
  is_builtin: boolean;
  headline: ScenarioHeadline[];
  inputs_count: number;
  formulas_count: number;
  outputs_count: number;
  test_cases_count: number;
  has_periods: boolean;
  has_sensitivity: boolean;
  can_manage: boolean;
  can_edit: boolean;
  can_promote: boolean;
  can_toggle_discoverable_directly: boolean;
  pending_promotion?: {
    request_id: string;
    target_scope: PromotionScope;
    target_slug: string;
    status: string;
    created_at: string;
  } | null;
  created_by: string;
  updated_by: string;
  created_at: string;
  updated_at: string;
};

export type LibraryCalculatorVersionItem = {
  calc_version_id: string;
  version: number;
  document_sha256: string;
  headline: ScenarioHeadline[];
  change_note: string;
  approved_request_id?: string | null;
  created_by: string;
  created_at: string;
};

export type LibraryCalculatorDetail = LibraryCalculatorSummary & {
  document: ScenarioDocument;
  document_sha256: string;
  order: string[][];
  per_period: string[];
  results: ScenarioResultItem[];
  working: (WorkingRow & { formula?: string })[];
  test_cases: CalculatorTestCase[];
  test_results: CalculatorTestResults;
  versions: LibraryCalculatorVersionItem[];
  promotions: CalculatorPromotion[];
  warnings?: string[];
};

export type LibraryListResponse = {
  calculators: LibraryCalculatorSummary[];
  agents_enabled: boolean;
  user_authoring_enabled: boolean;
  divisions: { division_id: string; name: string }[];
  groups: { group_id: string; display_name: string }[];
};

export type CalculatorValidateResult = {
  valid: boolean;
  problems: string[];
  warnings: string[];
  document?: ScenarioDocument;
  order?: string[][];
  per_period?: string[];
  results?: ScenarioResultItem[];
  headline?: ScenarioHeadline[];
  working?: {
    name: string;
    label: string;
    formula: string;
    per_period: boolean;
    plain: string;
    format: Format;
    unit?: string;
  }[];
  test_results?: CalculatorTestResults;
};

export type CalculatorTargetsResponse = {
  agents_enabled: boolean;
  user_authoring_enabled: boolean;
  divisions: { division_id: string; name: string }[];
  groups: { group_id: string; display_name: string }[];
};

export const calculatorLibraryApi = {
  list: (opts?: { scope?: string; q?: string; agent_discoverable?: boolean }) => {
    const sp = new URLSearchParams();
    if (opts?.scope && opts.scope !== "all") sp.set("scope", opts.scope);
    if (opts?.q?.trim()) sp.set("q", opts.q.trim());
    if (opts?.agent_discoverable !== undefined) {
      sp.set("agent_discoverable", opts.agent_discoverable ? "true" : "false");
    }
    const qs = sp.toString();
    return req<LibraryListResponse>("GET", `/api/calculators${qs ? `?${qs}` : ""}`);
  },
  targets: () => req<CalculatorTargetsResponse>("GET", "/api/calculators/targets"),
  get: (calcId: string) =>
    req<LibraryCalculatorDetail>("GET", `/api/calculators/${encodeURIComponent(calcId)}`),
  validate: (document: ScenarioDocument, testCases: CalculatorTestCase[] = []) =>
    req<CalculatorValidateResult>("POST", "/api/calculators/validate", {
      document,
      test_cases: testCases,
    }),
  create: (body: {
    slug?: string;
    title?: string;
    description?: string;
    when_to_use?: string;
    category?: string;
    tags?: string[];
    document?: ScenarioDocument;
    from_calc_id?: string;
    from_scenario_id?: string;
    test_cases?: CalculatorTestCase[];
    change_note?: string;
    agent_discoverable?: boolean;
  }) => req<LibraryCalculatorDetail>("POST", "/api/calculators", body),
  patch: (
    calcId: string,
    body: {
      slug?: string;
      title?: string;
      description?: string;
      when_to_use?: string;
      category?: string;
      tags?: string[];
      agent_discoverable?: boolean;
      status?: "active" | "deprecated" | "archived";
    },
  ) => req<LibraryCalculatorDetail>("PATCH", `/api/calculators/${encodeURIComponent(calcId)}`, body),
  saveVersion: (
    calcId: string,
    body: {
      document: ScenarioDocument;
      test_cases?: CalculatorTestCase[];
      change_note?: string;
      slug?: string;
      when_to_use?: string;
      category?: string;
      tags?: string[];
      agent_discoverable?: boolean;
    },
  ) =>
    req<LibraryCalculatorDetail>(
      "POST",
      `/api/calculators/${encodeURIComponent(calcId)}/versions`,
      body,
    ),
  archive: (calcId: string) =>
    req<{ archived: boolean; calc_id: string }>(
      "DELETE",
      `/api/calculators/${encodeURIComponent(calcId)}`,
    ),
  instantiate: (calcId: string, body: { space_id: string; title?: string; post_message?: boolean }) =>
    req<ScenarioDetail>("POST", `/api/calculators/${encodeURIComponent(calcId)}/instantiate`, body),
  promote: (
    calcId: string,
    body: {
      request_kind?: "publish" | "update" | "enable_discovery";
      target_scope: PromotionScope;
      target_space_id?: string;
      target_group_id?: string;
      target_division_id?: string;
      target_slug?: string;
      target_calc_id?: string;
      desired_agent_discoverable?: boolean;
      when_to_use?: string;
      category?: string;
      tags?: string[];
      rationale?: string;
    },
  ) =>
    req<{ applied: boolean; needs_workflow?: boolean; request: CalculatorPromotionDetail; workflow_warning?: string }>(
      "POST",
      `/api/calculators/${encodeURIComponent(calcId)}/promotions`,
      body,
    ),
  listPromotions: (status?: string) =>
    req<CalculatorPromotion[]>(
      "GET",
      `/api/calculator-promotions${status ? `?status=${encodeURIComponent(status)}` : ""}`,
    ),
  getPromotion: (requestId: string) =>
    req<CalculatorPromotionDetail>("GET", `/api/calculator-promotions/${encodeURIComponent(requestId)}`),
  decidePromotion: (requestId: string, allow: boolean, reason = "", reviewedSha256?: string) =>
    req<{ applied: boolean; request: CalculatorPromotion }>(
      "POST",
      `/api/calculator-promotions/${encodeURIComponent(requestId)}/decide`,
      { allow, reason, ...(reviewedSha256 ? { reviewed_sha256: reviewedSha256 } : {}) },
    ),
  cancelPromotion: (requestId: string, reason = "") =>
    req<{ request: CalculatorPromotion }>(
      "POST",
      `/api/calculator-promotions/${encodeURIComponent(requestId)}/cancel`,
      { reason },
    ),
  pendingPromotionCount: () => req<{ count: number }>("GET", "/api/calculator-promotions/count"),
};
