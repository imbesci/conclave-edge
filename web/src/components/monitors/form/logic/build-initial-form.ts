import type { MonitorSummary } from "@/lib/monitors/monitor-types";
import { nextKey, makeCondition } from "../monitor-form-helpers";
import type { FormState } from "../monitor-form-types";

const browserTimezone = () => {
  try {
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
    if (tz && tz.length <= 64) return tz;
  } catch {}
  return "America/New_York";
};
export const buildInitialForm = (
  mode: "create" | "edit",
  existing: MonitorSummary | null,
  me: string,
): FormState => {
  if (mode === "edit" && existing) {
    return {
      name: existing.name,
      subjects: existing.subjects.map((s) => s.name),
      figures: existing.figures.map((f) => ({ key: nextKey(), name: f.name, note: f.note ?? "" })),
      conditions:
        existing.conditions.length > 0
          ? existing.conditions.map((c) =>
              makeCondition({
                ...c,
                subject: existing.subjects.find((s) => s.id === c.subject)?.name ?? "",
                figure: existing.figures.find((f) => f.id === c.figure)?.name ?? "",
                limit: c.limit ?? "",
                margin: c.margin ?? "",
                by: c.by ?? "",
                value: c.value ?? "",
                since: c.since === "baseline" ? "baseline" : "last",
                direction: c.direction === "up" || c.direction === "down" ? c.direction : "either",
              }),
            )
          : [makeCondition()],
      every: existing.schedule.every,
      time: existing.schedule.time ?? "08:00",
      day: existing.schedule.day ?? 1,
      timezone: existing.schedule.timezone || browserTimezone(),
      onChanges: existing.on_changes,
      tell: existing.tell,
      tellPeople: existing.tell_people.map((p) => p.id),
      postInRoom: existing.post_in_room,
      dailyLimit: existing.daily_limit,
      restartBaseline: false,
    };
  }
  return {
    name: "",
    subjects: [""],
    figures: [{ key: nextKey(), name: "", note: "" }],
    conditions: [makeCondition()],
    every: "weekday",
    time: "08:00",
    day: 1,
    timezone: browserTimezone(),
    onChanges: ["files", "documents", "data"],
    tell: "people",
    tellPeople: me ? [me] : [],
    postInRoom: false,
    dailyLimit: 12,
    restartBaseline: false,
  };
};
