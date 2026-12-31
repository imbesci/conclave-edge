import type {
  ScenarioDocument,
  ScenarioResultItem,
  ScenarioHeadline,
  FormulaWorkingItem,
  WorkingRow,
} from "@/lib/calculators/scenario-types";
import type { Values } from "@/lib/calculators/engine/engine-types";

export type CalculatorScope = "personal" | "space" | "group" | "division" | "global";
export type PromotionScope = "space" | "group" | "division" | "global";
export type CalculatorTestExpect = { value: number | boolean; tolerance?: number };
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
type TestSuiteSummary = {
  total: number;
  passed: number;
  failed: number;
  all_passed: boolean;
  cases: { name: string; passed: boolean; checks: CalculatorTestCheckResult[] }[];
};
export type CalculatorTestResults = TestSuiteSummary & {
  existing_target_test_results?: TestSuiteSummary & { incompatible?: boolean; error?: string };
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
  tables_changed_detail?: {
    name: string;
    before?: Record<string, unknown> | null;
    after?: Record<string, unknown> | null;
  }[];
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
  desired_required_for?: string[];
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
  working?: FormulaWorkingItem[];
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
  required_for?: string[];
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
export type CalculatorTargetsResponse = {
  agents_enabled: boolean;
  user_authoring_enabled: boolean;
  divisions: { division_id: string; name: string }[];
  groups: { group_id: string; display_name: string }[];
};
export type LibraryListResponse = CalculatorTargetsResponse & { calculators: LibraryCalculatorSummary[] };
export type CalculatorValidateResult = {
  valid: boolean;
  problems: string[];
  warnings: string[];
  document?: ScenarioDocument;
  order?: string[][];
  per_period?: string[];
  results?: ScenarioResultItem[];
  headline?: ScenarioHeadline[];
  working?: FormulaWorkingItem[];
  test_results?: CalculatorTestResults;
};
