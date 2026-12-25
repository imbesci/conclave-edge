/** The edge API. Locally the signed-in person is picked on the sign-in screen and sent as a header; on AWS the load
 * balancer signs people in and the browser sends nothing extra. */

export type Space = {
  space_id: string;
  kind: "personal" | "private" | "division";
  name: string;
  current_epoch: number;
  division_id?: string | null;
  admission?: string[][];
  barriers?: string[];
  label_mode?: "per_person" | "strict" | null;
  member: boolean;
  active_tasks?: number;
  pending_approvals?: number;
  last_activity_at?: string | null;
  last_agent_at?: string | null;
  activity_state?: "working" | "needs_input" | "idle";
  archived_at?: string | null;
  /** Closed for good (or until reopened): it can be read, not changed. */
  closed?: boolean;
};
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
  /** What this person may do and where: "*" is the whole firm. Read it with lib/access. */
  permissions?: PermissionGrant[];
  /** Effective feature flags resolved for this user (default true when omitted). */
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
export type ProviderSecretStatus = {
  configured: boolean;
  source: "stored" | "env" | "none";
  hint: string;
  updated_by?: string | null;
  updated_at?: string | null;
};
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
export type PlatformConfig = {
  version: number;
  model_provider?: "" | "scripted" | "bedrock" | "openrouter";
  lead_model: string;
  specialist_model: string;
  default_label_mode: "per_person" | "strict";
  max_task_runtime_seconds: number;
  max_concurrent_tasks_per_room: number;
  actions_frozen: boolean;
  disabled_servers: string[];
  disabled_tools: string[];
  export_deny_regex: string;
  verification_floor?: "off" | "on" | "required";
  system_prompts?: Record<string, string>;
  changed_by?: string;
  reason?: string;
  created_at?: string;
};
export type ConnectorCatalogTool = {
  name: string;
  description?: string;
};
export type ConnectorConfig = {
  server_id: string;
  display_name: string;
  url: string;
  description?: string;
  instructions?: string;
  access_mode?: "read_only" | "read_write";
  auth_type?: "broker_jwt" | "bearer_secret" | "user_oauth" | "none";
  oauth_config?: Record<string, any>;
  allow_shared_room_reads?: boolean;
  has_secret?: boolean;
  secret_hint?: string;
  catalog_tools?: ConnectorCatalogTool[];
  catalog_version?: number;
  catalog_synced_at?: string | null;
  catalog_error?: string;
  enabled: boolean;
  rollout_scope: "global" | "divisions" | "spaces";
  allowed_divisions: string[];
  allowed_spaces: string[];
  replay_safe_tools: string[];
  timeout_seconds: number;
};
export type UserConnectorConnection = {
  server_id: string;
  display_name: string;
  description?: string;
  access_mode?: "read_only" | "read_write";
  allow_shared_room_reads: boolean;
  connected: boolean;
  expired: boolean;
  key_hint: string;
  expires_at?: string | null;
  connected_at?: string | null;
};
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
export type ConnectorRefreshResult = {
  ok: boolean;
  server_id: string;
  catalog_version: number;
  tools: ConnectorCatalogTool[];
  catalog_synced_at: string | null;
  error: string;
};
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
    role: "requester" | "peer" | "division_admin" | "compliance";
    division_id?: string;
  }[];
  ttl_minutes?: number | null;
  enabled: boolean;
  version: number;
  created_by?: string;
  created_at?: string;
  updated_at?: string;
};
export type Playbook = {
  playbook_id: string;
  division_id: string | null;
  space_id: string | null;
  slug: string;
  name: string;
  description: string;
  version: number;
  prompt_template: string;
  role: string;
  steps: { kind: string; role?: string }[];
  allowed_tools: string[];
  schedule_cron: string | null;
  schedule_timezone?: string;
  schedule_enabled: boolean;
  diff_threshold_pct?: number;
  last_run_at?: string | null;
};
export type PlaybookDiff = {
  baseline?: boolean;
  changed?: boolean;
  material?: boolean;
  reasons?: string[];
  added_items?: string[];
  removed_items?: string[];
  added_sources?: string[];
  removed_sources?: string[];
  numeric_deltas?: {
    metric: string;
    before: number;
    after: number;
    delta: number;
    pct_change: number | null;
  }[];
};
export type PlaybookRun = {
  run_id: string;
  playbook_id: string;
  playbook_slug: string;
  division_id: string | null;
  space_id: string;
  task_id: string;
  trigger_kind: "scheduled" | "manual";
  triggered_by: string;
  status: string;
  delivered_message_id: string | null;
  summary_text?: string | null;
  previous_run_id?: string | null;
  diff_summary: PlaybookDiff;
  material_change: boolean;
  started_at: string;
  completed_at: string | null;
};
export type ScheduleStatus = {
  schedule_id: string;
  playbook_id?: string;
  paused: boolean;
  next_run_at: string | null;
  last_run_at: string | null;
  num_actions: number;
  running_actions: number;
};
export type SpaceDetail = Space & {
  members: string[];
  people: Person[];
  closed_at?: string | null;
  closed_by?: string | null;
  held?: boolean;
  keep_until?: string | null;
  can_close?: boolean;
};
export type SourceCitation = {
  server: string;
  object_ref: string;
  kind?: string;
  title?: string;
};
/** The exact place a figure or statement came from (core's EvidenceRef). Open one with `useOpenEvidence()`. */
export type EvidenceRef = {
  server: string;
  object_ref: string;
  task_id?: string | null;
  artifact_id?: string | null;
  page?: number | null;
  sheet?: string | null;
  cell?: string | null;
  quote?: string;
};
export type CitationEvidence = {
  server: string;
  object_ref: string;
  kind: string;
  title: string;
  verified_live: boolean;
  space_id: string;
  space_name: string;
  epoch: number;
  task_id: string;
  root_task_id: string;
  read_at: string;
  evidence: Record<string, any>;
  related_artifacts: {
    artifact_id: string;
    name: string;
    kind: string;
    size_bytes?: number;
  }[];
};
export type ChannelBinding = {
  binding_id: string;
  space_id: string;
  space_name?: string;
  space_kind?: string;
  division_id?: string | null;
  provider: "teams" | "slack";
  external_channel_id: string;
  external_channel_name: string;
  webhook_url: string;
  signing_secret?: string;
  allowed_external_users: Record<string, string>;
  mapped_user_count?: number;
  confirmed_users?: string[];
  can_manage?: boolean;
  my_pending_links?: string[];
  my_confirmed_links?: string[];
  post_agent_answers: boolean;
  post_approvals: boolean;
  enabled: boolean;
  created_by: string;
  created_at: string;
};
export type ChannelDelivery = {
  delivery_id: string;
  binding_id: string;
  space_id: string;
  epoch: number;
  provider: "teams" | "slack";
  kind: "agent_answer" | "approval_card" | "playbook_alert" | "approval_update";
  reference_id: string;
  card_payload: Record<string, any>;
  status: string;
  error?: string | null;
  created_at: string;
};
export type Message = {
  message_id: string;
  epoch: number;
  author: string;
  kind: "chat" | "agent" | "event" | "task" | "approval";
  body: Record<string, any>;
  label_ids?: number[];
  task_id: string | null;
  thread_root_id?: string | null;
  reply_count?: number;
  last_reply_at?: string | null;
  last_reply_by?: string | null;
  reply_authors?: string[];
  thread_read_at?: string | null;
  created_at: string;
};
export type ApprovalStage = {
  stage?: number;
  role: string;
  division_id?: string;
  status?: string;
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
  space_name?: string;
};
export type ArtifactRenderMode =
  | "chart"
  | "html"
  | "svg"
  | "mermaid"
  | "markdown"
  | "docx"
  | "xlsx"
  | "pptx"
  | "pdf"
  | "image"
  | "csv"
  | "json"
  | "text"
  | "file";

export type Artifact = {
  artifact_id: string;
  series_id?: string;
  version?: number;
  parent_artifact_id?: string | null;
  name: string;
  title?: string;
  kind: string;
  render_mode?: ArtifactRenderMode | string;
  mime_type?: string;
  content_sha256?: string;
  inline_content?: string | null;
  size_bytes: number | null;
  created_at: string;
  task_id: string | null;
  uploaded_by?: string | null;
  page_count?: number | null;
  epoch?: number;
  meta?: Record<string, any>;
};
/** A line read from a picture of a page: its text, then left, top, width and height as shares of the page. */
export type ScannedLine = [string, number, number, number, number];
export type ArtifactVersion = {
  artifact_id: string;
  version: number;
  title: string;
  name: string;
  kind: string;
  render_mode: string;
  size_bytes: number | null;
  epoch: number;
  task_id: string | null;
  uploaded_by: string | null;
  created_at: string;
  meta?: Record<string, any>;
};
export type ArtifactComment = {
  comment_id: string;
  artifact_id: string;
  series_id?: string;
  version?: number;
  space_id: string;
  epoch: number;
  author: string;
  author_name?: string;
  anchor: Record<string, any>;
  body: string;
  status: "open" | "resolved";
  parent_comment_id?: string | null;
  mentions?: string[];
  edited_at?: string | null;
  deleted_at?: string | null;
  settled_by_artifact_id?: string | null;
  resolved_by?: string | null;
  resolved_at?: string | null;
  created_at: string;
  replies?: ArtifactComment[];
};
export type ArtifactDetail = {
  artifact: Artifact & { space_id: string; epoch: number; label_ids: number[] };
  versions: ArtifactVersion[];
  chunks: {
    chunk_id: string;
    page: number | null;
    ord: number;
    heading: string;
    text: string;
  }[];
  comments: ArtifactComment[];
};
export type ChartSeriesSpec = {
  key: string;
  label: string;
  color?: string;
};
export type ChartSpec = {
  type:
    | "bar"
    | "grouped_bar"
    | "stacked_bar"
    | "line"
    | "area"
    | "waterfall"
    | "scatter"
    | "donut";
  title?: string;
  subtitle?: string;
  xKey?: string;
  yLabel?: string;
  valuePrefix?: string;
  valueSuffix?: string;
  series: ChartSeriesSpec[];
  data: Record<string, any>[];
};
export type UploadedFile = {
  artifact_id: string;
  space_id: string;
  epoch: number;
  name: string;
  kind: string;
  size_bytes: number;
  page_count: number | null;
  chunk_count: number;
  meta: Record<string, any>;
  uploaded_by: string;
  message_id: string | null;
};
export type FilePreview = {
  artifact_id: string;
  space_id: string;
  epoch: number;
  name: string;
  kind: string;
  size_bytes: number | null;
  page_count: number | null;
  uploaded_by: string | null;
  meta: Record<string, any>;
  created_at: string;
  chunks: {
    chunk_id: string;
    page: number | null;
    ord: number;
    heading: string;
    text: string;
  }[];
};
export type StreamActivity = {
  step_id: string;
  tool: string;
  label: string;
  role: string;
  status: string;
  args_preview?: string;
  detail?: string;
  error?: string;
};
export type StreamSteer = {
  steer_id: string;
  author: string;
  text: string;
  mode?: "steer" | "follow_up";
  applied: boolean;
};
export type StreamEvent = {
  type: "stream";
  kind: "snapshot" | "token" | "thinking" | "writing" | "activity" | "steer" | "clear";
  task_id: string;
  space_id: string;
  epoch?: number;
  role?: string;
  thread_root_id?: string | null;
  seq?: number;
  text?: string;
  delta?: string;
  thinking?: string;
  reset?: boolean;
  step_id?: string;
  tool?: string;
  label?: string;
  status?: string;
  args_preview?: string;
  detail?: string;
  error?: string;
  steer_id?: string;
  author?: string;
  mode?: "steer" | "follow_up";
  applied?: boolean;
  activities?: StreamActivity[];
  steers?: StreamSteer[];
  lines?: number;
  /** In a snapshot: the kind of the last frame, and the tool call being written, if that is what is going on. */
  phase?: string;
  writing?: { tool: string; lines: number } | null;
};
export type StreamDraft = {
  task_id: string;
  role: string;
  thread_root_id?: string | null;
  text: string;
  thinking: string;
  activities: StreamActivity[];
  steers: StreamSteer[];
  /** The kind of the last frame: what the agent is doing right now. */
  phase?: string;
  /** The tool call the model is still writing. */
  writing?: { tool: string; lines: number } | null;
  seq: number;
  updatedAt?: number;
};
export type TaskStep = {
  stepId: string;
  rootTaskId: string;
  taskId: string;
  role: string;
  tool: string;
  label: string;
  replaySafe: boolean;
  status: "running" | "waiting" | "done" | "failed";
  argsPreview?: string;
  detail?: string;
  error?: string;
  createdAt?: string;
};
export type TaskSteer = {
  steerId: string;
  rootTaskId: string;
  author: string;
  text: string;
  mode?: "steer" | "follow_up";
  applied: boolean;
  createdAt?: string;
};
export type TaskUsage = {
  input_tokens?: number;
  output_tokens?: number;
  cache_read_tokens?: number;
  cache_write_tokens?: number;
  total_tokens?: number;
  /** Tokens that count towards the division's limit (cached re-reads don't). */
  counted_tokens?: number;
  cost_usd?: number;
  latency_ms?: number;
  token_budget?: number;
  budget_exceeded?: boolean;
  models?: Record<string, any>;
};
export type TokenMintRow = {
  jti: string;
  task_id: string;
  root_task_id?: string | null;
  space_id?: string | null;
  epoch?: number | null;
  requested_by?: string | null;
  agent_role?: string | null;
  audience: string;
  tool: string;
  decision: "allowed" | "denied" | string;
  reason?: string | null;
  created_at: string;
};
export type AuditEventRow = {
  seq: number;
  stream: string;
  record_id: string;
  op: string;
  exported: boolean;
  recorded_at: string;
  record: Record<string, any>;
};
export type EntitlementEventRow = {
  event_id: number;
  principal_id: string;
  group_id: string;
  op: "add" | "remove" | string;
  received_at: string;
};
export type BarrierConflict = {
  barrier_a: string;
  barrier_b: string;
  description: string;
  created_by: string;
  created_at: string;
};
export type RunState = {
  task_id: string;
  status: string;
  requested_by: string;
  role: string;
  usage?: TaskUsage;
  workflow: {
    phase: string;
    activations: number;
    pendingApprovals: number;
    steps?: TaskStep[];
    steers?: TaskSteer[];
  } | null;
};
export type TaskDetails = {
  task: {
    task_id: string;
    space_id: string;
    epoch: number;
    requested_by: string;
    agent_role: string;
    scope: string[];
    status: string;
    thread_root_id?: string | null;
    usage?: TaskUsage;
    created_at?: string;
  };
  prompt: string | null;
  space: { space_id: string; kind: string; name: string };
  participants: string[];
  children: {
    task_id: string;
    agent_role: string;
    status: string;
    scope: string[];
  }[];
  sources: SourceCitation[];
  artifacts: Artifact[];
  approvals: Approval[];
  token_mints?: TokenMintRow[];
  usage?: TaskUsage;
  workflow: RunState["workflow"];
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
export type LineageGraph = {
  compliance_view: boolean;
  space_id: string;
  epoch: number;
  nodes: { id: string; kind: string; title: string; [k: string]: any }[];
  edges: { from: string; to: string; relation: string }[];
  labels?: { all_of: string[]; any_of: string[] }[] | null;
};
export type AuditExport = {
  export_id: string;
  batch_seq: number;
  prev_hash: string;
  bundle_hash: string;
  record_count: number;
  counts: Record<string, number>;
  s3_uri: string;
  to_ts: string;
  created_at: string;
};
export type InboxAlert = {
  run_id: string;
  previous_run_id?: string | null;
  playbook_id: string;
  playbook_slug: string;
  playbook_name: string;
  space_id: string;
  space_name: string;
  task_id: string;
  trigger_kind: "scheduled" | "manual";
  message_id: string | null;
  diff: PlaybookDiff;
  text: string;
  completed_at: string;
};
export type InboxData = {
  approvals: Approval[];
  feature_requests?: import("./feature-flags").FeatureChangeRequest[];
  calculator_promotions?: import("./scenarios").CalculatorPromotion[];
  alerts?: InboxAlert[];
  finished: {
    message_id: string;
    space_id: string;
    space_name: string;
    author: string;
    task_id: string | null;
    text: string;
    note?: string;
    created_at: string;
  }[];
  mentions: {
    message_id: string;
    space_id: string;
    space_name: string;
    author: string;
    author_name: string;
    text: string;
    created_at: string;
  }[];
};
export type PresenceViewer = {
  principal_id: string;
  display_name: string;
  thread_root_id?: string | null;
};
export type RoomMemory = {
  memory_id: string;
  space_id: string;
  epoch: number;
  task_id: string | null;
  source_message_id: string | null;
  label_ids: number[];
  title: string;
  body: string;
  created_by: string;
  created_by_name?: string;
  pinned: boolean;
  agent_visible?: boolean;
  created_at: string;
};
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
};
export type DiffRow = {
  kind: "equal" | "replace" | "insert" | "delete";
  left_line: number | null;
  right_line: number | null;
  left_text: string;
  right_text: string;
  left_page: number | null;
  right_page: number | null;
  left_chunk_id: string | null;
  right_chunk_id: string | null;
};
export type DiffHunk = {
  left_start: number;
  right_start: number;
  left_page: number | null;
  right_page: number | null;
  rows: DiffRow[];
};
export type DiffResult = {
  kind: "files" | "playbook_runs";
  space_id?: string;
  playbook_id?: string;
  playbook_name?: string;
  playbook_slug?: string;
  left: Record<string, any>;
  right: Record<string, any>;
  identical: boolean;
  truncated?: boolean;
  hunks_truncated?: boolean;
  no_text?: boolean;
  stats: { added: number; removed: number; changed: number; total_hunks: number };
  metric_diff: PlaybookDiff;
  hunks: DiffHunk[];
};

export type ThinkingLevel =
  | "off"
  | "minimal"
  | "low"
  | "medium"
  | "high"
  | "xhigh"
  | "max";

export type ModelOption = {
  id: string;
  name: string;
  group: string;
  reasoning: boolean;
  thinking_levels: ThinkingLevel[];
};

export type ModelsCatalog = {
  provider: "openrouter" | "bedrock" | "scripted";
  default_model: string;
  specialist_model: string;
  allow_custom: boolean;
  models: ModelOption[];
};

export type ThreadModelPref = {
  provider: "openrouter" | "bedrock" | "scripted";
  modelId: string | null;
  thinkingLevel: ThinkingLevel | null;
};

export const THINKING_LABELS: Record<ThinkingLevel, string> = {
  off: "Off",
  minimal: "Minimal",
  low: "Low",
  medium: "Medium",
  high: "High",
  xhigh: "Extra High",
  max: "Max",
};

export function formatModelShortName(
  modelId: string,
  catalog?: ModelsCatalog,
): string {
  const found = catalog?.models.find((m) => m.id === modelId);
  if (found) return found.name;
  const slash = modelId.indexOf("/");
  const leaf = slash >= 0 ? modelId.slice(slash + 1) : modelId;
  return leaf.length > 32 ? `${leaf.slice(0, 31)}…` : leaf;
}

export function loadThreadModelPref(
  me: string,
  spaceId: string,
  provider: "openrouter" | "bedrock" | "scripted",
): ThreadModelPref {
  try {
    const raw = localStorage.getItem(`conclave.threadModel.${me}.${spaceId}`);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<ThreadModelPref>;
      if (parsed && parsed.provider === provider) {
        return {
          provider,
          modelId: typeof parsed.modelId === "string" && parsed.modelId.trim() ? parsed.modelId.trim() : null,
          thinkingLevel:
            typeof parsed.thinkingLevel === "string" && parsed.thinkingLevel in THINKING_LABELS
              ? (parsed.thinkingLevel as ThinkingLevel)
              : null,
        };
      }
    }
  } catch {
    /* ignore storage errors */
  }
  return { provider, modelId: null, thinkingLevel: null };
}

export function saveThreadModelPref(
  me: string,
  spaceId: string,
  pref: ThreadModelPref,
): void {
  try {
    const key = `conclave.threadModel.${me}.${spaceId}`;
    if (!pref.modelId && !pref.thinkingLevel) {
      localStorage.removeItem(key);
    } else {
      localStorage.setItem(key, JSON.stringify(pref));
    }
  } catch {
    /* ignore storage errors */
  }
}

export function loadRecentCustomModels(me: string): string[] {
  try {
    const raw = localStorage.getItem(`conclave.customModels.${me}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed)
      ? parsed.filter((x): x is string => typeof x === "string" && x.includes("/")).slice(0, 6)
      : [];
  } catch {
    return [];
  }
}

export function rememberCustomModel(me: string, modelId: string): string[] {
  const id = modelId.trim();
  const next = [id, ...loadRecentCustomModels(me).filter((x) => x !== id)].slice(0, 6);
  try {
    localStorage.setItem(`conclave.customModels.${me}`, JSON.stringify(next));
  } catch {
    /* ignore storage errors */
  }
  return next;
}

const KEY = "conclave.user";
const BEARER_KEY = "conclave.bearer";
const GRAPH_TOKEN_KEY = "conclave.graphToken";
export const signedInAs = () => localStorage.getItem(KEY);
export const signInAs = (who: string | null) => {
  clearClientCaches();
  if (who) localStorage.setItem(KEY, who);
  else localStorage.removeItem(KEY);
};
export const bearerToken = () => {
  try {
    return sessionStorage.getItem(BEARER_KEY);
  } catch {
    return null;
  }
};
export const setBearerToken = (tok: string | null) => {
  clearClientCaches();
  try {
    const clean = tok?.trim() || null;
    if (clean) sessionStorage.setItem(BEARER_KEY, clean);
    else sessionStorage.removeItem(BEARER_KEY);
  } catch {
    /* ignore storage errors */
  }
};
export const graphToken = () => {
  try {
    return sessionStorage.getItem(GRAPH_TOKEN_KEY);
  } catch {
    return null;
  }
};
export const setGraphToken = (tok: string | null) => {
  try {
    const clean = tok?.trim() || null;
    if (clean) sessionStorage.setItem(GRAPH_TOKEN_KEY, clean);
    else sessionStorage.removeItem(GRAPH_TOKEN_KEY);
  } catch {
    /* ignore storage errors */
  }
};
export function wsAuthProtocols(): string[] | null {
  const tok = bearerToken();
  if (!tok) return null;
  const gtok = graphToken();
  return gtok ? ["conclave-v1", `conclave-bearer.${tok}`, `conclave-graph.${gtok}`] : ["conclave-v1", `conclave-bearer.${tok}`];
}
export function getCacheEpoch(): number {
  return cacheEpoch;
}

// ---- In-memory SWR cache & dwell-prefetch store (strictly scoped to signed-in principal & cacheEpoch) ----
export type SpaceTaskSummary = {
  task_id: string;
  status: string;
  agent_role?: string;
  requested_by?: string;
  thread_root_id?: string | null;
  prompt?: string | null;
  usage?: TaskUsage;
  created_at?: string;
};

export type SpaceCacheEntry = {
  space?: SpaceDetail;
  messages?: Message[];
  olderCursor?: string | null;
  files?: Artifact[];
  memories?: RoomMemory[];
  tasks?: SpaceTaskSummary[];
  presence?: PresenceViewer[];
  bindings?: ChannelBinding[];
  skills?: Skill[];
  fetchedAt: number;
};

export type AdminCacheEntry = {
  policies: ApprovalPolicy[];
  playbooks: Playbook[];
  schedules: ScheduleStatus[];
  divisions: Division[];
  platform?: PlatformConfig;
  platformHistory?: PlatformConfig[];
  connectors: ConnectorConfig[];
  bindings: ChannelBinding[];
  adminDivSpaces: Space[];
  secrets?: Record<string, ProviderSecretStatus>;
  fetchedAt: number;
};

const MAX_SPACE_CACHE = 32;
const PREFETCH_FRESH_MS = 12_000;
let cacheEpoch = 0;
let cacheOwner: string | null = null;
const spaceCache = new Map<string, SpaceCacheEntry>();
const inflightPrefetch = new Map<string, Promise<void>>();
let inboxCache: { data: InboxData; fetchedAt: number } | undefined;
let skillsCache: { data: Skill[]; fetchedAt: number } | undefined;
let complianceCache:
  | { crossings: WallCrossing[]; releases: ReleaseRequest[]; fetchedAt: number }
  | undefined;
let adminCache: AdminCacheEntry | undefined;
let modelsCache: { data: ModelsCatalog; fetchedAt: number } | undefined;
const MODELS_FRESH_MS = 30_000;

const cacheClearers = new Set<() => void>();

/** For a module that keeps its own copy of the person's data: forget it whenever the caches here are cleared. */
export function onClearClientCaches(clear: () => void): void {
  cacheClearers.add(clear);
}

export function clearClientCaches(): void {
  cacheEpoch++;
  for (const clear of cacheClearers) clear();
  cacheOwner = null;
  spaceCache.clear();
  inflightPrefetch.clear();
  inboxCache = undefined;
  skillsCache = undefined;
  complianceCache = undefined;
  adminCache = undefined;
  modelsCache = undefined;
}

export function getCachedModels(): ModelsCatalog | undefined {
  return modelsCache?.data;
}

export function invalidateModelsCache(): void {
  modelsCache = undefined;
}

export function setCacheOwner(principalId: string | null): void {
  if (cacheOwner !== principalId) {
    clearClientCaches();
    cacheOwner = principalId;
  }
}

export function getCachedSpace(spaceId: string): SpaceCacheEntry | undefined {
  return spaceCache.get(spaceId);
}

export function setCachedSpace(
  spaceId: string,
  patch: Partial<SpaceCacheEntry>,
  expectedEpoch?: number,
): void {
  if (expectedEpoch !== undefined && expectedEpoch !== cacheEpoch) return;
  const prev = spaceCache.get(spaceId);
  if (prev) spaceCache.delete(spaceId); // refresh LRU order
  else if (spaceCache.size >= MAX_SPACE_CACHE) {
    const oldest = spaceCache.keys().next().value;
    if (oldest) spaceCache.delete(oldest);
  }
  spaceCache.set(spaceId, {
    ...(prev ?? { fetchedAt: 0 }),
    ...patch,
    fetchedAt: Date.now(),
  });
}

export function invalidateSpaceCache(spaceId: string): void {
  spaceCache.delete(spaceId);
}

export function getCachedInbox(): InboxData | undefined {
  return inboxCache?.data;
}

export function setCachedInbox(data: InboxData, expectedEpoch?: number): void {
  if (expectedEpoch !== undefined && expectedEpoch !== cacheEpoch) return;
  inboxCache = { data, fetchedAt: Date.now() };
}

export function getCachedSkills(): Skill[] | undefined {
  return skillsCache?.data;
}

export function setCachedSkills(data: Skill[], expectedEpoch?: number): void {
  if (expectedEpoch !== undefined && expectedEpoch !== cacheEpoch) return;
  skillsCache = { data, fetchedAt: Date.now() };
}

export function getCachedCompliance():
  | { crossings: WallCrossing[]; releases: ReleaseRequest[] }
  | undefined {
  return complianceCache
    ? { crossings: complianceCache.crossings, releases: complianceCache.releases }
    : undefined;
}

export function setCachedCompliance(
  crossings: WallCrossing[],
  releases: ReleaseRequest[],
  expectedEpoch?: number,
): void {
  if (expectedEpoch !== undefined && expectedEpoch !== cacheEpoch) return;
  complianceCache = { crossings, releases, fetchedAt: Date.now() };
}

export function getCachedAdmin(): AdminCacheEntry | undefined {
  return adminCache;
}

export function setCachedAdmin(
  entry: Omit<AdminCacheEntry, "fetchedAt">,
  expectedEpoch?: number,
): void {
  if (expectedEpoch !== undefined && expectedEpoch !== cacheEpoch) return;
  adminCache = { ...entry, fetchedAt: Date.now() };
}

export function prefetchSpace(spaceId: string): void {
  if (!spaceId) return;
  const existing = spaceCache.get(spaceId);
  if (
    existing?.space &&
    existing?.messages &&
    Date.now() - existing.fetchedAt < PREFETCH_FRESH_MS
  ) {
    return;
  }
  const key = `space:${spaceId}`;
  if (inflightPrefetch.has(key)) return;
  const ep = cacheEpoch;
  const job = Promise.allSettled([
    api.space(spaceId).then((s) => setCachedSpace(spaceId, { space: s }, ep)),
    api.messages(spaceId).then((m) => setCachedSpace(spaceId, { messages: m }, ep)),
    api.spaceTasks(spaceId).then((t) => setCachedSpace(spaceId, { tasks: t }, ep)),
    api.artifacts(spaceId).then((f) => setCachedSpace(spaceId, { files: f }, ep)),
    api.memories(spaceId).then((mem) => setCachedSpace(spaceId, { memories: mem }, ep)),
  ]).then(() => undefined);
  inflightPrefetch.set(key, job);
  void job.finally(() => {
    if (inflightPrefetch.get(key) === job) inflightPrefetch.delete(key);
  });
}

export function prefetchInbox(): void {
  if (inboxCache && Date.now() - inboxCache.fetchedAt < PREFETCH_FRESH_MS) return;
  const key = "view:inbox";
  if (inflightPrefetch.has(key)) return;
  const ep = cacheEpoch;
  const job = api
    .inbox()
    .then((d) => setCachedInbox(d, ep))
    .catch(() => undefined);
  inflightPrefetch.set(key, job);
  void job.finally(() => {
    if (inflightPrefetch.get(key) === job) inflightPrefetch.delete(key);
  });
}

export function prefetchSkills(): void {
  if (skillsCache && Date.now() - skillsCache.fetchedAt < PREFETCH_FRESH_MS) return;
  const key = "view:skills";
  if (inflightPrefetch.has(key)) return;
  const ep = cacheEpoch;
  const job = api
    .skills(undefined, true)
    .then((d) => setCachedSkills(d, ep))
    .catch(() => undefined);
  inflightPrefetch.set(key, job);
  void job.finally(() => {
    if (inflightPrefetch.get(key) === job) inflightPrefetch.delete(key);
  });
}

export function prefetchCompliance(): void {
  if (complianceCache && Date.now() - complianceCache.fetchedAt < PREFETCH_FRESH_MS)
    return;
  const key = "view:compliance";
  if (inflightPrefetch.has(key)) return;
  const ep = cacheEpoch;
  const job = Promise.all([api.wallCrossings(), api.releases()])
    .then(([wc, rel]) => setCachedCompliance(wc, rel, ep))
    .catch(() => undefined);
  inflightPrefetch.set(key, job);
  void job.finally(() => {
    if (inflightPrefetch.get(key) === job) inflightPrefetch.delete(key);
  });
}

export function prefetchAdmin(canPlat: boolean, mayManageKeys: boolean): void {
  if (adminCache && Date.now() - adminCache.fetchedAt < PREFETCH_FRESH_MS) return;
  const key = "view:admin";
  if (inflightPrefetch.has(key)) return;
  const ep = cacheEpoch;
  const job = Promise.all([
    api.approvalPolicies(),
    api.playbooks(),
    api.schedules(),
    api.divisions(),
    canPlat ? api.platformConfig() : Promise.resolve(undefined),
    canPlat ? api.platformConfigHistory() : Promise.resolve([]),
    canPlat ? api.connectors() : Promise.resolve([]),
    api.channelBindings(),
    api.adminDivisionSpaces(),
    mayManageKeys ? api.providerSecrets() : Promise.resolve(undefined),
  ])
    .then(([policies, playbooks, schedules, divisions, platform, platformHistory, connectors, bindings, adminDivSpaces, secrets]) =>
      setCachedAdmin(
        { policies, playbooks, schedules, divisions, platform, platformHistory, connectors, bindings, adminDivSpaces, secrets },
        ep,
      ),
    )
    .catch(() => undefined);
  inflightPrefetch.set(key, job);
  void job.finally(() => {
    if (inflightPrefetch.get(key) === job) inflightPrefetch.delete(key);
  });
}

export class ApiError extends Error {
  status: number;
  detail: any;
  constructor(status: number, message: string, detail?: any) {
    super(message);
    this.status = status;
    this.detail = detail;
  }
}

export function authHeaders(): Record<string, string> {
  const headers: Record<string, string> = {};
  const tok = bearerToken();
  if (tok) {
    headers["Authorization"] = `Bearer ${tok}`;
    const gtok = graphToken();
    if (gtok) headers["X-MS-Token-AAD-Access-Token"] = gtok;
    return headers;
  }
  const who = signedInAs();
  if (who) headers["X-Conclave-User"] = who;
  return headers;
}

/** One JSON call to the edge API with sign-in and error handling. Feature modules in lib/ build on this. */
export async function req<T>(
  method: string,
  path: string,
  body?: unknown,
  signal?: AbortSignal,
): Promise<T> {
  const headers = authHeaders();
  if (body !== undefined) headers["Content-Type"] = "application/json";
  const r = await fetch(path, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
    signal,
  });
  if (!r.ok) {
    let message = r.statusText;
    let rawDetail: any;
    try {
      const d = await r.json();
      rawDetail = d.detail;
      message =
        typeof d.detail === "string"
          ? d.detail
          : Array.isArray(d.detail) // the fields that were wrong
            ? d.detail.map((x: { loc?: unknown[]; msg?: string }) => `${x.loc?.at(-1) ?? "Input"}: ${x.msg ?? "not valid"}`).join(". ")
            : (d.detail?.reason ?? JSON.stringify(d.detail));
    } catch {
      /* keep statusText */
    }
    throw new ApiError(r.status, message, rawDetail);
  }
  return (r.status === 204 ? undefined : await r.json()) as T;
}

export const api = {
  authConfig: () => req<{ mode: "dev" | "alb" | "entra" }>("GET", "/api/auth/config"),
  me: () => req<Person>("GET", "/api/me"),
  preferences: () => req<UserPreferences>("GET", "/api/preferences"),
  updatePreferences: (patch: UserPreferencesPatch) =>
    req<UserPreferences>("PATCH", "/api/preferences", patch),
  people: (q = "") =>
    req<Person[]>("GET", `/api/people?q=${encodeURIComponent(q)}`),
  inbox: () => req<InboxData>("GET", "/api/inbox"),
  spaces: (includeArchived = false) =>
    req<Space[]>(
      "GET",
      `/api/spaces${includeArchived ? "?include_archived=true" : ""}`,
    ),
  newPersonalSession: (name = "New session") =>
    req<Space>("POST", "/api/personal/sessions", { name }),
  forkSpace: (
    spaceId: string,
    body: { up_to_message_id: string; name?: string },
  ) =>
    req<
      Space & {
        copied_messages: number;
        copied_artifacts: number;
        copied_memories: number;
        source_space_id: string;
        up_to_message_id: string;
      }
    >("POST", `/api/spaces/${encodeURIComponent(spaceId)}/fork`, body),
  /** The pages of a file that were read from a picture of them. */
  scannedPages: (spaceId: string, artifactId: string) =>
    req<{ pages: number[] }>("GET", `/api/spaces/${spaceId}/files/${artifactId}/scanned-pages`),
  scannedLines: (spaceId: string, artifactId: string, page: number) =>
    req<{ lines: ScannedLine[] }>("GET", `/api/spaces/${spaceId}/files/${artifactId}/scanned-pages?page=${page}`),
  updateSpace: (id: string, patch: { name?: string; archived?: boolean }) =>
    req<Space>("PATCH", `/api/spaces/${encodeURIComponent(id)}`, patch),
  space: (id: string) => req<SpaceDetail>("GET", `/api/spaces/${id}`),
  checkInvite: (
    candidate: string,
    existing_members: string[] = [],
    space_id?: string,
  ) =>
    req<{ allowed: boolean; reason: string | null }>(
      "POST",
      "/api/spaces/check-invite",
      { candidate, existing_members, space_id },
    ),
  newRoom: (name: string, members: string[]) =>
    req<{ space_id: string }>("POST", "/api/spaces", { name, members }),
  join: (id: string) => req<unknown>("POST", `/api/spaces/${id}/join`),
  invite: (id: string, principal_id: string) =>
    req<unknown>("POST", `/api/spaces/${id}/members`, { principal_id }),
  leave: (id: string) => req<unknown>("DELETE", `/api/spaces/${id}/members/me`),
  resetPythonSession: (spaceId: string, threadRootId?: string | null) =>
    req<{ ok: boolean }>(
      "POST",
      `/api/spaces/${encodeURIComponent(spaceId)}/python-session/reset`,
      { thread_root_id: threadRootId ?? null },
    ),
  messages: (id: string, threadRootId?: string) =>
    req<Message[]>(
      "GET",
      `/api/spaces/${id}/messages${threadRootId ? `?thread_root_id=${encodeURIComponent(threadRootId)}` : ""}`,
    ),
  post: (id: string, text: string, thread_root_id?: string) =>
    req<{ message_id: string }>(
      "POST",
      `/api/spaces/${id}/messages`,
      thread_root_id ? { text, thread_root_id } : { text },
    ),
  shareMessage: (messageId: string, target_space_id: string) =>
    req<{ message_id: string; space_id: string; epoch: number }>(
      "POST",
      `/api/messages/${messageId}/share`,
      { target_space_id },
    ),
  startRun: (
    id: string,
    prompt: string,
    thread_root_id?: string,
    artifact_ids?: string[],
    role?: string,
    opts?: {
      model_id?: string | null;
      thinking_level?: ThinkingLevel | null;
      check_answer?: boolean;
    },
  ) =>
    req<{ task_id: string }>("POST", `/api/spaces/${id}/runs`, {
      prompt,
      ...(role ? { role } : {}),
      ...(thread_root_id ? { thread_root_id } : {}),
      ...(artifact_ids?.length ? { artifact_ids } : {}),
      ...(opts?.model_id ? { model_id: opts.model_id } : {}),
      ...(opts?.thinking_level ? { thinking_level: opts.thinking_level } : {}),
      ...(opts?.check_answer ? { check_answer: true } : {}),
    }),
  async models(force = false): Promise<ModelsCatalog> {
    if (!force && modelsCache && Date.now() - modelsCache.fetchedAt < MODELS_FRESH_MS) {
      return modelsCache.data;
    }
    const ep = cacheEpoch;
    const data = await req<ModelsCatalog>("GET", "/api/models");
    if (ep === cacheEpoch) {
      modelsCache = { data, fetchedAt: Date.now() };
    }
    return data;
  },
  async uploadFile(
    spaceId: string,
    file: File,
    opts?: { postMessage?: boolean; caption?: string },
  ): Promise<UploadedFile> {
    const fd = new FormData();
    fd.append("file", file, file.name);
    fd.append("post_message", String(opts?.postMessage ?? true));
    if (opts?.caption) fd.append("caption", opts.caption);
    const headers = authHeaders();
    const r = await fetch(`/api/spaces/${spaceId}/files`, {
      method: "POST",
      headers,
      body: fd,
    });
    if (!r.ok) {
      let message = r.statusText;
      try {
        const d = await r.json();
        message = typeof d.detail === "string" ? d.detail : JSON.stringify(d.detail);
      } catch {
        /* keep statusText */
      }
      throw new ApiError(r.status, message);
    }
    return (await r.json()) as UploadedFile;
  },
  previewFile: (spaceId: string, artifactId: string, page?: number | null) =>
    req<FilePreview>(
      "GET",
      `/api/spaces/${spaceId}/files/${artifactId}/preview${page && page >= 1 ? `?page=${encodeURIComponent(String(page))}` : ""}`,
    ),
  spaceTasks: (spaceId: string) =>
    req<SpaceTaskSummary[]>("GET", `/api/spaces/${encodeURIComponent(spaceId)}/tasks`),
  run: (taskId: string) => req<RunState>("GET", `/api/runs/${taskId}`),
  taskDetails: (taskId: string) =>
    req<TaskDetails>("GET", `/api/runs/${taskId}/details`),
  steerRun: (taskId: string, text: string, mode?: "steer" | "follow_up") =>
    req<{ steered: boolean; steer: TaskSteer }>(
      "POST",
      `/api/runs/${taskId}/steer`,
      mode ? { text, mode } : { text },
    ),
  cancelRun: (taskId: string) =>
    req<unknown>("POST", `/api/runs/${taskId}/cancel`),
  approvals: (status?: string) =>
    req<Approval[]>(
      "GET",
      `/api/approvals${status ? `?status=${encodeURIComponent(status)}` : ""}`,
    ),
  approval: (id: string) => req<Approval>("GET", `/api/approvals/${id}`),
  decide: (id: string, allow: boolean, reason?: string) =>
    req<Approval>(
      "POST",
      `/api/approvals/${id}`,
      reason?.trim() ? { allow, reason: reason.trim() } : { allow },
    ),
  artifacts: (id: string) =>
    req<Artifact[]>("GET", `/api/spaces/${id}/artifacts`),
  wallCrossings: (status?: string) =>
    req<WallCrossing[]>(
      "GET",
      `/api/wall-crossings${status ? `?status=${encodeURIComponent(status)}` : ""}`,
    ),
  requestWallCrossing: (
    principal_id: string,
    space_id: string,
    purpose: string,
    duration_hours = 72,
  ) =>
    req<WallCrossing>("POST", "/api/wall-crossings", {
      principal_id,
      space_id,
      purpose,
      duration_hours,
    }),
  decideWallCrossing: (id: string, allow: boolean, duration_hours?: number) =>
    req<WallCrossing>("POST", `/api/wall-crossings/${id}/decide`, {
      allow,
      duration_hours,
    }),
  revokeWallCrossing: (id: string) =>
    req<WallCrossing>("POST", `/api/wall-crossings/${id}/revoke`),
  releases: (status?: string) =>
    req<ReleaseRequest[]>(
      "GET",
      `/api/releases${status ? `?status=${encodeURIComponent(status)}` : ""}`,
    ),
  requestRelease: (
    source_message_id: string,
    target_space_id: string,
    redacted_text: string,
    justification: string,
  ) =>
    req<ReleaseRequest>("POST", "/api/releases", {
      source_message_id,
      target_space_id,
      redacted_text,
      justification,
    }),
  decideRelease: (id: string, allow: boolean) =>
    req<ReleaseRequest>("POST", `/api/releases/${id}/decide`, { allow }),
  lineage: (params: {
    message_id?: string;
    artifact_id?: string;
    task_id?: string;
    approval_id?: string;
  }) => {
    const q = new URLSearchParams();
    for (const [k, v] of Object.entries(params)) if (v) q.set(k, v);
    return req<LineageGraph>("GET", `/api/lineage?${q.toString()}`);
  },
  auditExports: () => req<AuditExport[]>("GET", "/api/audit/exports"),
  auditExportNow: () =>
    req<AuditExport & { exported: boolean }>("POST", "/api/audit/export"),
  auditVerify: () =>
    req<{
      valid: boolean;
      checked: number;
      head_hash?: string;
      error?: string;
    }>("GET", "/api/audit/verify"),
  auditEvents: (params?: {
    stream?: string;
    op?: string;
    record_id?: string;
    q?: string;
    exported?: boolean;
    limit?: number;
    offset?: number;
  }) => {
    const q = new URLSearchParams();
    if (params?.stream) q.set("stream", params.stream);
    if (params?.op) q.set("op", params.op);
    if (params?.record_id) q.set("record_id", params.record_id);
    if (params?.q) q.set("q", params.q);
    if (params?.exported !== undefined) q.set("exported", String(params.exported));
    if (params?.limit) q.set("limit", String(params.limit));
    if (params?.offset) q.set("offset", String(params.offset));
    const qs = q.toString();
    return req<{ events: AuditEventRow[]; streams: string[]; limit: number; offset: number }>(
      "GET",
      `/api/audit/events${qs ? `?${qs}` : ""}`,
    );
  },
  auditTokenMints: (params?: {
    task_id?: string;
    tool?: string;
    decision?: string;
    principal_id?: string;
    space_id?: string;
    limit?: number;
  }) => {
    const q = new URLSearchParams();
    if (params?.task_id) q.set("task_id", params.task_id);
    if (params?.tool) q.set("tool", params.tool);
    if (params?.decision) q.set("decision", params.decision);
    if (params?.principal_id) q.set("principal_id", params.principal_id);
    if (params?.space_id) q.set("space_id", params.space_id);
    if (params?.limit) q.set("limit", String(params.limit));
    const qs = q.toString();
    return req<{ mints: TokenMintRow[]; summary: { allowed: number; denied: number } }>(
      "GET",
      `/api/audit/token-mints${qs ? `?${qs}` : ""}`,
    );
  },
  auditEntitlements: (params?: {
    principal_id?: string;
    group_id?: string;
    op?: string;
    limit?: number;
  }) => {
    const q = new URLSearchParams();
    if (params?.principal_id) q.set("principal_id", params.principal_id);
    if (params?.group_id) q.set("group_id", params.group_id);
    if (params?.op) q.set("op", params.op);
    if (params?.limit) q.set("limit", String(params.limit));
    const qs = q.toString();
    return req<{ events: EntitlementEventRow[] }>(
      "GET",
      `/api/audit/entitlements${qs ? `?${qs}` : ""}`,
    );
  },
  barrierConflicts: () => req<BarrierConflict[]>("GET", "/api/barriers/conflicts"),
  addBarrierConflict: (body: { barrier_a: string; barrier_b: string; description?: string }) =>
    req<BarrierConflict>("POST", "/api/barriers/conflicts", body),
  deleteBarrierConflict: (barrier_a: string, barrier_b: string) =>
    req<{ deleted: boolean; barrier_a: string; barrier_b: string }>(
      "DELETE",
      `/api/barriers/conflicts?barrier_a=${encodeURIComponent(barrier_a)}&barrier_b=${encodeURIComponent(barrier_b)}`,
    ),
  platformConfig: () => req<PlatformConfig>("GET", "/api/config/platform"),
  platformConfigHistory: () =>
    req<PlatformConfig[]>("GET", "/api/config/platform/history"),
  updatePlatformConfig: async (body: Record<string, any>) => {
    const res = await req<PlatformConfig>("POST", "/api/config/platform", body);
    invalidateModelsCache();
    return res;
  },
  providerSecrets: () =>
    req<Record<string, ProviderSecretStatus>>("GET", "/api/admin/provider-secrets"),
  setProviderSecret: (
    provider: "openrouter",
    api_key: string,
    reason = "Updated OpenRouter API key",
  ) =>
    req<ProviderSecretStatus>("PUT", `/api/admin/provider-secrets/${provider}`, {
      api_key,
      reason,
    }),
  deleteProviderSecret: (provider: "openrouter") =>
    req<ProviderSecretStatus>("DELETE", `/api/admin/provider-secrets/${provider}`),
  connectors: () => req<ConnectorConfig[]>("GET", "/api/connectors"),
  saveConnector: (body: Record<string, any>) =>
    req<ConnectorConfig>("POST", "/api/connectors", body),
  deleteConnector: (serverId: string) =>
    req<{ deleted: boolean; server_id: string }>(
      "DELETE",
      `/api/connectors/${encodeURIComponent(serverId)}`,
    ),
  setConnectorSecret: (
    serverId: string,
    token: string,
    reason = "Updated connector bearer secret",
  ) =>
    req<{
      server_id: string;
      has_secret: boolean;
      secret_hint: string;
      updated_by?: string | null;
      updated_at?: string | null;
    }>("PUT", `/api/connectors/${encodeURIComponent(serverId)}/secret`, {
      token,
      reason,
    }),
  deleteConnectorSecret: (serverId: string) =>
    req<{ server_id: string; has_secret: boolean; secret_hint: string }>(
      "DELETE",
      `/api/connectors/${encodeURIComponent(serverId)}/secret`,
    ),
  refreshConnector: (serverId: string) =>
    req<ConnectorRefreshResult>(
      "POST",
      `/api/connectors/${encodeURIComponent(serverId)}/refresh`,
      {},
    ),
  myConnectorConnections: () =>
    req<UserConnectorConnection[]>("GET", "/api/connectors/my-connections"),
  setMyConnectorToken: (serverId: string, token: string, expiresAt?: string) =>
    req<{ server_id: string; connected: boolean; key_hint: string }>(
      "PUT",
      `/api/connectors/${encodeURIComponent(serverId)}/my-token`,
      { token, ...(expiresAt ? { expires_at: expiresAt } : {}) },
    ),
  clearMyConnectorToken: (serverId: string) =>
    req<{ server_id: string; connected: boolean }>(
      "DELETE",
      `/api/connectors/${encodeURIComponent(serverId)}/my-token`,
    ),
  eventSources: () => req<EventSource[]>("GET", "/api/event-sources"),
  upsertEventSource: (body: Record<string, any>) =>
    req<EventSource>("POST", "/api/event-sources", body),
  deleteEventSource: (sourceId: string) =>
    req<{ deleted: boolean }>("DELETE", `/api/event-sources/${encodeURIComponent(sourceId)}`),
  setEventSourceSecret: (sourceId: string, secret: string) =>
    req<{ source_id: string; has_secret: boolean; secret_hint: string }>(
      "PUT",
      `/api/event-sources/${encodeURIComponent(sourceId)}/secret`,
      { secret },
    ),
  clearEventSourceSecret: (sourceId: string) =>
    req<{ source_id: string; has_secret: boolean }>(
      "DELETE",
      `/api/event-sources/${encodeURIComponent(sourceId)}/secret`,
    ),
  busEvents: (params?: { event_type?: string; source_id?: string; limit?: number }) => {
    const sp = new URLSearchParams();
    if (params?.event_type) sp.set("event_type", params.event_type);
    if (params?.source_id) sp.set("source_id", params.source_id);
    if (params?.limit) sp.set("limit", String(params.limit));
    const qs = sp.toString();
    return req<BusEvent[]>("GET", `/api/bus-events${qs ? `?${qs}` : ""}`);
  },
  workflows: (params?: { scope?: string; space_id?: string }) => {
    const sp = new URLSearchParams();
    if (params?.scope) sp.set("scope", params.scope);
    if (params?.space_id) sp.set("space_id", params.space_id);
    const qs = sp.toString();
    return req<WorkflowAgent[]>("GET", `/api/workflows${qs ? `?${qs}` : ""}`);
  },
  createWorkflow: (body: Record<string, any>) =>
    req<WorkflowAgent>("POST", "/api/workflows", body),
  patchWorkflow: (workflowId: string, body: Record<string, any>) =>
    req<WorkflowAgent>("PATCH", `/api/workflows/${encodeURIComponent(workflowId)}`, body),
  deleteWorkflow: (workflowId: string) =>
    req<{ deleted: boolean }>("DELETE", `/api/workflows/${encodeURIComponent(workflowId)}`),
  instantiateWorkflow: (workflowId: string, body: Record<string, any>) =>
    req<WorkflowAgent>(
      "POST",
      `/api/workflows/${encodeURIComponent(workflowId)}/instantiate`,
      body,
    ),
  runWorkflow: (workflowId: string, input = "") =>
    req<WorkflowRun>("POST", `/api/workflows/${encodeURIComponent(workflowId)}/run`, { input }),
  workflowRuns: (workflowId: string, limit = 25) =>
    req<WorkflowRun[]>(
      "GET",
      `/api/workflows/${encodeURIComponent(workflowId)}/runs?limit=${limit}`,
    ),
  workflowState: (workflowId: string) =>
    req<WorkflowStateEntry[]>(
      "GET",
      `/api/workflows/${encodeURIComponent(workflowId)}/state`,
    ),
  digest: (params?: { min_score?: number; status?: string; limit?: number }) => {
    const sp = new URLSearchParams();
    if (params?.min_score !== undefined) sp.set("min_score", String(params.min_score));
    if (params?.status) sp.set("status", params.status);
    if (params?.limit) sp.set("limit", String(params.limit));
    const qs = sp.toString();
    return req<DigestResponse>("GET", `/api/digest${qs ? `?${qs}` : ""}`);
  },
  updateDigestItem: (itemId: string, status: "active" | "saved" | "dismissed" | "acted") =>
    req<{ ok: boolean; item_id: string; status: string }>(
      "PATCH",
      `/api/digest/${encodeURIComponent(itemId)}`,
      { status },
    ),
  divisions: () => req<Division[]>("GET", "/api/divisions"),
  patchDivision: (id: string, body: Record<string, any>) =>
    req<Division>("PATCH", `/api/divisions/${id}`, body),
  createDivisionSpace: (divisionId: string, body: Record<string, any>) =>
    req<{ space_id: string; epoch: number }>(
      "POST",
      `/api/divisions/${divisionId}/spaces`,
      body,
    ),
  previewAdmission: (spaceId: string, body: Record<string, any>) =>
    req<{
      current_members: number;
      would_remove_count: number;
      running_tasks_to_cancel: number;
      permitted_labels_before: number;
      permitted_labels_after: number;
    }>("POST", `/api/spaces/${spaceId}/admission/preview`, body),
  updateAdmission: (spaceId: string, body: Record<string, any>) =>
    req<{ space_id: string; epoch: number; removed_count: number }>(
      "PATCH",
      `/api/spaces/${spaceId}/admission`,
      body,
    ),
  approvalPolicies: () =>
    req<ApprovalPolicy[]>("GET", "/api/approval-policies"),
  saveApprovalPolicy: (body: Record<string, any>) =>
    req<ApprovalPolicy>("POST", "/api/approval-policies", body),
  toggleApprovalPolicy: (id: string, enabled: boolean) =>
    req<ApprovalPolicy>("PATCH", `/api/approval-policies/${id}`, { enabled }),
  deleteApprovalPolicy: (id: string) =>
    req<{ deleted: boolean; policy_id: string }>(
      "DELETE",
      `/api/approval-policies/${encodeURIComponent(id)}`,
    ),
  simulateApproval: (body: Record<string, any>) =>
    req<{
      required: boolean;
      matched_policies: {
        policy_id: string;
        name: string;
        owner_tier: string;
      }[];
      stages: { role: string; division_id?: string }[];
    }>("POST", "/api/policies/simulate-approval", body),
  playbooks: () => req<Playbook[]>("GET", "/api/playbooks"),
  createPlaybook: (body: Record<string, any>) =>
    req<Playbook>("POST", "/api/playbooks", body),
  togglePlaybookSchedule: (id: string, schedule_enabled: boolean) =>
    req<Playbook>("PATCH", `/api/playbooks/${id}/schedule`, {
      schedule_enabled,
    }),
  runPlaybook: (id: string, space_id?: string, input = "") =>
    req<{ task_id: string; run_id?: string }>(
      "POST",
      `/api/playbooks/${id}/run`,
      {
        space_id,
        input,
      },
    ),
  schedules: () => req<ScheduleStatus[]>("GET", "/api/schedules"),
  triggerPlaybookSchedule: (id: string) =>
    req<{ triggered: boolean; schedule_id: string }>(
      "POST",
      `/api/playbooks/${id}/trigger-schedule`,
    ),
  playbookRuns: (id: string) =>
    req<PlaybookRun[]>("GET", `/api/playbooks/${id}/runs`),
  citation: (params: {
    server: string;
    object_ref: string;
    message_id?: string;
    task_id?: string;
  }) => {
    const q = new URLSearchParams({
      server: params.server,
      object_ref: params.object_ref,
    });
    if (params.message_id) q.set("message_id", params.message_id);
    if (params.task_id) q.set("task_id", params.task_id);
    return req<CitationEvidence>("GET", `/api/citations?${q}`);
  },
  adminDivisionSpaces: () => req<Space[]>("GET", "/api/admin/division-spaces"),
  channelBindings: (spaceId?: string) =>
    req<ChannelBinding[]>(
      "GET",
      `/api/channel-bindings${spaceId ? `?space_id=${encodeURIComponent(spaceId)}` : ""}`,
    ),
  createChannelBinding: (body: Record<string, any>) =>
    req<ChannelBinding>("POST", "/api/channel-bindings", body),
  patchChannelBinding: (id: string, body: Record<string, any>) =>
    req<ChannelBinding>("PATCH", `/api/channel-bindings/${id}`, body),
  deleteChannelBinding: (id: string) =>
    req<{ deleted: boolean }>("DELETE", `/api/channel-bindings/${id}`),
  confirmChannelLink: (id: string, externalUserId: string) =>
    req<{ confirmed: boolean }>(
      "POST",
      `/api/channel-bindings/${id}/confirm-link`,
      { external_user_id: externalUserId },
    ),
  rotateChannelSecret: (id: string) =>
    req<{ binding_id: string; signing_secret: string }>(
      "POST",
      `/api/channel-bindings/${id}/rotate-secret`,
      {},
    ),
  channelDeliveries: (id: string) =>
    req<ChannelDelivery[]>("GET", `/api/channel-bindings/${id}/deliveries`),
  memories: (spaceId: string) =>
    req<RoomMemory[]>("GET", `/api/spaces/${spaceId}/memories`),
  createMemory: (
    spaceId: string,
    body: { title?: string; body?: string; source_message_id?: string; task_id?: string },
  ) => req<RoomMemory>("POST", `/api/spaces/${spaceId}/memories`, body),
  deleteMemory: (spaceId: string, memoryId: string) =>
    req<{ deleted: boolean }>("DELETE", `/api/spaces/${spaceId}/memories/${memoryId}`),
  skills: (spaceId?: string, includeDisabled = false) => {
    const q = new URLSearchParams();
    if (spaceId) q.set("space_id", spaceId);
    if (includeDisabled) q.set("include_disabled", "true");
    const qs = q.toString();
    return req<Skill[]>("GET", `/api/skills${qs ? `?${qs}` : ""}`);
  },
  createSkill: (body: Record<string, any>) => req<Skill>("POST", "/api/skills", body),
  patchSkill: (skillId: string, body: Record<string, any>) =>
    req<Skill>("PATCH", `/api/skills/${skillId}`, body),
  deleteSkill: (skillId: string) =>
    req<{ deleted: boolean }>("DELETE", `/api/skills/${skillId}`),
  resolveSkill: (spaceId: string, slug: string) =>
    req<Skill>("POST", `/api/spaces/${spaceId}/skills/resolve`, { slug }),
  runSkill: (
    skillId: string,
    body: {
      space_id: string;
      values?: Record<string, string>;
      extra_note?: string;
      thread_root_id?: string;
      artifact_ids?: string[];
      model_id?: string | null;
      thinking_level?: ThinkingLevel | null;
    },
  ) =>
    req<{ task_id: string; workflow_id: string; epoch: number; skill_slug: string; skill_name: string }>(
      "POST",
      `/api/skills/${skillId}/run`,
      body,
    ),
  diffFiles: (spaceId: string, leftId: string, rightId: string) =>
    req<DiffResult>(
      "GET",
      `/api/spaces/${spaceId}/diff/files?left_id=${encodeURIComponent(leftId)}&right_id=${encodeURIComponent(rightId)}`,
    ),
  diffArtifacts: (spaceId: string, leftId: string, rightId: string) =>
    req<DiffResult>(
      "GET",
      `/api/spaces/${spaceId}/diff/artifacts?left_id=${encodeURIComponent(leftId)}&right_id=${encodeURIComponent(rightId)}`,
    ),
  diffPlaybookRuns: (playbookId: string, leftRunId: string, rightRunId: string) =>
    req<DiffResult>(
      "GET",
      `/api/playbooks/${encodeURIComponent(playbookId)}/diff?left_run_id=${encodeURIComponent(leftRunId)}&right_run_id=${encodeURIComponent(rightRunId)}`,
    ),
  artifactDetail: (spaceId: string, artifactId: string) =>
    req<ArtifactDetail>(
      "GET",
      `/api/spaces/${encodeURIComponent(spaceId)}/artifacts/${encodeURIComponent(artifactId)}`,
    ),
  agentModes: () => req<{ id: string; label: string; instructions: string }[]>("GET", "/api/agent-modes"),
  async artifactBytes(
    artifactId: string,
  ): Promise<{ bytes: ArrayBuffer; contentType: string }> {
    const headers = authHeaders();
    const r = await fetch(`/api/artifacts/${encodeURIComponent(artifactId)}/content`, {
      headers,
    });
    if (!r.ok) {
      throw new ApiError(r.status, "You can't open this artifact.");
    }
    return {
      bytes: await r.arrayBuffer(),
      contentType: r.headers.get("content-type") ?? "application/octet-stream",
    };
  },
  async saveArtifactVersion(
    spaceId: string,
    artifactId: string,
    file: Blob,
    filename: string,
    note = "",
    postMessage = true,
    onlyIfLatest = false,
  ): Promise<Artifact> {
    const fd = new FormData();
    fd.append("file", file, filename);
    fd.append("note", note);
    fd.append("post_message", String(postMessage));
    fd.append("only_if_latest", String(onlyIfLatest));
    const headers = authHeaders();
    const r = await fetch(
      `/api/spaces/${encodeURIComponent(spaceId)}/artifacts/${encodeURIComponent(artifactId)}/versions`,
      { method: "POST", headers, body: fd },
    );
    if (!r.ok) {
      let message = r.statusText;
      let rawDetail: any;
      try {
        const d = await r.json();
        rawDetail = d.detail;
        message =
          typeof d.detail === "string"
            ? d.detail
            : Array.isArray(d.detail) // the fields that were wrong
            ? d.detail.map((x: { loc?: unknown[]; msg?: string }) => `${x.loc?.at(-1) ?? "Input"}: ${x.msg ?? "not valid"}`).join(". ")
            : (d.detail?.reason ?? JSON.stringify(d.detail));
      } catch {
        /* keep statusText */
      }
      throw new ApiError(r.status, message, rawDetail);
    }
    return (await r.json()) as Artifact;
  },
  addArtifactComment: (
    spaceId: string,
    artifactId: string,
    body: string,
    anchor: Record<string, any> = {},
  ) =>
    req<ArtifactComment>(
      "POST",
      `/api/spaces/${encodeURIComponent(spaceId)}/artifacts/${encodeURIComponent(artifactId)}/comments`,
      { body, anchor },
    ),
  updateArtifactComment: (
    spaceId: string,
    artifactId: string,
    commentId: string,
    status: "open" | "resolved",
  ) =>
    req<ArtifactComment>(
      "PATCH",
      `/api/spaces/${encodeURIComponent(spaceId)}/artifacts/${encodeURIComponent(artifactId)}/comments/${encodeURIComponent(commentId)}`,
      { status },
    ),
  reviseArtifactWithAgent: (
    spaceId: string,
    artifactId: string,
    body: {
      instruction: string;
      role?: "lead" | "analyst" | "researcher" | "reviewer";
      include_open_comments?: boolean;
      runtime_error?: string;
      selected_elements?: Array<{ id: string; type: string; label?: string }>;
    },
  ) =>
    req<{ task_id: string }>(
      "POST",
      `/api/spaces/${encodeURIComponent(spaceId)}/artifacts/${encodeURIComponent(artifactId)}/revise`,
      body,
    ),
  async download(a: { artifact_id: string; name: string }) {
    const headers = authHeaders();
    const r = await fetch(`/api/artifacts/${a.artifact_id}`, { headers });
    if (!r.ok) throw new ApiError(r.status, "You can't open this file.");
    const url = URL.createObjectURL(await r.blob());
    const link = Object.assign(document.createElement("a"), {
      href: url,
      download: a.name,
    });
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  },
};

export type LiveUpdate = {
  messages?: Message[];
  approvals?: Approval[];
  files?: Artifact[];
  memories?: RoomMemory[];
  presence?: PresenceViewer[];
  typing?: PresenceViewer[];
  stream?: StreamEvent;
  event?: string;
  space_event?: { kind: string; epoch?: number };
  reconnected?: boolean;
  closedCode?: number;
};

export type LiveHandle = {
  close: () => void;
  reconnect: () => void;
  sendTyping: (typing: boolean, threadRootId?: string | null) => void;
};

/** New messages, files, pinned memories, approvals, presence, typing, and live token/activity stream frames. */
export function live(
  spaceId: string,
  onUpdate: (u: LiveUpdate) => void,
): LiveHandle {
  let ws: WebSocket | undefined;
  let stopped = false;
  let retry: number | undefined;
  let openedOnce = false;
  let unanswered: number | undefined;
  const open = () => {
    window.clearTimeout(retry);
    window.clearTimeout(unanswered);
    retry = undefined;
    unanswered = undefined;
    const proto = location.protocol === "https:" ? "wss" : "ws";
    const wsProtos = wsAuthProtocols();
    const sock = wsProtos
      ? new WebSocket(`${proto}://${location.host}/api/spaces/${spaceId}/live`, wsProtos)
      : (() => {
          const who = signedInAs();
          return new WebSocket(
            `${proto}://${location.host}/api/spaces/${spaceId}/live${who ? `?as=${encodeURIComponent(who)}` : ""}`,
          );
        })();
    ws = sock;
    sock.onopen = () => {
      if (ws !== sock) return;
      if (openedOnce) onUpdate({ reconnected: true });
      openedOnce = true;
    };
    sock.onmessage = (e) => {
      if (ws !== sock) return;
      window.clearTimeout(unanswered);
      unanswered = undefined;
      try {
        const u = JSON.parse(e.data);
        if (!u.pong) onUpdate(u);
      } catch {
        /* ignore malformed ws frame */
      }
    };
    sock.onclose = (e) => {
      if (ws !== sock) return;
      if (e.code === 4401 || e.code === 4403 || e.code === 4404) {
        if (e.code !== 4401) invalidateSpaceCache(spaceId);
        if (!stopped) onUpdate({ closedCode: e.code });
        return;
      }
      if (!stopped) retry = window.setTimeout(open, 2000);
    };
  };
  open();
  // A tab in the background or a laptop asleep can lose its connection without a word, and its timers run late.
  const back = () => {
    if (stopped || document.visibilityState !== "visible" || !ws) return;
    if (retry !== undefined) return open();
    if (ws.readyState !== WebSocket.OPEN || unanswered !== undefined) return;
    try {
      ws.send(JSON.stringify({ type: "ping" }));
    } catch {
      return open();
    }
    unanswered = window.setTimeout(() => {
      const dead = ws;
      open();
      dead?.close();
    }, 2500);
  };
  document.addEventListener("visibilitychange", back);
  window.addEventListener("online", back);
  return {
    close: () => {
      stopped = true;
      document.removeEventListener("visibilitychange", back);
      window.removeEventListener("online", back);
      window.clearTimeout(retry);
      window.clearTimeout(unanswered);
      ws?.close();
    },
    reconnect: () => {
      if (stopped) return;
      window.clearTimeout(retry);
      const prev = ws;
      ws = undefined;
      try {
        prev?.close();
      } catch {
        /* ignore */
      }
      open();
    },
    sendTyping: (typing: boolean, threadRootId?: string | null) => {
      if (ws && ws.readyState === WebSocket.OPEN) {
        try {
          ws.send(
            JSON.stringify({
              type: "typing",
              typing,
              ...(threadRootId ? { thread_root_id: threadRootId } : {}),
            }),
          );
        } catch {
          /* ignore send failure on closing socket */
        }
      }
    },
  };
}
