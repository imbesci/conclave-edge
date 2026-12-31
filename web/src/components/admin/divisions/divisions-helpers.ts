import type { Division } from "@/lib/api";
import type { DivisionForm } from "./divisions-types";

export const divisionForm = (d: Partial<Division>): DivisionForm => ({
  display_name: d.display_name ?? "",
  group_ids: d.group_ids ?? [],
  limit_tools: Boolean(d.enabled_tools?.length),
  enabled_tools: d.enabled_tools ?? [],
  label_mode: d.label_mode ?? "per_person",
  token_budget_per_task: String(d.token_budget_per_task ?? 1000000),
  max_concurrent_tasks_per_room: String(d.max_concurrent_tasks_per_room ?? 3),
  allow_cross_division_rooms: d.allow_cross_division_rooms ?? true,
});
export const tokensInWords = (n: number) =>
  n >= 1000000 ? `${(n / 1000000).toLocaleString()} million tokens` : `${n.toLocaleString()} tokens`;
export const runsInWords = (n: number) => (n === 1 ? "1 run" : `${n} runs`);
export const people = (n: number) => (n === 1 ? "1 person" : `${n} people`);
