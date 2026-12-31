export type SkillParam = {
  name: string;
  label: string;
  type: "text" | "number" | "select";
  required?: boolean;
  placeholder?: string;
  default?: string;
  options?: string[];
};

export type Skill = {
  skill_id: string;
  slug: string;
  scope: "global" | "division" | "personal";
  division_id: string | null;
  owner_id: string | null;
  kind: "skill" | "template";
  name: string;
  description: string;
  instructions: string;
  parameters: SkillParam[];
  preferred_role: "lead" | "analyst" | "researcher" | "reviewer";
  tags: string[];
  enabled: boolean;
  created_by: string;
  created_at: string;
  updated_at: string;
  can_manage?: boolean;
  agent_made_for?: string | null;
};
