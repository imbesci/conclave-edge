export type DivisionForm = {
  display_name: string;
  group_ids: string[];
  limit_tools: boolean;
  enabled_tools: string[];
  label_mode: string;
  token_budget_per_task: string;
  max_concurrent_tasks_per_room: string;
  allow_cross_division_rooms: boolean;
};
export const READING_RULES = {
  per_person: "What every member may read",
  strict: "Only what the members’ shared groups may read",
} as const;
export type Mode = keyof typeof READING_RULES;
