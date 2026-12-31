import type { ScheduleEvery, ChangeSource, MonitorState, MonitorCheck } from "@/lib/monitors/monitor-types";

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
  const absMin = Math.round(Math.abs(diffMs) / 60000);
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
