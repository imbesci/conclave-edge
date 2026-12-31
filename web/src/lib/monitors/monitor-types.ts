import type { EvidenceRef } from "@/lib/api";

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
