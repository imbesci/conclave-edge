import { authHeaders, ApiError, req, type Person } from "./api";

/** What a person may do. The full list, with names, comes from the server (`rolesApi.all().catalog`). */
export type Permission =
  | "roles.manage"
  | "divisions.manage"
  | "divisions.settings"
  | "spaces.manage"
  | "content.moderate"
  | "channels.manage"
  | "policies.division"
  | "policies.platform"
  | "policies.compliance"
  | "approvals.division"
  | "approvals.compliance"
  | "automations.manage"
  | "skills.manage"
  | "models.manage"
  | "keys.manage"
  | "connectors.manage"
  | "notifications.manage"
  | "features.govern"
  | "safety.pause"
  | "spend.view"
  | "spend.manage"
  | "audit.view"
  | "oversight.read"
  | "barriers.manage"
  | "sharing.relax"
  | "rooms.hold";

/** Everywhere this person holds `permission`: "*" is the whole firm, the rest are divisions. */
export function scopesOf(me: Person | null | undefined, permission: Permission): string[] {
  return me?.permissions?.find((p) => p.permission === permission)?.scopes ?? [];
}

/** Whether this person holds any of these for the whole firm. */
export function can(me: Person | null | undefined, ...permissions: Permission[]): boolean {
  return permissions.some((p) => scopesOf(me, p).includes("*"));
}

/** The same, for the firm or at least one division. */
export function canSomewhere(me: Person | null | undefined, ...permissions: Permission[]): boolean {
  return permissions.some((p) => scopesOf(me, p).length > 0);
}

/** The divisions this person holds any of these in, without having them for the whole firm. */
export function divisionsWith(me: Person | null | undefined, ...permissions: Permission[]): string[] {
  return [...new Set(permissions.flatMap((p) => scopesOf(me, p)))].filter((s) => s !== "*");
}

/** The divisions out of `all` this person holds any of these in: every one when they hold it for the firm. */
export function divisionsFrom(
  all: { division_id: string }[],
  me: Person | null | undefined,
  ...permissions: Permission[]
): string[] {
  return can(me, ...permissions) ? all.map((d) => d.division_id) : divisionsWith(me, ...permissions);
}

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
    spend: canSomewhere(me, "spend.view", "spend.manage"),
  };
}
export const seesAdmin = (me: Person | null | undefined) => Object.values(adminParts(me)).some(Boolean);

/** Whoever looks after part of the platform, or oversees it, sees how it is set up. The edge keeps the same list. */
export const seesPlatform = (me: Person | null | undefined) =>
  can(
    me,
    "models.manage",
    "keys.manage",
    "connectors.manage",
    "notifications.manage",
    "safety.pause",
    "policies.platform",
    "policies.compliance",
    "barriers.manage",
    "sharing.relax",
    "audit.view",
    "oversight.read",
  );

export type RoleMember = { principal_id: string; display_name: string; scope_id: string };
export type AccessRole = {
  role_id: string;
  name: string;
  description: string;
  permissions: Permission[];
  built_in: boolean;
  members: RoleMember[];
  can_give: boolean;
  can_edit: boolean;
  /** Holds something that only makes sense for the whole firm. */
  firm_only: boolean;
};
export type PermissionInfo = { id: Permission; group: string; name: string; detail: string; per_division: boolean };
export type AccessRoles = { catalog: PermissionInfo[]; held: Permission[]; can_create: boolean; roles: AccessRole[] };
export type RoleDraft = { name: string; description: string; permissions: Permission[] };

const id = encodeURIComponent;

export const rolesApi = {
  all: () => req<AccessRoles>("GET", "/api/access/roles"),
  create: (role: RoleDraft) => req<{ role_id: string }>("POST", "/api/access/roles", role),
  save: (roleId: string, role: RoleDraft) => req<{ role_id: string }>("PUT", `/api/access/roles/${id(roleId)}`, role),
  remove: (roleId: string) => req("DELETE", `/api/access/roles/${id(roleId)}`),
  give: (roleId: string, principalId: string, scopeId: string) =>
    req("POST", `/api/access/roles/${id(roleId)}/members`, { principal_id: principalId, scope_id: scopeId }),
  take: (roleId: string, principalId: string, scopeId: string) =>
    req("DELETE", `/api/access/roles/${id(roleId)}/members?principal_id=${id(principalId)}&scope_id=${id(scopeId)}`),
};

export type SpendLine = { id: string | null; name: string; usd: number; runs: number };
export type Spend = {
  month: string;
  whole_firm: boolean;
  usd: number;
  runs: number;
  last_month_usd: number;
  days: { day: string; usd: number }[];
  divisions: SpendLine[];
  people: SpendLine[];
  models: SpendLine[];
  caps: Record<string, number>;
  all_divisions: { id: string; name: string }[];
  can_set_caps: boolean;
};

export const spendApi = {
  month: (month?: string) => req<Spend>("GET", `/api/spend${month ? `?month=${id(month)}` : ""}`),
  setCap: (scopeId: string, usd: number | null) => req("PUT", "/api/spend/caps", { scope_id: scopeId, monthly_usd: usd }),
};

export type ClosingState = {
  closed_at: string | null;
  closed_by: string | null;
  held: boolean;
  keep_until: string | null;
  can_close: boolean;
};
export type ClosedRoom = {
  space_id: string;
  name: string;
  kind: string;
  closed_at: string;
  closed_by: string;
  held_at: string | null;
  held_by: string | null;
  hold_reason: string;
  keep_until: string | null;
  past_keeping: boolean;
};

export const closingApi = {
  close: (spaceId: string) => req<ClosingState>("POST", `/api/spaces/${id(spaceId)}/close`),
  reopen: (spaceId: string) => req<ClosingState>("POST", `/api/spaces/${id(spaceId)}/reopen`),
  rooms: () => req<{ keep_days: number | null; rooms: ClosedRoom[] }>("GET", "/api/closed-rooms"),
  keep: (days: number | null) => req("PUT", "/api/closed-rooms/keeping", { keep_days: days }),
  hold: (spaceId: string, held: boolean, reason = "") =>
    req("PUT", `/api/closed-rooms/${id(spaceId)}/hold`, { held, reason }),
  /** Saves the room's conversation and files as a zip. */
  async record(space: { space_id: string; name: string }): Promise<void> {
    const r = await fetch(`/api/spaces/${id(space.space_id)}/record.zip`, { headers: authHeaders() });
    if (!r.ok) throw new ApiError(r.status, "The record couldn't be made. Try again.");
    const url = URL.createObjectURL(await r.blob());
    const name = `${space.name || "Chat"} - record.zip`.replaceAll("/", "-");
    Object.assign(document.createElement("a"), { href: url, download: name }).click();
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
  },
};
