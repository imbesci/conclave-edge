import type { SkillParam } from "@/lib/api";

export const EMPTY_FORM = {
  slug: "",
  name: "",
  description: "",
  kind: "skill" as "skill" | "template",
  scope: "personal" as "personal" | "division" | "global",
  division_id: "",
  preferred_role: "lead" as "lead" | "analyst" | "researcher" | "reviewer",
  instructions: "",
  tags: "",
  enabled: true,
  parameters: [] as SkillParam[],
};
