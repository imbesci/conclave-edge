import { ApiError, authHeaders, downloadBlob, enc, qs, req, type Person } from "./api";

/** What a person may do. The full list, with names, comes from the server (`rolesApi.all().catalog`). */
export type Permission =
  | "roles.manage" | "divisions.manage" | "divisions.settings" | "spaces.manage" | "content.moderate"
  | "channels.manage" | "policies.division" | "policies.platform" | "policies.compliance"
  | "approvals.division" | "approvals.compliance" | "automations.manage" | "skills.manage"
  | "slide_packs.manage"
  | "models.manage" | "keys.manage" | "connectors.manage" | "notifications.manage" | "features.govern"
  | "safety.pause" | "runs.manage" | "spend.view" | "spend.manage" | "audit.view" | "oversight.read"
  | "barriers.manage" | "sharing.relax" | "rooms.hold";

/** Everywhere this person holds `permission`: "*" is the whole firm, the rest are divisions. */
export const scopesOf = (me: Person | null | undefined, permission: Permission): string[] =>
  me?.permissions?.find((p) => p.permission === permission)?.scopes ?? [];

/** Whether this person holds any of these for the whole firm. */
export const can = (me: Person | null | undefined, ...permissions: Permission[]): boolean =>
  permissions.some((p) => scopesOf(me, p).includes("*"));

/** The same, for the firm or at least one division. */
export const canSomewhere = (me: Person | null | undefined, ...permissions: Permission[]): boolean =>
  permissions.some((p) => scopesOf(me, p).length > 0);

/** The divisions this person holds any of these in, without having them for the whole firm. */
export const divisionsWith = (me: Person | null | undefined, ...permissions: Permission[]): string[] =>
  [...new Set(permissions.flatMap((p) => scopesOf(me, p)))].filter((s) => s !== "*");

/** The divisions out of `all` this person holds any of these in: every one when they hold it for the firm. */
export const divisionsFrom = (all: { division_id: string }[], me: Person | null | undefined, ...permissions: Permission[]): string[] =>
  can(me, ...permissions) ? all.map((d) => d.division_id) : divisionsWith(me, ...permissions);

/** Whoever looks after part of the platform, or oversees it, sees how it is set up. The edge keeps the same list. */
export const seesPlatform = (me: Person | null | undefined) =>
  can(
    me,
    "models.manage", "keys.manage", "connectors.manage", "notifications.manage", "safety.pause",
    "policies.platform", "policies.compliance", "barriers.manage", "sharing.relax", "audit.view", "oversight.read",
  );

/** Which parts of Admin open for this person. Nobody is offered an Admin page with nothing on it. */
export function adminParts(me: Person | null | undefined) {
  const platform = seesPlatform(me);
  return {
    roles: can(me, "roles.manage", "divisions.manage"),
    divisions: canSomewhere(me, "divisions.manage", "divisions.settings", "spaces.manage"),
    approvals: canSomewhere(me, "policies.division", "policies.platform", "policies.compliance"),
    playbooks: canSomewhere(me, "automations.manage", "audit.view"),
    connectors: platform,
    bridges: canSomewhere(me, "channels.manage") || platform,
    platform,
    features: can(me, "features.govern", "safety.pause") || platform,
    quality: can(me, "models.manage"),
    runs: can(me, "runs.manage"),
    spend: canSomewhere(me, "spend.view", "spend.manage"),
    "slide-packs": canSomewhere(me, "slide_packs.manage"),
  };
}
export const seesAdmin = (me: Person | null | undefined) => Object.values(adminParts(me)).some(Boolean);

export type RoleMember = { principal_id: string; display_name: string; scope_id: string };
export type AccessRole = {
  role_id: string; name: string; description: string; permissions: Permission[]; built_in: boolean;
  members: RoleMember[]; can_give: boolean; can_edit: boolean;
  /** Holds something that only makes sense for the whole firm. */
  firm_only: boolean;
};
export type PermissionInfo = { id: Permission; group: string; name: string; detail: string; per_division: boolean };
export type AccessRoles = { catalog: PermissionInfo[]; held: Permission[]; can_create: boolean; roles: AccessRole[] };
export type RoleDraft = { name: string; description: string; permissions: Permission[] };

export const rolesApi = {
  all: () => req<AccessRoles>("GET", "/api/access/roles"),
  create: (role: RoleDraft) => req<{ role_id: string }>("POST", "/api/access/roles", role),
  save: (roleId: string, role: RoleDraft) => req<{ role_id: string }>("PUT", `/api/access/roles/${enc(roleId)}`, role),
  remove: (roleId: string) => req("DELETE", `/api/access/roles/${enc(roleId)}`),
  give: (roleId: string, principalId: string, scopeId: string) =>
    req("POST", `/api/access/roles/${enc(roleId)}/members`, { principal_id: principalId, scope_id: scopeId }),
  take: (roleId: string, principalId: string, scopeId: string) =>
    req("DELETE", `/api/access/roles/${enc(roleId)}/members${qs({ principal_id: principalId, scope_id: scopeId })}`),
};

export type SpendLine = { id: string | null; name: string; usd: number; runs: number };
export type Spend = {
  month: string; whole_firm: boolean; usd: number; runs: number; last_month_usd: number;
  days: { day: string; usd: number }[]; divisions: SpendLine[]; people: SpendLine[]; models: SpendLine[];
  caps: Record<string, number>; all_divisions: { id: string; name: string }[]; can_set_caps: boolean;
};

export const spendApi = {
  month: (month?: string) => req<Spend>("GET", `/api/spend${qs({ month })}`),
  setCap: (scopeId: string, usd: number | null) => req("PUT", "/api/spend/caps", { scope_id: scopeId, monthly_usd: usd }),
};

/** How a run stands. `quiet`: its agent is there but nothing new has come for a while. `lost`: no agent works on it. */
export type RunningState = "working" | "waiting_approval" | "waiting_answer" | "quiet" | "lost" | "not_started" | "unknown";
export type RunningAgent = {
  task_id: string; requested_by: string; requested_by_name: string; unattended: boolean; purpose: string; created_at: string;
  /** Missing for a room they can't see into: it could give away what the room is about. */
  space_name: string | null; space_kind: string; division_name: string | null; model_id: string | null; subagents: number;
  /** Whether the run's own page opens for them. Someone with oversight may have the prompt without it. */
  can_open: boolean; prompt: string | null;
  state: RunningState; age_seconds: number; quiet_seconds: number | null;
  steps?: number; tool?: string | null; tool_status?: string | null;
};
export type RunningAgents = { runs: RunningAgent[]; more: boolean; agents_reachable: boolean };

export const runsApi = {
  running: () => req<RunningAgents>("GET", "/api/admin/runs"),
  stop: (taskId: string, reason: string) =>
    req<{ stopped: boolean; agent_told: boolean }>("POST", `/api/admin/runs/${enc(taskId)}/stop`, { reason }),
};

export type ClosingState = {
  closed_at: string | null; closed_by: string | null; held: boolean; keep_until: string | null; can_close: boolean;
};
export type ClosedRoom = {
  space_id: string; name: string; kind: string; closed_at: string; closed_by: string;
  held_at: string | null; held_by: string | null; hold_reason: string;
  keep_until: string | null; past_keeping: boolean;
};

export const closingApi = {
  close: (spaceId: string) => req<ClosingState>("POST", `/api/spaces/${enc(spaceId)}/close`),
  reopen: (spaceId: string) => req<ClosingState>("POST", `/api/spaces/${enc(spaceId)}/reopen`),
  rooms: () => req<{ keep_days: number | null; rooms: ClosedRoom[] }>("GET", "/api/closed-rooms"),
  keep: (days: number | null) => req("PUT", "/api/closed-rooms/keeping", { keep_days: days }),
  hold: (spaceId: string, held: boolean, reason = "") =>
    req("PUT", `/api/closed-rooms/${enc(spaceId)}/hold`, { held, reason }),
  /** Saves the room's conversation and files as a zip. */
  async record(space: { space_id: string; name: string }): Promise<void> {
    const r = await fetch(`/api/spaces/${enc(space.space_id)}/record.zip`, { headers: authHeaders() });
    if (!r.ok) throw new ApiError(r.status, "The record couldn't be made. Try again.");
    downloadBlob(await r.blob(), `${space.name || "Chat"} - record.zip`.replaceAll("/", "-"), 60_000);
  },
};
