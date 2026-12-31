import { enc, getCacheEpoch, onClearClientCaches, qs, req, type EvidenceRef } from "./api";

export type MonitorState = "watching" | "paused" | "attention" | "confirm";
export type ConditionType =
  "below" | "above" | "crosses" | "change" | "becomes" | "any_change" | "new_document";
export type ScheduleEvery = "none" | "hour" | "day" | "weekday" | "week" | "month";
export type ChangeSource = "files" | "documents" | "data";
export type MonitorSubject = { id: string; name: string };
export type MonitorFigure = { id: string; name: string; note?: string };
export type MonitorConditionInput = {
  type: ConditionType;
  subject?: string | null;
  figure?: string | null;
  limit?: string | null;
  margin?: string | null;
  by?: string | null;
  relative?: boolean;
  since?: "last" | "baseline";
  direction?: "either" | "up" | "down";
  value?: string | null;
};
export type MonitorCondition = MonitorConditionInput & { id: string; text: string };
export type MonitorSchedule = {
  every: ScheduleEvery;
  time?: string;
  day?: number;
  timezone: string;
  cron?: string;
};
export type MonitorDraftReading = {
  subject: string;
  figure: string;
  status: "value" | "unavailable" | "unverified";
  shown: string;
  as_of_text: string;
  evidence: EvidenceRef | null;
  problem: string;
};
export type MonitorReading = MonitorDraftReading & {
  kind: string | null;
  value: number | null;
  currency: string | null;
  as_of: string | null;
  checked_at: string;
  breached: string[];
  newer_problem?: string;
  tried_at?: string;
};
export type MonitorCheck = {
  check_id: string;
  trigger: "first" | "schedule" | "event" | "manual" | "retry" | "created";
  status: "running" | "ok" | "attention" | "failed" | "cancelled";
  problem: string;
  created_at: string;
  ended_at: string | null;
};
export type MonitorAlert = {
  alert_id: string;
  subject: string;
  figure: string;
  condition: string;
  summary: string;
  evidence: EvidenceRef | null;
  created_at: string;
};
export type MonitorLimitLine = { value: number; shown: string; type: "below" | "above" | "crosses" };
export type MonitorHistoryPoint = {
  at: string;
  value: number | null;
  shown: string;
  kind: string | null;
  as_of: string | null;
};
export type MonitorHistorySeries = {
  subject: string;
  figure: string;
  limits: MonitorLimitLine[];
  points: MonitorHistoryPoint[];
};
export type MonitorSummary = {
  monitor_id: string;
  space_id: string;
  space_name: string;
  space_kind: "personal" | "private" | "division";
  name: string;
  state: MonitorState;
  state_reason: string;
  subjects: MonitorSubject[];
  figures: MonitorFigure[];
  conditions: MonitorCondition[];
  schedule: MonitorSchedule;
  schedule_text: string;
  checks_per_month: number;
  on_changes: ChangeSource[];
  daily_limit: number;
  at_daily_limit: boolean;
  tell: "people" | "everyone";
  tell_people: { id: string; name: string }[];
  post_in_room: boolean;
  created_by: string;
  created_by_name: string;
  run_as: string;
  run_as_name: string;
  created_at: string;
  source_task_id: string | null;
  source_message_id: string | null;
  next_check_at: string | null;
  checking: boolean;
  last_check: MonitorCheck | null;
  latest: MonitorReading[];
  breaches: number;
  last_alert: { summary: string; created_at: string } | null;
  can_edit: boolean;
  seen_by_everyone: boolean;
};
export type MonitorDetail = MonitorSummary & {
  history: MonitorHistorySeries[];
  alerts: MonitorAlert[];
  checks: MonitorCheck[];
};
export type MonitorPayload = {
  name: string;
  subjects: string[];
  figures: { name: string; note?: string }[];
  conditions: MonitorConditionInput[];
  schedule: { every: ScheduleEvery; time: string; day: number; timezone: string };
  on_changes: ChangeSource[];
  tell: "people" | "everyone";
  tell_people: string[];
  post_in_room: boolean;
  daily_limit: number;
};
export type MonitorCreatePayload = MonitorPayload & { draft_id?: string | null; message_id?: string | null };
export type MonitorEditPayload = MonitorPayload & { restart?: boolean };
export type MonitorDraftProposal = {
  name: string;
  subjects: string[];
  figures: { name: string; note?: string }[];
  conditions: MonitorConditionInput[];
  schedule?: { every?: ScheduleEvery; time?: string; day?: number; timezone?: string };
  on_changes?: ChangeSource[];
};
export type MonitorDraft = {
  draft_id: string;
  space_id: string;
  status: "working" | "ready" | "failed";
  problem: string;
  proposal: MonitorDraftProposal | null;
  readings: MonitorDraftReading[];
};
export type MonitorAction = "pause" | "resume" | "confirm" | "check" | "share" | "follow" | "unfollow";

export const monitorsApi = {
  list: (spaceId?: string, limit = 100) =>
    req<{ monitors: MonitorSummary[]; more: boolean }>(
      "GET",
      `/api/monitors${qs({ limit, space_id: spaceId })}`,
    ),
  get: (monitorId: string) => req<MonitorDetail>("GET", `/api/monitors/${enc(monitorId)}`),
  create: (spaceId: string, payload: MonitorCreatePayload) =>
    req<MonitorSummary>("POST", `/api/spaces/${enc(spaceId)}/monitors`, payload),
  edit: (monitorId: string, payload: MonitorEditPayload) =>
    req<MonitorSummary>("PUT", `/api/monitors/${enc(monitorId)}`, payload),
  remove: (monitorId: string) => req<{ ok: boolean }>("DELETE", `/api/monitors/${enc(monitorId)}`),
  act: (monitorId: string, action: MonitorAction) =>
    req<MonitorSummary>("POST", `/api/monitors/${enc(monitorId)}/${action}`, {}),
  createDraft: (spaceId: string, body: { request?: string; message_id?: string | null }) =>
    req<MonitorDraft>("POST", `/api/spaces/${enc(spaceId)}/monitor-drafts`, body),
  getDraft: (spaceId: string, draftId: string) =>
    req<MonitorDraft>("GET", `/api/spaces/${enc(spaceId)}/monitor-drafts/${enc(draftId)}`),
};

type CacheEntry = { ts: number; data?: MonitorSummary[]; inflight?: Promise<MonitorSummary[]> };
const spaceCache = new Map<string, CacheEntry>();
const listeners = new Set<() => void>();
const CACHE_TTL_MS = 12_000;
onClearClientCaches(() => spaceCache.clear());

export function subscribeSpaceMonitors(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function invalidateSpaceMonitors(spaceId?: string): void {
  if (spaceId) spaceCache.delete(spaceId);
  else spaceCache.clear();
  for (const fn of listeners) fn();
}

export async function getSpaceMonitorsCached(spaceId: string): Promise<MonitorSummary[]> {
  if (!spaceId) return [];
  const now = Date.now();
  const hit = spaceCache.get(spaceId);
  if (hit?.data && now - hit.ts < CACHE_TTL_MS) return hit.data;
  if (hit?.inflight) return hit.inflight;
  const epoch = getCacheEpoch();
  const inflight = monitorsApi
    .list(spaceId, 100)
    .then((res) => {
      if (getCacheEpoch() === epoch) spaceCache.set(spaceId, { ts: Date.now(), data: res.monitors });
      return res.monitors;
    })
    .catch(() => {
      if (getCacheEpoch() === epoch) spaceCache.delete(spaceId);
      return [] as MonitorSummary[];
    });
  spaceCache.set(spaceId, { ts: now, data: hit?.data, inflight });
  return inflight;
}

export const CHECKS_PER_MONTH: Record<ScheduleEvery, number> = {
  none: 0,
  hour: 239,
  day: 30,
  weekday: 22,
  week: 4,
  month: 1,
};

export function formatChecksEstimate(checksPerMonth: number, onChanges: ChangeSource[]): string {
  const parts: string[] = [];
  if (checksPerMonth > 0)
    parts.push(`About ${checksPerMonth} ${checksPerMonth === 1 ? "check" : "checks"} a month`);
  if (onChanges.length > 0)
    parts.push(checksPerMonth > 0 ? "plus updates on change" : "Checks when sources change");
  return parts.join(", ") || "Manual checks only";
}

export function formatShortTime(iso?: string | null): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  const diffMs = d.getTime() - Date.now();
  const absMin = Math.round(Math.abs(diffMs) / 60_000);
  if (absMin < 1) return diffMs >= 0 ? "Soon" : "Just now";
  if (absMin < 60) return diffMs >= 0 ? `In ${absMin}m` : `${absMin}m ago`;
  const absHr = Math.round(absMin / 60);
  if (absHr < 24) return diffMs >= 0 ? `In ${absHr}h` : `${absHr}h ago`;
  return d.toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

export function formatDateTime(iso?: string | null): string {
  if (!iso) return "—";
  const d = new Date(iso);
  return Number.isNaN(d.getTime())
    ? "—"
    : d.toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
}

const STATE_LABELS: Record<MonitorState, string> = {
  watching: "Watching",
  paused: "Paused",
  attention: "Needs attention",
  confirm: "Waiting to start",
};
const TRIGGER_LABELS: Record<MonitorCheck["trigger"], string> = {
  schedule: "Scheduled",
  event: "On change",
  manual: "Manual",
  first: "Initial check",
  retry: "Retry",
  created: "Captured on setup",
};
const CHANGE_SOURCE_LABELS: Record<ChangeSource, string> = {
  files: "Uploaded files",
  documents: "Research documents",
  data: "Warehouse & client records",
};

export const stateLabel = (state: MonitorState): string => STATE_LABELS[state];
export const triggerLabel = (trigger: MonitorCheck["trigger"]): string => TRIGGER_LABELS[trigger];
export const changeSourceLabel = (src: ChangeSource): string => CHANGE_SOURCE_LABELS[src];

export function navigateSpa(path: string): void {
  if (window.location.pathname !== path) {
    window.history.pushState(null, "", path);
    window.dispatchEvent(new PopStateEvent("popstate"));
  }
}
