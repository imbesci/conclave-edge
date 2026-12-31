export type ApprovalRole = { role_id: string; name: string; holders: Record<string, number> };

export type ApprovalPolicy = {
  policy_id: string;
  name: string;
  description: string;
  owner_tier: "platform" | "compliance" | "division";
  division_id: string | null;
  space_kind: "personal" | "private" | "division" | null;
  space_id: string | null;
  tool_pattern: string;
  require_when_untrusted_only: boolean;
  label_groups: string[];
  arg_rules: Record<string, any>;
  stages: {
    role: "requester" | "peer" | "division_admin" | "compliance" | "access_role";
    division_id?: string;
    role_id?: string;
  }[];
  ttl_minutes?: number | null;
  enabled: boolean;
  version: number;
  created_by?: string;
  created_at?: string;
  updated_at?: string;
};

export type ToolApprovalEntry = {
  tool: string;
  server_id: string;
  server_label: string;
  label: string;
  description?: string;
  default_mode: "required" | "none";
  effective_mode: "required" | "none";
  overridden: boolean;
  override_mode: "required" | "none" | null;
  uses_temporal?: boolean;
  updated_by: string | null;
  reason: string;
  updated_at: string | null;
  can_toggle: boolean;
  required_permissions?: string[];
};

export type ApprovalStage = {
  stage?: number;
  role: string;
  division_id?: string;
  status?: string;
  role_id?: string;
  role_name?: string;
  decided_by?: string | null;
  decided_at?: string | null;
  reason?: string | null;
};

export type Approval = {
  approval_id: string;
  task_id: string;
  approver: string;
  tool: string;
  status: string;
  summary: Record<string, any>;
  stages?: ApprovalStage[];
  current_stage?: number;
  expires_at?: string | null;
  decision_reason?: string | null;
  space_id?: string;
  space_name?: string | null;
};

export type WallCrossing = {
  crossing_id: string;
  principal_id: string;
  principal_name?: string;
  space_id: string;
  space_name?: string;
  requested_by: string;
  requester_name?: string;
  purpose: string;
  duration_hours: number;
  status: string;
  approver?: string | null;
  expires_at?: string | null;
  created_at: string;
};

export type ReleaseRequest = {
  release_id: string;
  source_message_id: string;
  source_space_id: string;
  source_space_name?: string;
  target_space_id: string;
  target_space_name?: string;
  requested_by: string;
  requester_name?: string;
  original_text?: string;
  redacted_text: string;
  justification: string;
  status: string;
  approver?: string | null;
  released_message_id?: string | null;
  label_details?: { label_id: number; all_of: string[]; any_of: string[] }[];
  created_at: string;
};
