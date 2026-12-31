import type {
  LibraryListResponse,
  CalculatorTargetsResponse,
  LibraryCalculatorDetail,
  CalculatorTestCase,
  CalculatorValidateResult,
  PromotionScope,
  CalculatorPromotionDetail,
  CalculatorPromotion,
} from "@/lib/calculators/library-types";
import type { ScenarioDocument, ScenarioDetail } from "@/lib/calculators/scenario-types";
import { req, qs, enc } from "../http/request";

export const calculatorLibraryApi = {
  list: (opts?: { scope?: string; q?: string; agent_discoverable?: boolean }) =>
    req<LibraryListResponse>(
      "GET",
      `/api/calculators${qs({
        scope: opts?.scope && opts.scope !== "all" ? opts.scope : undefined,
        q: opts?.q?.trim(),
        agent_discoverable: opts?.agent_discoverable,
      })}`,
    ),
  targets: () => req<CalculatorTargetsResponse>("GET", "/api/calculators/targets"),
  get: (calcId: string) => req<LibraryCalculatorDetail>("GET", `/api/calculators/${enc(calcId)}`),
  validate: (document: ScenarioDocument, testCases: CalculatorTestCase[] = []) =>
    req<CalculatorValidateResult>("POST", "/api/calculators/validate", { document, test_cases: testCases }),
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
      required_for?: string[];
      status?: "active" | "deprecated" | "archived";
    },
  ) => req<LibraryCalculatorDetail>("PATCH", `/api/calculators/${enc(calcId)}`, body),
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
  ) => req<LibraryCalculatorDetail>("POST", `/api/calculators/${enc(calcId)}/versions`, body),
  archive: (calcId: string) =>
    req<{ archived: boolean; calc_id: string }>("DELETE", `/api/calculators/${enc(calcId)}`),
  instantiate: (calcId: string, body: { space_id: string; title?: string; post_message?: boolean }) =>
    req<ScenarioDetail>("POST", `/api/calculators/${enc(calcId)}/instantiate`, body),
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
      desired_required_for?: string[];
      when_to_use?: string;
      category?: string;
      tags?: string[];
      rationale?: string;
    },
  ) =>
    req<{ applied: boolean; request: CalculatorPromotionDetail }>(
      "POST",
      `/api/calculators/${enc(calcId)}/promotions`,
      body,
    ),
  listPromotions: (status?: string) =>
    req<CalculatorPromotion[]>("GET", `/api/calculator-promotions${qs({ status })}`),
  getPromotion: (requestId: string) =>
    req<CalculatorPromotionDetail>("GET", `/api/calculator-promotions/${enc(requestId)}`),
  decidePromotion: (requestId: string, allow: boolean, reason = "", reviewedSha256?: string) =>
    req<{ applied: boolean; request: CalculatorPromotion }>(
      "POST",
      `/api/calculator-promotions/${enc(requestId)}/decide`,
      { allow, reason, ...(reviewedSha256 ? { reviewed_sha256: reviewedSha256 } : {}) },
    ),
  cancelPromotion: (requestId: string, reason = "") =>
    req<{ request: CalculatorPromotion }>("POST", `/api/calculator-promotions/${enc(requestId)}/cancel`, {
      reason,
    }),
  pendingPromotionCount: () => req<{ count: number }>("GET", "/api/calculator-promotions/count"),
};
