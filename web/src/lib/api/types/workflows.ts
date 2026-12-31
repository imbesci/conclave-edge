export type EventSource = {
  source_id: string;
  display_name: string;
  kind: "webhook" | "internal" | "mcp_poll";
  auth_mode: "hmac_sha256" | "bearer_secret" | "none";
  signature_header: string;
  timestamp_header: string;
  trust_level: "external_untrusted" | "internal_verified";
  mapping: Record<string, string>;
  division_id: string | null;
  allowed_spaces: string[];
  enabled: boolean;
  has_secret?: boolean;
  secret_hint?: string;
  created_by?: string;
  updated_at?: string;
};

export type BusEvent = {
  bus_event_id: string;
  source_id: string;
  event_type: string;
  subject_ref: string;
  space_id: string | null;
  principal_id: string | null;
  trust_level: string;
  payload: Record<string, any>;
  chain_depth: number;
  dispatched: boolean;
  occurred_at: string;
  received_at: string;
};

export type WorkflowTrigger = {
  trigger_id?: string;
  kind: "cron" | "event" | "manual";
  cron_expr?: string | null;
  timezone?: string;
  next_run_at?: string | null;
  event_pattern?: string;
  source_filter?: string;
  match_rules?: Record<string, any>;
  debounce_seconds?: number;
  max_runs_per_hour?: number;
  concurrency_mode?: "coalesce" | "queue" | "drop";
  enabled?: boolean;
};

export type WorkflowRun = {
  run_id: string;
  workflow_id: string;
  trigger_id?: string | null;
  trigger_kind: "cron" | "event" | "manual";
  space_id: string;
  requested_by: string;
  task_id?: string | null;
  status: string;
  summary: string;
  error: string;
  untrusted_trigger: boolean;
  chain_depth: number;
  started_at: string;
  completed_at?: string | null;
};

export type WorkflowAgent = {
  workflow_id: string;
  slug: string;
  name: string;
  description: string;
  scope: "template" | "user" | "space" | "division";
  template_id?: string | null;
  owner_principal_id?: string | null;
  division_id?: string | null;
  space_id?: string | null;
  run_as: "owner" | "space_service";
  instructions: string;
  allowed_tools: string[];
  write_policy: "read_only" | "propose_writes" | "auto_internal";
  approver_mode: "owner" | "division_admin" | "space_member";
  output_mode: "room" | "inbox" | "digest";
  model_id: string;
  thinking_level: string;
  token_budget?: number | null;
  enabled: boolean;
  version: number;
  triggers: WorkflowTrigger[];
  last_run?: WorkflowRun | null;
  agent_made_for?: string | null;
  can_manage?: boolean;
  created_at?: string;
  updated_at?: string;
};

export type WorkflowStateEntry = {
  state_key: string;
  value: any;
  label_ids: number[];
  updated_by_task_id?: string | null;
  updated_at: string;
};

export type DigestItem = {
  item_id: string;
  space_id: string;
  space_name: string;
  space_kind: string;
  principal_id?: string | null;
  workflow_id?: string | null;
  task_id?: string | null;
  title: string;
  summary: string;
  source_name: string;
  source_url: string;
  relevance_score: number;
  tags: string[];
  suggested_action: string;
  suggested_prompt: string;
  status: "active" | "saved" | "dismissed" | "acted";
  created_at: string;
  updated_at: string;
};

export type DigestResponse = {
  items: DigestItem[];
  sensitivity: number;
  saved_sensitivity: number;
  suppressed_count: number;
};
