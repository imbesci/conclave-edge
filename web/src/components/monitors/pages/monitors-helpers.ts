import { changeSourceLabel, formatDateTime } from "@/lib/monitors/monitor-words";
import { type MonitorDetail } from "@/lib/monitors/monitor-types";

export function buildRuleMetadata(detail: MonitorDetail) {
  const ruleMetadata: [string, string][] = [
    [
      "Schedule",
      `${detail.schedule_text || "Only on changes"}${detail.schedule.timezone && detail.schedule_text ? ` (${detail.schedule.timezone})` : ""}`,
    ],
    [
      "Also checks on changes",
      detail.on_changes.length > 0 ? detail.on_changes.map(changeSourceLabel).join(", ") : "None",
    ],
    ["Next check", detail.next_check_at ? formatDateTime(detail.next_check_at) : "—"],
    [
      "Who is told",
      `${detail.tell === "everyone" ? `Everyone in ${detail.space_name}` : detail.tell_people.map((p) => p.name).join(", ") || detail.created_by_name}${detail.post_in_room ? " · also posts in room" : ""}`,
    ],
  ];
  return ruleMetadata;
}
