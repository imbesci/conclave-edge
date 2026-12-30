import { createContext, useContext, type ReactNode } from "react";

import { req } from "./api";
import type { AppRoute } from "./router";

export type PrivateRoomPolicy = "acting_user" | "intersection";

export type FeatureTargetKind = "owner" | "role" | "permission" | "group" | "user";

export type FeatureTarget = {
  kind: FeatureTargetKind;
  id?: string;
  label?: string;
};

export type FeatureApprovalPolicy = {
  enable_stages: FeatureTarget[];
  disable_requires_approval: boolean;
  allow_owner_self_approve: boolean;
  reminder_hours: number;
  ttl_hours: number;
};

export type FeatureRule = {
  rule_id: string;
  feature_key: string;
  scope_kind: "global" | "division" | "space" | "group" | "user";
  scope_id: string;
  effect: "allow" | "deny";
  expires_at?: string | null;
  request_id?: string | null;
  created_by: string;
  created_at: string;
};

export type FeatureFlagItem = {
  feature_key: string;
  parent_key: string | null;
  category: string;
  display_name: string;
  description: string;
  default_enabled: boolean;
  kill_switched: boolean;
  kill_reason: string;
  killed_by: string | null;
  killed_at: string | null;
  private_room_policy: PrivateRoomPolicy | null;
  owners: FeatureTarget[];
  approval_policy: FeatureApprovalPolicy;
  version: number;
  updated_by: string;
  updated_at: string;
  tool_patterns: string[];
  effective_for_viewer: boolean;
  is_owner: boolean;
  can_kill: boolean;
  rules: FeatureRule[];
};

export type FeatureRequestStage = {
  stage: number;
  kind: FeatureTargetKind;
  id?: string;
  label?: string;
  status: "pending" | "approved" | "declined";
  decided_by?: string | null;
  decided_at?: string | null;
  reason?: string | null;
};

export type FeatureChangeRequest = {
  request_id: string;
  feature_key: string;
  feature_name?: string;
  feature_category?: string;
  action: "enable" | "disable" | "lift_kill" | "set_rule" | "remove_rule";
  desired_state: Record<string, any>;
  reason: string;
  requested_by: string;
  requested_by_name?: string | null;
  stages: FeatureRequestStage[];
  current_stage: number;
  status: "pending" | "approved" | "scheduled" | "applied" | "declined" | "expired" | "cancelled";
  scheduled_for?: string | null;
  expires_at?: string | null;
  applied_at?: string | null;
  reverted_at?: string | null;
  decision_reason?: string | null;
  created_at: string;
  can_decide?: boolean;
  why_not?: string;
};

export type FeatureCatalogResponse = {
  settings: {
    private_room_policy: PrivateRoomPolicy;
    updated_by: string;
    updated_at: string | null;
  };
  can_govern: boolean;
  can_kill_any: boolean;
  features: FeatureFlagItem[];
  requests: FeatureChangeRequest[];
  roles: { role_id: string; name: string; built_in: boolean }[];
  groups: { group_id: string; display_name: string }[];
};

export type FeatureFlagMap = Record<string, boolean>;

const enc = encodeURIComponent;

export const featureFlagsApi = {
  effective: (spaceId?: string) =>
    req<{
      features: FeatureFlagMap;
      scoped_pilots?: string[];
      version: number;
      private_room_policy: PrivateRoomPolicy;
    }>(
      "GET",
      `/api/features${spaceId ? `?space_id=${enc(spaceId)}` : ""}`,
    ),
  catalog: () => req<FeatureCatalogResponse>("GET", "/api/features/catalog"),
  updateSettings: (private_room_policy: PrivateRoomPolicy) =>
    req("PUT", "/api/features/settings", { private_room_policy }),
  updateGovernance: (
    featureKey: string,
    body: {
      owners?: FeatureTarget[];
      approval_policy?: FeatureApprovalPolicy;
      private_room_policy?: PrivateRoomPolicy | "inherit";
    },
  ) => req<FeatureFlagItem>("PUT", `/api/features/${enc(featureKey)}/governance`, body),
  kill: (featureKey: string, killed: boolean, reason = "") =>
    req<{ applied: boolean; feature?: FeatureFlagItem; request?: FeatureChangeRequest }>(
      "POST",
      `/api/features/${enc(featureKey)}/kill`,
      { killed, reason },
    ),
  pendingCount: () => req<{ count: number }>("GET", "/api/feature-requests/count"),
  requests: (opts?: { status?: string; actionable_only?: boolean }) => {
    const q = new URLSearchParams();
    if (opts?.status) q.set("status", opts.status);
    if (opts?.actionable_only) q.set("actionable_only", "true");
    const qs = q.toString();
    return req<FeatureChangeRequest[]>("GET", `/api/feature-requests${qs ? `?${qs}` : ""}`);
  },
  createRequest: (body: {
    feature_key: string;
    action: "enable" | "disable" | "lift_kill" | "set_rule" | "remove_rule";
    scope_kind?: "global" | "division" | "space" | "group" | "user";
    scope_id?: string;
    effect?: "allow" | "deny";
    reason?: string;
    scheduled_for?: string;
    expires_at?: string;
  }) =>
    req<{ applied: boolean; request: FeatureChangeRequest }>(
      "POST",
      "/api/feature-requests",
      body,
    ),
  decideRequest: (requestId: string, allow: boolean, reason = "") =>
    req<{ applied: boolean; request: FeatureChangeRequest }>(
      "POST",
      `/api/feature-requests/${enc(requestId)}/decide`,
      { allow, reason },
    ),
  cancelRequest: (requestId: string, reason = "") =>
    req<FeatureChangeRequest>("POST", `/api/feature-requests/${enc(requestId)}/cancel`, { reason }),
};

// ------------------------------------------------------------------ React context & gates

/** Default-open map when a key isn't present yet, as nearly every feature is on by default. */
export const FeaturesContext = createContext<FeatureFlagMap>({});

export function FeaturesProvider({
  features,
  children,
}: {
  features: FeatureFlagMap;
  children: ReactNode;
}) {
  return <FeaturesContext value={features}>{children}</FeaturesContext>;
}

export function useFeatures(): FeatureFlagMap {
  return useContext(FeaturesContext);
}

/** True unless the server explicitly resolved this feature flag to false. */
export function useFeature(flag: string | undefined): boolean {
  const map = useContext(FeaturesContext);
  if (!flag) return true;
  return map[flag] !== false;
}

/**
 * Whether agents' answers are checked claim by claim. This one is off until somebody turns it on, so it also stays off while
 * the flags are still loading.
 */
export function useAnswerChecks(): boolean {
  const map = useContext(FeaturesContext);
  return map["verification"] !== false && map["verification.answers"] === true;
}

export function useAnyFeature(...flags: string[]): boolean {
  const map = useContext(FeaturesContext);
  return flags.some((f) => map[f] !== false);
}

/** Completely hides children when `flag` is disabled. */
export function FeatureGate({
  flag,
  children,
}: {
  flag: string;
  children: ReactNode;
}) {
  return useFeature(flag) ? <>{children}</> : null;
}

/** Returns the gating feature key for a top-level route, or null if it's always-on baseline. */
export function featureForRoute(route: AppRoute): string | null {
  switch (route.view) {
    case "grids":
    case "grid":
      return "data_rooms";
    case "scenarios":
    case "scenario":
    case "calculator-builder":
      return "calculators";
    case "diagrams":
    case "diagram":
      return "diagrams";
    case "memories":
      return "memory";
    case "digest":
      return "digest";
    case "board":
      return "board";
    case "pages":
    case "page":
      return "pages";
    case "notifications":
      return route.tab === "brief" ? "digest" : null;
    case "workflows":
      return "workflows";
    case "monitors":
      return "monitors";
    case "skills":
      return "skills";
    case "connect-files":
      return "external_file_sources";
    case "connect-chat":
      return "microsoft_teams";
    default:
      return null;
  }
}
