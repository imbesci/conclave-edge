import type { ThinkingLevel } from "./models";

export type RoleGrant = {
  role: "super_admin" | "platform_admin" | "division_admin" | "compliance_admin";
  scope_id: string;
};

export type PermissionGrant = { permission: string; scopes: string[] };

export type Person = {
  principal_id: string;
  display_name: string;
  is_compliance?: boolean;
  roles?: RoleGrant[];
  permissions?: PermissionGrant[];
  features?: Record<string, boolean>;
  auth_mode?: "dev" | "alb" | "entra";
};

export type ThemePreference = "light" | "dark" | "system";

export type DensityPreference = "comfortable" | "compact";

export type UserPreferences = {
  principal_id: string;
  theme: ThemePreference;
  density: DensityPreference;
  enter_to_send: boolean;
  default_model: string;
  default_thinking: ThinkingLevel | "";
  extras: Record<string, unknown>;
  updated_at?: string | null;
};

export type UserPreferencesPatch = Partial<
  Pick<
    UserPreferences,
    "theme" | "density" | "enter_to_send" | "default_model" | "default_thinking" | "extras"
  >
>;

export type Division = {
  division_id: string;
  display_name: string;
  group_ids: string[];
  enabled_tools: string[];
  label_mode: "per_person" | "strict";
  token_budget_per_task: number;
  max_concurrent_tasks_per_room: number;
  allow_cross_division_rooms: boolean;
};

export type DivisionChoices = {
  groups: {
    group_id: string;
    display_name: string;
    people: number;
    also_in: string[];
    known: boolean;
    rooms: string[];
  }[];
  barriers: string[];
};
