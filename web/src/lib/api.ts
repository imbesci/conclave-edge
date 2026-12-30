/** The edge API. Locally the signed-in person is picked on the sign-in screen and sent as a header; on AWS the load
 * balancer signs people in and the browser sends nothing extra. */

import {
  ApiError, authHeaders, clearClientCaches, downloadBlob, enc, getCacheEpoch,
  onClearClientCaches, openWsStream, qs, req, reqForm,
} from "./http";
import type { CatalogServer } from "./tool-choice";
import type { AgentQuestion, QuestionAnswer } from "./questions";

export {
  ApiError, authHeaders, bearerToken, clearClientCaches, downloadBlob, enc,
  exportExcelFile, getCacheEpoch, getServerClockOffsetMs, graphToken, observeServerTime, onClearClientCaches,
  openWsStream, parseApiError, qs, req, reqForm, setBearerToken, setGraphToken, signedInAs,
  signInAs, wsAuthProtocols, type ExcelExportResult, type WsStreamHandle, type WsStreamHandlers,
} from "./http";

export type Space = {
  space_id: string; kind: "personal" | "private" | "division"; name: string; current_epoch: number;
  division_id?: string | null; admission?: string[][]; barriers?: string[];
  label_mode?: "per_person" | "strict" | null; member: boolean;
  active_tasks?: number; pending_approvals?: number; last_activity_at?: string | null;
  last_agent_at?: string | null; activity_state?: "working" | "needs_input" | "idle";
  archived_at?: string | null;
  /** Closed for good (or until reopened): it can be read, not changed. */
  closed?: boolean;
};
export type RoleGrant = { role: "super_admin" | "platform_admin" | "division_admin" | "compliance_admin"; scope_id: string };
export type PermissionGrant = { permission: string; scopes: string[] };
export type Person = {
  principal_id: string; display_name: string; is_compliance?: boolean; roles?: RoleGrant[];
  /** What this person may do and where: "*" is the whole firm. Read it with lib/access. */
  permissions?: PermissionGrant[];
  /** Effective feature flags resolved for this user (default true when omitted). */
  features?: Record<string, boolean>; auth_mode?: "dev" | "alb" | "entra";
};
export type ThemePreference = "light" | "dark" | "system";
export type DensityPreference = "comfortable" | "compact";
export type UserPreferences = {
  principal_id: string; theme: ThemePreference; density: DensityPreference; enter_to_send: boolean;
  default_model: string; default_thinking: ThinkingLevel | ""; extras: Record<string, unknown>;
  updated_at?: string | null;
};
export type UserPreferencesPatch = Partial<
  Pick<UserPreferences, "theme" | "density" | "enter_to_send" | "default_model" | "default_thinking" | "extras">
>;
export type ProviderSecretStatus = {
  configured: boolean; source: "stored" | "env" | "none"; hint: string;
  updated_by?: string | null; updated_at?: string | null;
};
export type Division = {
  division_id: string; display_name: string; group_ids: string[]; enabled_tools: string[];
  label_mode: "per_person" | "strict"; token_budget_per_task: number;
  max_concurrent_tasks_per_room: number; allow_cross_division_rooms: boolean;
};
/** What an admin picks from for one division. */
export type DivisionChoices = {
  groups: {
    group_id: string; display_name: string; people: number; also_in: string[];
    /** False for a name the firm's directory doesn't have. */
    known: boolean;
    /** Rooms that let people in by this group. */
    rooms: string[];
  }[];
  /** Empty for somebody who may not choose information barriers. */
  barriers: string[];
};
export type PooledModel = {
  id: string; name: string; note: string;
  /** The model behind a Bedrock ARN that doesn't say it. */
  base_model?: string;
};
export type ModelPoolProvider = "openrouter" | "bedrock";
export type PlatformConfig = {
  version: number; model_provider?: "" | "scripted" | "bedrock" | "openrouter";
  lead_model: string; specialist_model: string; default_label_mode: "per_person" | "strict";
  max_task_runtime_seconds: number; max_concurrent_tasks_per_room: number; actions_frozen: boolean;
  disabled_servers: string[]; disabled_tools: string[]; export_deny_regex: string;
  verification_floor?: "off" | "on" | "required"; system_prompts?: Record<string, string>;
  model_pools?: Partial<Record<ModelPoolProvider, PooledModel[]>>;
  max_subagent_turns?: number; max_concurrent_subagents?: number;
  lead_thinking_level?: ThinkingLevel; subagent_thinking_level?: ThinkingLevel;
  changed_by?: string; reason?: string; created_at?: string;
};
export type ConnectorCatalogTool = { name: string; description?: string };
export type ConnectorConfig = {
  server_id: string; display_name: string; url: string; description?: string; instructions?: string;
  access_mode?: "read_only" | "read_write"; auth_type?: "broker_jwt" | "bearer_secret" | "user_oauth" | "none";
  oauth_config?: Record<string, any>; allow_shared_room_reads?: boolean; has_secret?: boolean;
  secret_hint?: string; catalog_tools?: ConnectorCatalogTool[]; catalog_version?: number;
  catalog_synced_at?: string | null; catalog_error?: string; enabled: boolean;
  rollout_scope: "global" | "divisions" | "spaces"; allowed_divisions: string[];
  allowed_spaces: string[]; replay_safe_tools: string[]; timeout_seconds: number;
  label_groups?: string[]; is_public_data?: boolean; read_only_tools?: string[];
};
export type UserConnectorConnection = {
  server_id: string; display_name: string; description?: string; access_mode?: "read_only" | "read_write";
  allow_shared_room_reads: boolean; connected: boolean; expired: boolean; key_hint: string;
  expires_at?: string | null; connected_at?: string | null;
};
export type EventSource = {
  source_id: string; display_name: string; kind: "webhook" | "internal" | "mcp_poll";
  auth_mode: "hmac_sha256" | "bearer_secret" | "none"; signature_header: string; timestamp_header: string;
  trust_level: "external_untrusted" | "internal_verified"; mapping: Record<string, string>;
  division_id: string | null; allowed_spaces: string[]; enabled: boolean;
  has_secret?: boolean; secret_hint?: string; created_by?: string; updated_at?: string;
};
export type BusEvent = {
  bus_event_id: string; source_id: string; event_type: string; subject_ref: string;
  space_id: string | null; principal_id: string | null; trust_level: string;
  payload: Record<string, any>; chain_depth: number; dispatched: boolean;
  occurred_at: string; received_at: string;
};
export type WorkflowTrigger = {
  trigger_id?: string; kind: "cron" | "event" | "manual"; cron_expr?: string | null; timezone?: string;
  next_run_at?: string | null; event_pattern?: string; source_filter?: string;
  match_rules?: Record<string, any>; debounce_seconds?: number; max_runs_per_hour?: number;
  concurrency_mode?: "coalesce" | "queue" | "drop"; enabled?: boolean;
};
export type WorkflowRun = {
  run_id: string; workflow_id: string; trigger_id?: string | null; trigger_kind: "cron" | "event" | "manual";
  space_id: string; requested_by: string; task_id?: string | null; status: string; summary: string;
  error: string; untrusted_trigger: boolean; chain_depth: number; started_at: string; completed_at?: string | null;
};
export type WorkflowAgent = {
  workflow_id: string; slug: string; name: string; description: string;
  scope: "template" | "user" | "space" | "division"; template_id?: string | null;
  owner_principal_id?: string | null; division_id?: string | null; space_id?: string | null;
  run_as: "owner" | "space_service"; instructions: string; allowed_tools: string[];
  write_policy: "read_only" | "propose_writes" | "auto_internal";
  approver_mode: "owner" | "division_admin" | "space_member"; output_mode: "room" | "inbox" | "digest";
  model_id: string; thinking_level: string; token_budget?: number | null; enabled: boolean; version: number;
  triggers: WorkflowTrigger[]; last_run?: WorkflowRun | null; agent_made_for?: string | null; // whom an agent wrote it for
  can_manage?: boolean; created_at?: string; updated_at?: string;
};
export type WorkflowStateEntry = {
  state_key: string; value: any; label_ids: number[]; updated_by_task_id?: string | null; updated_at: string;
};
export type DigestItem = {
  item_id: string; space_id: string; space_name: string; space_kind: string;
  principal_id?: string | null; workflow_id?: string | null; task_id?: string | null;
  title: string; summary: string; source_name: string; source_url: string; relevance_score: number;
  tags: string[]; suggested_action: string; suggested_prompt: string;
  status: "active" | "saved" | "dismissed" | "acted"; created_at: string; updated_at: string;
};
export type DigestResponse = {
  items: DigestItem[]; sensitivity: number; saved_sensitivity: number; suppressed_count: number;
};
export type ConnectorRefreshResult = {
  ok: boolean; server_id: string; catalog_version: number; tools: ConnectorCatalogTool[];
  catalog_synced_at: string | null; error: string;
};
export type ApprovalRole = { role_id: string; name: string; holders: Record<string, number> };
export type ApprovalPolicy = {
  policy_id: string; name: string; description: string; owner_tier: "platform" | "compliance" | "division";
  division_id: string | null; space_kind: "personal" | "private" | "division" | null; space_id: string | null;
  tool_pattern: string; require_when_untrusted_only: boolean; label_groups: string[];
  arg_rules: Record<string, any>;
  stages: { role: "requester" | "peer" | "division_admin" | "compliance" | "access_role"; division_id?: string; role_id?: string }[];
  ttl_minutes?: number | null; enabled: boolean; version: number;
  created_by?: string; created_at?: string; updated_at?: string;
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
export type Playbook = {
  playbook_id: string; division_id: string | null; space_id: string | null; slug: string; name: string;
  description: string; version: number; prompt_template: string; role: string;
  steps: { kind: string; role?: string }[]; allowed_tools: string[]; schedule_cron: string | null;
  schedule_timezone?: string; schedule_enabled: boolean; diff_threshold_pct?: number; last_run_at?: string | null;
};
export type PlaybookDiff = {
  baseline?: boolean; changed?: boolean; material?: boolean; reasons?: string[];
  added_items?: string[]; removed_items?: string[]; added_sources?: string[]; removed_sources?: string[];
  numeric_deltas?: { metric: string; before: number; after: number; delta: number; pct_change: number | null }[];
};
export type PlaybookRun = {
  run_id: string; playbook_id: string; playbook_slug: string; division_id: string | null; space_id: string;
  task_id: string; trigger_kind: "scheduled" | "manual"; triggered_by: string; status: string;
  delivered_message_id: string | null; summary_text?: string | null; previous_run_id?: string | null;
  diff_summary: PlaybookDiff; material_change: boolean; started_at: string; completed_at: string | null;
};
export type ScheduleStatus = {
  schedule_id: string; playbook_id?: string; paused: boolean; next_run_at: string | null;
  last_run_at: string | null; num_actions: number; running_actions: number;
};
export type SpaceDetail = Space & {
  members: string[]; people: Person[]; closed_at?: string | null; closed_by?: string | null;
  held?: boolean; keep_until?: string | null; can_close?: boolean;
};
export type SourceCitation = { server: string; object_ref: string; kind?: string; title?: string; /** It can go on the Home page as a widget. */ widget?: boolean };
/** The exact place a figure or statement came from (core's EvidenceRef). Open one with `useOpenEvidence()`. */
export type EvidenceRef = {
  server: string; object_ref: string; task_id?: string | null; artifact_id?: string | null;
  page?: number | null; sheet?: string | null; cell?: string | null; quote?: string;
};
export type CitationEvidence = {
  server: string; object_ref: string; kind: string; title: string; verified_live: boolean;
  space_id: string; space_name: string; epoch: number; task_id: string; root_task_id: string;
  read_at: string; evidence: Record<string, any>;
  related_artifacts: { artifact_id: string; name: string; kind: string; size_bytes?: number }[];
};
export type ChannelBinding = {
  binding_id: string; space_id: string; space_name?: string; space_kind?: string; division_id?: string | null;
  provider: "teams"; external_channel_id: string; external_channel_name: string; webhook_url: string;
  signing_secret?: string; allowed_external_users: Record<string, string>; mapped_user_count?: number;
  confirmed_users?: string[]; can_manage?: boolean; my_pending_links?: string[]; my_confirmed_links?: string[];
  post_agent_answers: boolean; post_approvals: boolean; enabled: boolean; created_by: string; created_at: string;
};
export type ChannelDelivery = {
  delivery_id: string; binding_id: string; space_id: string; epoch: number; provider: "teams";
  kind: "agent_answer" | "approval_card" | "playbook_alert" | "approval_update";
  reference_id: string; card_payload: Record<string, any>; status: string; error?: string | null; created_at: string;
};
export type Message = {
  message_id: string; epoch: number; author: string; kind: "chat" | "agent" | "event" | "task" | "approval" | "question";
  body: Record<string, any>; label_ids?: number[]; task_id: string | null; thread_root_id?: string | null;
  reply_count?: number; last_reply_at?: string | null; last_reply_by?: string | null;
  reply_authors?: string[]; thread_read_at?: string | null; created_at: string;
};
export type ApprovalStage = {
  stage?: number; role: string; division_id?: string; status?: string; role_id?: string; role_name?: string;
  decided_by?: string | null; decided_at?: string | null; reason?: string | null;
};
export type Approval = {
  approval_id: string; task_id: string; approver: string; tool: string; status: string;
  summary: Record<string, any>; stages?: ApprovalStage[]; current_stage?: number;
  expires_at?: string | null; decision_reason?: string | null; space_id?: string;
  space_name?: string | null; // null for somebody who decides from outside the room
};
export type ArtifactRenderMode =
  | "chart" | "html" | "svg" | "mermaid" | "markdown" | "docx" | "xlsx"
  | "pptx" | "pdf" | "image" | "csv" | "json" | "text" | "file";
export type Artifact = {
  artifact_id: string; series_id?: string; version?: number; parent_artifact_id?: string | null;
  name: string; title?: string; kind: string; render_mode?: ArtifactRenderMode | string; mime_type?: string;
  content_sha256?: string; inline_content?: string | null; size_bytes: number | null; created_at: string;
  task_id: string | null; uploaded_by?: string | null; page_count?: number | null; epoch?: number;
  can_remove?: boolean; removed?: boolean; meta?: Record<string, any>;
};
/** A line read from a picture of a page: its text, then left, top, width and height as shares of the page. */
export type ScannedLine = [string, number, number, number, number];
export type ArtifactVersion = {
  artifact_id: string; version: number; title: string; name: string; kind: string; render_mode: string;
  size_bytes: number | null; epoch: number; task_id: string | null; uploaded_by: string | null;
  created_at: string; meta?: Record<string, any>;
};
export type ArtifactComment = {
  comment_id: string; artifact_id: string; series_id?: string; version?: number; space_id: string;
  epoch: number; author: string; author_name?: string; anchor: Record<string, any>; body: string;
  status: "open" | "resolved"; parent_comment_id?: string | null; mentions?: string[];
  edited_at?: string | null; deleted_at?: string | null; settled_by_artifact_id?: string | null;
  resolved_by?: string | null; resolved_at?: string | null; created_at: string; replies?: ArtifactComment[];
};
type ChunkRow = { chunk_id: string; page: number | null; ord: number; heading: string; text: string };
export type ArtifactDetail = {
  artifact: Artifact & { space_id: string; epoch: number; label_ids: number[] };
  versions: ArtifactVersion[]; chunks: ChunkRow[]; comments: ArtifactComment[];
};
export type ChartSeriesSpec = { key: string; label: string; color?: string };
export type ChartSpec = {
  type: "bar" | "grouped_bar" | "stacked_bar" | "line" | "area" | "waterfall" | "scatter" | "donut";
  title?: string; subtitle?: string; xKey?: string; yLabel?: string;
  valuePrefix?: string; valueSuffix?: string; series: ChartSeriesSpec[]; data: Record<string, any>[];
};
export type UploadedFile = {
  artifact_id: string; space_id: string; epoch: number; name: string; kind: string; size_bytes: number;
  page_count: number | null; chunk_count: number; meta: Record<string, any>; uploaded_by: string;
  message_id: string | null;
};
export type FilePreview = {
  artifact_id: string; space_id: string; epoch: number; name: string; kind: string;
  size_bytes: number | null; page_count: number | null; uploaded_by: string | null;
  meta: Record<string, any>; created_at: string; chunks: ChunkRow[];
};
export type StreamActivity = {
  step_id: string; tool: string; label: string; role: string; status: string;
  args_preview?: string; detail?: string; error?: string;
  /** The task of the agent that took the step. A subagent's also names the task that started it. */
  agent_task_id?: string; parent_task_id?: string | null;
  /** On a step that hands work over: the task of the subagent that does it. */
  child_task_id?: string | null;
  /** What the lead calls the subagent's work: on the step that hands it over, and on the subagent's own steps. */
  title?: string;
  queued_at?: string; started_at?: string; ended_at?: string;
};
/** How a subagent of a live run stands. */
export type StreamSubagent = {
  task_id: string; parent_task_id?: string | null; role: string; status: string; step_count: number;
  brief?: string; detail?: string; error?: string; last_step_label?: string;
  title?: string;
  /** The lead's step that handed it the work. */
  spawned_from_step_id?: string;
  queued_at?: string; started_at?: string; ended_at?: string; first_step_id?: string; last_step_id?: string;
};
export type StreamSteer = {
  steer_id: string; author: string; text: string; mode?: "steer" | "follow_up"; applied: boolean;
};
export type StreamEvent = {
  type: "stream"; kind: "snapshot" | "token" | "thinking" | "writing" | "activity" | "subagent" | "steer" | "clear";
  task_id: string; space_id: string; epoch?: number; role?: string; thread_root_id?: string | null;
  seq?: number; text?: string; delta?: string; thinking?: string; reset?: boolean;
  step_id?: string; tool?: string; label?: string; status?: string; args_preview?: string; detail?: string;
  error?: string; steer_id?: string; author?: string; mode?: "steer" | "follow_up"; applied?: boolean;
  activities?: StreamActivity[]; steers?: StreamSteer[]; lines?: number; chars?: number; preview?: string;
  /** In a snapshot: the kind of the last frame, and the tool call being written, if that is what is going on. */
  phase?: string; writing?: { tool: string; lines: number; chars?: number; preview?: string } | null;
  /** As on an activity. A "subagent" frame says with `child_task_id` and `status` how one ended. */
  agent_task_id?: string; parent_task_id?: string | null; child_task_id?: string | null;
  subagents?: StreamSubagent[];
  /** On a subagent's step: how many it has taken so far, also those too old to be listed. */
  step_count?: number;
  /** As on an activity. In a snapshot `started_at` is when the run began. */
  title?: string; queued_at?: string; started_at?: string; ended_at?: string;
  /** On a frame about a subagent: all that core knows of it, as a snapshot would say it. */
  subagent?: StreamSubagent;
  /** On every frame: when the run began. */
  run_started_at?: string;
  /** What time it is for the server as it sends this: on snapshots, and on frames about steps and subagents. */
  server_time?: string;
};
export type StreamDraft = {
  task_id: string; role: string; thread_root_id?: string | null; text: string; thinking: string;
  activities: StreamActivity[]; steers: StreamSteer[]; subagents?: StreamSubagent[];
  /** By the task of its agent, every step heard of, also those no longer in `activities`: one that changes again isn't a new one. */
  subagentStepIds?: Record<string, string[]>;
  /** The kind of the last frame: what the agent is doing right now. */
  phase?: string;
  /** The tool call the model is still writing. */
  writing?: { tool: string; lines: number; chars?: number; preview?: string } | null; seq: number; updatedAt?: number;
  /** When the run began, as core says. */
  started_at?: string;
  /** How far the server's clock is ahead of this computer's, by the frames of this run. */
  serverClockOffsetMs?: number;
};
export type TaskStep = {
  stepId: string; rootTaskId: string; taskId: string; role: string; tool: string; label: string;
  replaySafe: boolean;
  /** "waiting" is for a person's approval, "queued" for its turn to start or go on. */
  status: "running" | "waiting" | "queued" | "done" | "failed";
  argsPreview?: string; detail?: string; error?: string; createdAt?: string;
  /** On a step that hands work over: the task of the subagent that does it. */
  childTaskId?: string;
  /** On such a step: what the lead calls the work. */
  title?: string;
  startedAt?: string; endedAt?: string;
};
export type SandboxEvent = {
  event_id: string; task_id: string; root_task_id: string; session_id: string;
  session_kind: "conversation" | "run" | "sub"; sandbox_id?: string | null; parent_session_id?: string | null;
  event_kind: string; detail?: Record<string, any>;
  /** When it happened, and when core heard of it. */
  occurred_at: string; created_at: string;
};
export type TaskSteer = {
  steerId: string; rootTaskId: string; author: string; text: string;
  mode?: "steer" | "follow_up"; applied: boolean; createdAt?: string;
};
export type TaskUsage = {
  input_tokens?: number; output_tokens?: number; cache_read_tokens?: number; cache_write_tokens?: number;
  total_tokens?: number;
  /** Tokens that count towards the division's limit (cached re-reads don't). */
  counted_tokens?: number; cost_usd?: number; latency_ms?: number; token_budget?: number;
  budget_exceeded?: boolean; models?: Record<string, any>;
};
export type TokenMintRow = {
  jti: string; task_id: string; root_task_id?: string | null; space_id?: string | null;
  epoch?: number | null; requested_by?: string | null; agent_role?: string | null;
  audience: string; tool: string; decision: "allowed" | "denied" | string;
  reason?: string | null; created_at: string;
};
export type AuditEventRow = {
  seq: number; stream: string; record_id: string; op: string; exported: boolean;
  recorded_at: string; record: Record<string, any>;
};
export type EntitlementEventRow = {
  event_id: number; principal_id: string; group_id: string; op: "add" | "remove" | string; received_at: string;
};
export type BarrierConflict = {
  barrier_a: string; barrier_b: string; description: string; created_by: string; created_at: string;
};
export type RunState = {
  task_id: string; status: string; requested_by: string; role: string; usage?: TaskUsage;
  created_at?: string; ended_at?: string | null;
  /** What time it was for the server as it answered. */
  server_time?: string;
  workflow: { phase: string; activations: number; pendingApprovals: number; pendingQuestions?: number; steps?: TaskStep[]; steers?: TaskSteer[] } | null;
};
export type TaskDetails = {
  task: {
    task_id: string; space_id: string; epoch: number; requested_by: string; agent_role: string;
    scope: string[]; status: string; thread_root_id?: string | null; usage?: TaskUsage; created_at?: string;
  };
  prompt: string | null; space: { space_id: string; kind: string; name: string }; participants: string[];
  children: {
    task_id: string; agent_role: string; status: string; scope: string[]; parent_task_id?: string | null;
    title?: string | null; created_at?: string; ended_at?: string | null;
  }[];
  sources: SourceCitation[]; artifacts: Artifact[]; approvals: Approval[]; questions?: AgentQuestion[];
  token_mints?: TokenMintRow[]; sandbox_events?: SandboxEvent[]; usage?: TaskUsage; workflow: RunState["workflow"];
};
export type WallCrossing = {
  crossing_id: string; principal_id: string; principal_name?: string; space_id: string; space_name?: string;
  requested_by: string; requester_name?: string; purpose: string; duration_hours: number;
  status: string; approver?: string | null; expires_at?: string | null; created_at: string;
};
export type ReleaseRequest = {
  release_id: string; source_message_id: string; source_space_id: string; source_space_name?: string;
  target_space_id: string; target_space_name?: string; requested_by: string; requester_name?: string;
  original_text?: string; redacted_text: string; justification: string; status: string;
  approver?: string | null; released_message_id?: string | null;
  label_details?: { label_id: number; all_of: string[]; any_of: string[] }[]; created_at: string;
};
export type LineageGraph = {
  compliance_view: boolean; space_id: string; epoch: number;
  nodes: { id: string; kind: string; title: string; [k: string]: any }[];
  edges: { from: string; to: string; relation: string }[];
  labels?: { all_of: string[]; any_of: string[] }[] | null;
};
export type AuditExport = {
  export_id: string; batch_seq: number; prev_hash: string; bundle_hash: string;
  record_count: number; counts: Record<string, number>; s3_uri: string; to_ts: string; created_at: string;
};
export type InboxAlert = {
  run_id: string; previous_run_id?: string | null; playbook_id: string; playbook_slug: string;
  playbook_name: string; space_id: string; space_name: string; task_id: string;
  trigger_kind: "scheduled" | "manual"; message_id: string | null; diff: PlaybookDiff; text: string;
  completed_at: string;
};
export type InboxData = {
  approvals: Approval[];
  /** Questions of this person's own runs that wait for an answer. */
  questions?: AgentQuestion[];
  feature_requests?: import("./feature-flags").FeatureChangeRequest[];
  calculator_promotions?: import("./scenarios").CalculatorPromotion[];
  page_shares?: import("./pages").PageShare[];
  widget_shares?: import("./widgets").WidgetShare[];
  memory_change_requests?: import("./memories").MemoryChangeRequest[];
  memory_shares_pending?: import("./memories").MemoryShare[];
  memory_graduation_ready?: import("./memories").MemoryGraduationReady[];
  alerts?: InboxAlert[];
  finished: {
    message_id: string; space_id: string; space_name: string; author: string;
    task_id: string | null; text: string; note?: string; created_at: string;
  }[];
  mentions: {
    message_id: string; space_id: string; space_name: string; author: string;
    author_name: string; text: string; created_at: string;
  }[];
};
export type PresenceViewer = { principal_id: string; display_name: string; thread_root_id?: string | null };
export type RoomMemory = {
  memory_id: string; space_id: string; epoch: number; task_id: string | null;
  source_message_id: string | null; label_ids: number[]; title: string; body: string;
  created_by: string; created_by_name?: string; pinned: boolean; agent_visible?: boolean; created_at: string;
};
export type SkillParam = {
  name: string; label: string; type: "text" | "number" | "select";
  required?: boolean; placeholder?: string; default?: string; options?: string[];
};
export type Skill = {
  skill_id: string; slug: string; scope: "global" | "division" | "personal";
  division_id: string | null; owner_id: string | null; kind: "skill" | "template";
  name: string; description: string; instructions: string; parameters: SkillParam[];
  preferred_role: "lead" | "analyst" | "researcher" | "reviewer"; tags: string[]; enabled: boolean;
  created_by: string; created_at: string; updated_at: string; can_manage?: boolean;
  agent_made_for?: string | null; // whom an agent wrote it for
};
export type DiffRow = {
  kind: "equal" | "replace" | "insert" | "delete"; left_line: number | null; right_line: number | null;
  left_text: string; right_text: string; left_page: number | null; right_page: number | null;
  left_chunk_id: string | null; right_chunk_id: string | null;
};
export type DiffHunk = {
  left_start: number; right_start: number; left_page: number | null; right_page: number | null; rows: DiffRow[];
};
export type DiffResult = {
  kind: "files" | "playbook_runs"; space_id?: string; playbook_id?: string; playbook_name?: string;
  playbook_slug?: string; left: Record<string, any>; right: Record<string, any>; identical: boolean;
  truncated?: boolean; hunks_truncated?: boolean; no_text?: boolean;
  stats: { added: number; removed: number; changed: number; total_hunks: number };
  metric_diff: PlaybookDiff; hunks: DiffHunk[];
};
export type ThinkingLevel = "off" | "minimal" | "low" | "medium" | "high" | "xhigh" | "max";
export type ModelOption = { id: string; name: string; group: string; note?: string; reasoning: boolean; thinking_levels: ThinkingLevel[] };
export type ModelsCatalog = {
  provider: "openrouter" | "bedrock" | "scripted"; default_model: string; specialist_model: string;
  models: ModelOption[];
  /** Enabled ids that are malformed, of any provider. */
  unavailable?: string[];
  /** Enabled ids whose price isn't known, of any provider. Their spend is counted at a high rate. */
  unpriced?: string[];
};
export type ThreadModelPref = {
  provider: "openrouter" | "bedrock" | "scripted"; modelId: string | null; thinkingLevel: ThinkingLevel | null;
};

export const THINKING_LABELS: Record<ThinkingLevel, string> = {
  off: "Off", minimal: "Minimal", low: "Low", medium: "Medium", high: "High", xhigh: "Extra High", max: "Max",
};

export function formatModelShortName(modelId: string, catalog?: ModelsCatalog): string {
  const id = modelId.replace(/^amazon-bedrock\//, "");
  const found = catalog?.models.find((m) => m.id === modelId || m.id === id);
  if (found) return found.name;
  // An ARN says nothing to people, and has the account's number in it.
  if (/(?:^|\/)arn:/.test(modelId)) return "Bedrock model";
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
      const p = JSON.parse(raw) as Partial<ThreadModelPref>;
      if (p?.provider === provider) {
        return {
          provider,
          modelId: typeof p.modelId === "string" && p.modelId.trim() ? p.modelId.trim() : null,
          thinkingLevel: typeof p.thinkingLevel === "string" && p.thinkingLevel in THINKING_LABELS ? (p.thinkingLevel as ThinkingLevel) : null,
        };
      }
    }
  } catch { /* ignore storage errors */ }
  return { provider, modelId: null, thinkingLevel: null };
}

export function saveThreadModelPref(me: string, spaceId: string, pref: ThreadModelPref): void {
  try {
    const key = `conclave.threadModel.${me}.${spaceId}`;
    if (!pref.modelId && !pref.thinkingLevel) localStorage.removeItem(key);
    else localStorage.setItem(key, JSON.stringify(pref));
  } catch { /* ignore storage errors */ }
}

// ---- In-memory SWR cache & dwell-prefetch store (strictly scoped to signed-in principal & cacheEpoch) ----
export type SpaceTaskSummary = {
  task_id: string; status: string; agent_role?: string; requested_by?: string;
  thread_root_id?: string | null; prompt?: string | null; usage?: TaskUsage; created_at?: string;
  ended_at?: string | null;
};
export type SpaceCacheEntry = {
  space?: SpaceDetail; messages?: Message[]; olderCursor?: string | null; files?: Artifact[];
  memories?: RoomMemory[]; tasks?: SpaceTaskSummary[]; presence?: PresenceViewer[];
  bindings?: ChannelBinding[]; skills?: Skill[]; fetchedAt: number;
};
export type AdminCacheEntry = {
  policies: ApprovalPolicy[]; playbooks: Playbook[]; schedules: ScheduleStatus[]; divisions: Division[];
  platform?: PlatformConfig; platformHistory?: PlatformConfig[]; connectors: ConnectorConfig[];
  bindings: ChannelBinding[]; adminDivSpaces: Space[]; secrets?: Record<string, ProviderSecretStatus>;
  fetchedAt: number;
};

const MAX_SPACE_CACHE = 32;
const PREFETCH_FRESH_MS = 12_000;
const MODELS_FRESH_MS = 30_000;
const ARTIFACT_DETAIL_FRESH_MS = 10_000;
const MAX_ARTIFACT_DETAIL_CACHE = 24;
const MAX_ARTIFACT_BYTES_ENTRIES = 16;
const MAX_ARTIFACT_BYTES_TOTAL = 64 * 1024 * 1024;
const MAX_ARTIFACT_SINGLE_CACHE_BYTES = 24 * 1024 * 1024;
const ARTIFACT_BYTES_FRESH_MS = 60_000;
let cacheOwner: string | null = null;
const spaceCache = new Map<string, SpaceCacheEntry>();
const inflightPrefetch = new Map<string, Promise<void>>();
let artifactDetailGen = 0;
let artifactBytesGen = 0;
const artifactDetailCache = new Map<string, { data: ArtifactDetail; fetchedAt: number }>();
const inflightArtifactDetail = new Map<string, Promise<ArtifactDetail>>();
const artifactBytesCache = new Map<
  string,
  { bytes: ArrayBuffer; contentType: string; size: number; fetchedAt: number }
>();
let artifactBytesCacheTotal = 0;
type InflightBytesEntry = {
  promise: Promise<{ bytes: ArrayBuffer; contentType: string }>;
  adopted: boolean;
};
const inflightArtifactBytes = new Map<string, InflightBytesEntry>();
let inboxCache: { data: InboxData; fetchedAt: number } | undefined;
let skillsCache: { data: Skill[]; fetchedAt: number } | undefined;
let complianceCache: { crossings: WallCrossing[]; releases: ReleaseRequest[]; fetchedAt: number } | undefined;
let adminCache: AdminCacheEntry | undefined;
let modelsCache: { data: ModelsCatalog; fetchedAt: number } | undefined;

onClearClientCaches(() => {
  cacheOwner = null;
  spaceCache.clear();
  inflightPrefetch.clear();
  artifactDetailGen++;
  artifactBytesGen++;
  artifactDetailCache.clear();
  inflightArtifactDetail.clear();
  artifactBytesCache.clear();
  artifactBytesCacheTotal = 0;
  inflightArtifactBytes.clear();
  inboxCache = skillsCache = complianceCache = adminCache = modelsCache = undefined;
});

const epochMatches = (ep?: number) => ep === undefined || ep === getCacheEpoch();
const trackPrefetch = (key: string, fn: (ep: number) => Promise<unknown>) => {
  if (inflightPrefetch.has(key)) return;
  const ep = getCacheEpoch();
  const job = fn(ep).then(() => undefined, () => undefined);
  inflightPrefetch.set(key, job);
  void job.finally(() => { if (inflightPrefetch.get(key) === job) inflightPrefetch.delete(key); });
};

export function invalidateArtifactDetail(artifactId?: string): void {
  artifactDetailGen++;
  if (!artifactId) {
    artifactDetailCache.clear();
    inflightArtifactDetail.clear();
    return;
  }
  for (const key of artifactDetailCache.keys()) {
    if (key.endsWith(`:${artifactId}`)) artifactDetailCache.delete(key);
  }
  for (const key of inflightArtifactDetail.keys()) {
    if (key.endsWith(`:${artifactId}`)) inflightArtifactDetail.delete(key);
  }
}

export function clearArtifactBytesCache(): void {
  artifactBytesGen++;
  artifactBytesCache.clear();
  artifactBytesCacheTotal = 0;
  inflightArtifactBytes.clear();
}

function storeArtifactBytes(
  artifactId: string,
  entry: { bytes: ArrayBuffer; contentType: string },
  expectedEpoch: number,
  expectedGen: number,
): void {
  if (expectedEpoch !== getCacheEpoch() || expectedGen !== artifactBytesGen) return;
  const size = entry.bytes.byteLength;
  if (size <= 0 || size > MAX_ARTIFACT_SINGLE_CACHE_BYTES) return;
  const prev = artifactBytesCache.get(artifactId);
  if (prev) {
    artifactBytesCacheTotal -= prev.size;
    artifactBytesCache.delete(artifactId);
  }
  while (
    artifactBytesCache.size >= MAX_ARTIFACT_BYTES_ENTRIES ||
    artifactBytesCacheTotal + size > MAX_ARTIFACT_BYTES_TOTAL
  ) {
    const oldestKey = artifactBytesCache.keys().next().value;
    if (!oldestKey) break;
    const oldest = artifactBytesCache.get(oldestKey);
    artifactBytesCache.delete(oldestKey);
    if (oldest) artifactBytesCacheTotal -= oldest.size;
  }
  artifactBytesCache.set(artifactId, {
    bytes: entry.bytes.slice(0),
    contentType: entry.contentType,
    size,
    fetchedAt: Date.now(),
  });
  artifactBytesCacheTotal += size;
}

export function prefetchArtifactDetail(spaceId: string, artifactId: string): void {
  if (!spaceId || !artifactId) return;
  const key = `${spaceId}:${artifactId}`;
  const existing = artifactDetailCache.get(key);
  if (existing && Date.now() - existing.fetchedAt < ARTIFACT_DETAIL_FRESH_MS) return;
  if (inflightArtifactDetail.has(key)) return;
  void api.artifactDetail(spaceId, artifactId).catch(() => undefined);
}

export function prefetchArtifactBytes(artifactId: string, signal?: AbortSignal): void {
  if (!artifactId) return;
  const existing = artifactBytesCache.get(artifactId);
  if (existing && Date.now() - existing.fetchedAt < ARTIFACT_BYTES_FRESH_MS) return;
  if (inflightArtifactBytes.has(artifactId)) return;
  void api.artifactBytes(artifactId, { signal }).catch(() => undefined);
}

export const getCachedModels = (): ModelsCatalog | undefined => modelsCache?.data;
export const invalidateModelsCache = (): void => { modelsCache = undefined; };
export function setCacheOwner(principalId: string | null): void {
  if (cacheOwner !== principalId) { clearClientCaches(); cacheOwner = principalId; }
}
export const getCachedSpace = (spaceId: string): SpaceCacheEntry | undefined => spaceCache.get(spaceId);
export function setCachedSpace(spaceId: string, patch: Partial<SpaceCacheEntry>, expectedEpoch?: number): void {
  if (!epochMatches(expectedEpoch)) return;
  const prev = spaceCache.get(spaceId);
  if (prev) spaceCache.delete(spaceId);
  else if (spaceCache.size >= MAX_SPACE_CACHE) {
    const oldest = spaceCache.keys().next().value;
    if (oldest) spaceCache.delete(oldest);
  }
  spaceCache.set(spaceId, { ...(prev ?? { fetchedAt: 0 }), ...patch, fetchedAt: Date.now() });
}
export const invalidateSpaceCache = (spaceId: string): void => { spaceCache.delete(spaceId); };
export const getCachedInbox = (): InboxData | undefined => inboxCache?.data;
export function setCachedInbox(data: InboxData, expectedEpoch?: number): void {
  if (epochMatches(expectedEpoch)) inboxCache = { data, fetchedAt: Date.now() };
}
export const getCachedSkills = (): Skill[] | undefined => skillsCache?.data;
export function setCachedSkills(data: Skill[], expectedEpoch?: number): void {
  if (epochMatches(expectedEpoch)) skillsCache = { data, fetchedAt: Date.now() };
}
export const getCachedCompliance = (): { crossings: WallCrossing[]; releases: ReleaseRequest[] } | undefined =>
  complianceCache ? { crossings: complianceCache.crossings, releases: complianceCache.releases } : undefined;
export function setCachedCompliance(crossings: WallCrossing[], releases: ReleaseRequest[], expectedEpoch?: number): void {
  if (epochMatches(expectedEpoch)) complianceCache = { crossings, releases, fetchedAt: Date.now() };
}
export const getCachedAdmin = (): AdminCacheEntry | undefined => adminCache;
export function setCachedAdmin(entry: Omit<AdminCacheEntry, "fetchedAt">, expectedEpoch?: number): void {
  if (epochMatches(expectedEpoch)) adminCache = { ...entry, fetchedAt: Date.now() };
}

export function prefetchSpace(spaceId: string): void {
  const existing = spaceId ? spaceCache.get(spaceId) : undefined;
  if (!spaceId || (existing?.space && existing?.messages && Date.now() - existing.fetchedAt < PREFETCH_FRESH_MS)) return;
  trackPrefetch(`space:${spaceId}`, (ep) =>
    Promise.allSettled([
      api.space(spaceId).then((space) => setCachedSpace(spaceId, { space }, ep)),
      api.messages(spaceId).then((messages) => setCachedSpace(spaceId, { messages }, ep)),
      api.spaceTasks(spaceId).then((tasks) => setCachedSpace(spaceId, { tasks }, ep)),
      api.artifacts(spaceId).then((files) => setCachedSpace(spaceId, { files }, ep)),
      api.memories(spaceId).then((memories) => setCachedSpace(spaceId, { memories }, ep)),
    ]),
  );
}
export function prefetchInbox(): void {
  if (inboxCache && Date.now() - inboxCache.fetchedAt < PREFETCH_FRESH_MS) return;
  trackPrefetch("view:inbox", (ep) => api.inbox().then((d) => setCachedInbox(d, ep)));
}
export function prefetchSkills(): void {
  if (skillsCache && Date.now() - skillsCache.fetchedAt < PREFETCH_FRESH_MS) return;
  trackPrefetch("view:skills", (ep) => api.skills(undefined, true).then((d) => setCachedSkills(d, ep)));
}
export function prefetchCompliance(): void {
  if (complianceCache && Date.now() - complianceCache.fetchedAt < PREFETCH_FRESH_MS) return;
  trackPrefetch("view:compliance", (ep) =>
    Promise.all([api.wallCrossings(), api.releases()]).then(([wc, rel]) => setCachedCompliance(wc, rel, ep)),
  );
}
export function prefetchAdmin(canPlat: boolean, mayManageKeys: boolean): void {
  if (adminCache && Date.now() - adminCache.fetchedAt < PREFETCH_FRESH_MS) return;
  trackPrefetch("view:admin", (ep) =>
    Promise.all([
      api.approvalPolicies(), api.playbooks(), api.schedules(), api.divisions(),
      canPlat ? api.platformConfig() : Promise.resolve(undefined),
      canPlat ? api.platformConfigHistory() : Promise.resolve([]),
      canPlat ? api.connectors() : Promise.resolve([]),
      api.channelBindings(), api.adminDivisionSpaces(),
      mayManageKeys ? api.providerSecrets() : Promise.resolve(undefined),
    ]).then(([policies, playbooks, schedules, divisions, platform, platformHistory, connectors, bindings, adminDivSpaces, secrets]) =>
      setCachedAdmin({ policies, playbooks, schedules, divisions, platform, platformHistory, connectors, bindings, adminDivSpaces, secrets }, ep),
    ),
  );
}

export const api = {
  authConfig: () => req<{ mode: "dev" | "alb" | "entra" }>("GET", "/api/auth/config"),
  me: () => req<Person>("GET", "/api/me"),
  preferences: () => req<UserPreferences>("GET", "/api/preferences"),
  updatePreferences: (patch: UserPreferencesPatch) => req<UserPreferences>("PATCH", "/api/preferences", patch),
  peopleById: (ids: string[]) => req<Person[]>("GET", `/api/people?ids=${enc(ids.join(","))}`),
  people: (q = "") => req<Person[]>("GET", `/api/people?q=${enc(q)}`),
  inbox: () => req<InboxData>("GET", "/api/inbox"),
  spaces: (includeArchived = false) =>
    req<Space[]>("GET", `/api/spaces${qs({ include_archived: includeArchived || undefined })}`),
  newPersonalSession: (name = "New session") => req<Space>("POST", "/api/personal/sessions", { name }),
  forkSpace: (spaceId: string, body: { up_to_message_id: string; name?: string }) =>
    req<Space & { copied_messages: number; copied_artifacts: number; copied_memories: number; source_space_id: string; up_to_message_id: string }>(
      "POST", `/api/spaces/${enc(spaceId)}/fork`, body,
    ),
  /** The pages of a file that were read from a picture of them. */
  scannedPages: (spaceId: string, artifactId: string) =>
    req<{ pages: number[] }>("GET", `/api/spaces/${spaceId}/files/${artifactId}/scanned-pages`),
  scannedLines: (spaceId: string, artifactId: string, page: number) =>
    req<{ lines: ScannedLine[] }>("GET", `/api/spaces/${spaceId}/files/${artifactId}/scanned-pages?page=${page}`),
  updateSpace: (id: string, patch: { name?: string; archived?: boolean }) =>
    req<Space>("PATCH", `/api/spaces/${enc(id)}`, patch),
  space: (id: string) => req<SpaceDetail>("GET", `/api/spaces/${id}`),
  checkInvite: (candidate: string, existing_members: string[] = [], space_id?: string) =>
    req<{ allowed: boolean; reason: string | null }>("POST", "/api/spaces/check-invite", { candidate, existing_members, space_id }),
  newRoom: (name: string, members: string[]) => req<{ space_id: string }>("POST", "/api/spaces", { name, members }),
  join: (id: string) => req<unknown>("POST", `/api/spaces/${id}/join`),
  invite: (id: string, principal_id: string) => req<unknown>("POST", `/api/spaces/${id}/members`, { principal_id }),
  leave: (id: string) => req<unknown>("DELETE", `/api/spaces/${id}/members/me`),
  resetPythonSession: (spaceId: string, threadRootId?: string | null) =>
    req<{ ok: boolean }>("POST", `/api/spaces/${enc(spaceId)}/python-session/reset`, { thread_root_id: threadRootId ?? null }),
  messages: (id: string, threadRootId?: string) =>
    req<Message[]>("GET", `/api/spaces/${id}/messages${qs({ thread_root_id: threadRootId })}`),
  post: (id: string, text: string, thread_root_id?: string) =>
    req<{ message_id: string }>("POST", `/api/spaces/${id}/messages`, thread_root_id ? { text, thread_root_id } : { text }),
  shareMessage: (messageId: string, target_space_id: string) =>
    req<{ message_id: string; space_id: string; epoch: number }>("POST", `/api/messages/${messageId}/share`, { target_space_id }),
  startRun: (
    id: string,
    prompt: string,
    thread_root_id?: string,
    artifact_ids?: string[],
    role?: string,
    opts?: { model_id?: string | null; thinking_level?: ThinkingLevel | null; check_answer?: boolean },
  ) =>
    req<{ task_id: string }>("POST", `/api/spaces/${id}/runs`, {
      prompt,
      can_ask: true, // this page shows the questions an agent asks
      ...(role ? { role } : {}),
      ...(thread_root_id ? { thread_root_id } : {}),
      ...(artifact_ids?.length ? { artifact_ids } : {}),
      ...(opts?.model_id ? { model_id: opts.model_id } : {}),
      ...(opts?.thinking_level ? { thinking_level: opts.thinking_level } : {}),
      ...(opts?.check_answer ? { check_answer: true } : {}),
    }),
  async models(force = false): Promise<ModelsCatalog> {
    if (!force && modelsCache && Date.now() - modelsCache.fetchedAt < MODELS_FRESH_MS) return modelsCache.data;
    const ep = getCacheEpoch();
    const data = await req<ModelsCatalog>("GET", "/api/models");
    if (ep === getCacheEpoch()) modelsCache = { data, fetchedAt: Date.now() };
    return data;
  },
  uploadFile(spaceId: string, file: File, opts?: { postMessage?: boolean; caption?: string }): Promise<UploadedFile> {
    const fd = new FormData();
    fd.append("file", file, file.name);
    fd.append("post_message", String(opts?.postMessage ?? true));
    if (opts?.caption) fd.append("caption", opts.caption);
    return reqForm<UploadedFile>(`/api/spaces/${spaceId}/files`, fd);
  },
  previewFile: (spaceId: string, artifactId: string, page?: number | null) =>
    req<FilePreview>("GET", `/api/spaces/${spaceId}/files/${artifactId}/preview${qs({ page: page && page >= 1 ? page : undefined })}`),
  spaceTasks: (spaceId: string) => req<SpaceTaskSummary[]>("GET", `/api/spaces/${enc(spaceId)}/tasks`),
  run: (taskId: string) => req<RunState>("GET", `/api/runs/${taskId}`),
  taskDetails: (taskId: string) => req<TaskDetails>("GET", `/api/runs/${taskId}/details`),
  steerRun: (taskId: string, text: string, mode?: "steer" | "follow_up") =>
    req<{ steered: boolean; steer: TaskSteer }>("POST", `/api/runs/${taskId}/steer`, mode ? { text, mode } : { text }),
  cancelRun: (taskId: string) => req<unknown>("POST", `/api/runs/${taskId}/cancel`),
  approvals: (status?: string) => req<Approval[]>("GET", `/api/approvals${qs({ status })}`),
  approval: (id: string) => req<Approval>("GET", `/api/approvals/${id}`),
  decide: (id: string, allow: boolean, reason?: string) =>
    req<Approval>("POST", `/api/approvals/${id}`, reason?.trim() ? { allow, reason: reason.trim() } : { allow }),
  answerQuestion: (id: string, answer: QuestionAnswer) =>
    req<AgentQuestion>("POST", `/api/questions/${id}/answer`, { answer }),
  artifacts: (id: string) => req<Artifact[]>("GET", `/api/spaces/${id}/artifacts`),
  wallCrossings: (status?: string) => req<WallCrossing[]>("GET", `/api/wall-crossings${qs({ status })}`),
  requestWallCrossing: (principal_id: string, space_id: string, purpose: string, duration_hours = 72) =>
    req<WallCrossing>("POST", "/api/wall-crossings", { principal_id, space_id, purpose, duration_hours }),
  decideWallCrossing: (id: string, allow: boolean, duration_hours?: number) =>
    req<WallCrossing>("POST", `/api/wall-crossings/${id}/decide`, { allow, duration_hours }),
  revokeWallCrossing: (id: string) => req<WallCrossing>("POST", `/api/wall-crossings/${id}/revoke`),
  releases: (status?: string) => req<ReleaseRequest[]>("GET", `/api/releases${qs({ status })}`),
  requestRelease: (source_message_id: string, target_space_id: string, redacted_text: string, justification: string) =>
    req<ReleaseRequest>("POST", "/api/releases", { source_message_id, target_space_id, redacted_text, justification }),
  decideRelease: (id: string, allow: boolean) => req<ReleaseRequest>("POST", `/api/releases/${id}/decide`, { allow }),
  lineage: (params: { message_id?: string; artifact_id?: string; task_id?: string; approval_id?: string }) =>
    req<LineageGraph>("GET", `/api/lineage${qs(params)}`),
  auditExports: () => req<AuditExport[]>("GET", "/api/audit/exports"),
  auditExportNow: () => req<AuditExport & { exported: boolean }>("POST", "/api/audit/export"),
  auditVerify: () => req<{ valid: boolean; checked: number; head_hash?: string; error?: string }>("GET", "/api/audit/verify"),
  auditEvents: (params?: { stream?: string; op?: string; record_id?: string; q?: string; exported?: boolean; limit?: number; offset?: number }) =>
    req<{ events: AuditEventRow[]; streams: string[]; limit: number; offset: number }>(
      "GET", `/api/audit/events${qs({ ...params, limit: params?.limit || undefined, offset: params?.offset || undefined })}`,
    ),
  auditTokenMints: (params?: { task_id?: string; tool?: string; decision?: string; principal_id?: string; space_id?: string; limit?: number }) =>
    req<{ mints: TokenMintRow[]; summary: { allowed: number; denied: number } }>(
      "GET", `/api/audit/token-mints${qs({ ...params, limit: params?.limit || undefined })}`,
    ),
  auditEntitlements: (params?: { principal_id?: string; group_id?: string; op?: string; limit?: number }) =>
    req<{ events: EntitlementEventRow[] }>(
      "GET", `/api/audit/entitlements${qs({ ...params, limit: params?.limit || undefined })}`,
    ),
  barrierConflicts: () => req<BarrierConflict[]>("GET", "/api/barriers/conflicts"),
  addBarrierConflict: (body: { barrier_a: string; barrier_b: string; description?: string }) =>
    req<BarrierConflict>("POST", "/api/barriers/conflicts", body),
  deleteBarrierConflict: (barrier_a: string, barrier_b: string) =>
    req<{ deleted: boolean; barrier_a: string; barrier_b: string }>("DELETE", `/api/barriers/conflicts${qs({ barrier_a, barrier_b })}`),
  platformConfig: () => req<PlatformConfig>("GET", "/api/config/platform"),
  platformConfigHistory: () => req<PlatformConfig[]>("GET", "/api/config/platform/history"),
  updatePlatformConfig: async (body: Record<string, any>) => {
    const res = await req<PlatformConfig>("POST", "/api/config/platform", body);
    invalidateModelsCache();
    return res;
  },
  providerSecrets: () => req<Record<string, ProviderSecretStatus>>("GET", "/api/admin/provider-secrets"),
  setProviderSecret: (provider: "openrouter", api_key: string, reason = "Updated OpenRouter API key") =>
    req<ProviderSecretStatus>("PUT", `/api/admin/provider-secrets/${provider}`, { api_key, reason }),
  deleteProviderSecret: (provider: "openrouter") =>
    req<ProviderSecretStatus>("DELETE", `/api/admin/provider-secrets/${provider}`),
  connectors: () => req<ConnectorConfig[]>("GET", "/api/connectors"),
  saveConnector: (body: Record<string, any>) => req<ConnectorConfig>("POST", "/api/connectors", body),
  deleteConnector: (serverId: string) =>
    req<{ deleted: boolean; server_id: string }>("DELETE", `/api/connectors/${enc(serverId)}`),
  setConnectorSecret: (serverId: string, token: string, reason = "Updated connector bearer secret") =>
    req<{ server_id: string; has_secret: boolean; secret_hint: string; updated_by?: string | null; updated_at?: string | null }>(
      "PUT", `/api/connectors/${enc(serverId)}/secret`, { token, reason },
    ),
  deleteConnectorSecret: (serverId: string) =>
    req<{ server_id: string; has_secret: boolean; secret_hint: string }>("DELETE", `/api/connectors/${enc(serverId)}/secret`),
  refreshConnector: (serverId: string) =>
    req<ConnectorRefreshResult>("POST", `/api/connectors/${enc(serverId)}/refresh`, {}),
  myConnectorConnections: () => req<UserConnectorConnection[]>("GET", "/api/connectors/my-connections"),
  setMyConnectorToken: (serverId: string, token: string, expiresAt?: string) =>
    req<{ server_id: string; connected: boolean; key_hint: string }>(
      "PUT", `/api/connectors/${enc(serverId)}/my-token`, { token, ...(expiresAt ? { expires_at: expiresAt } : {}) },
    ),
  clearMyConnectorToken: (serverId: string) =>
    req<{ server_id: string; connected: boolean }>("DELETE", `/api/connectors/${enc(serverId)}/my-token`),
  eventSources: () => req<EventSource[]>("GET", "/api/event-sources"),
  upsertEventSource: (body: Record<string, any>) => req<EventSource>("POST", "/api/event-sources", body),
  deleteEventSource: (sourceId: string) => req<{ deleted: boolean }>("DELETE", `/api/event-sources/${enc(sourceId)}`),
  setEventSourceSecret: (sourceId: string, secret: string) =>
    req<{ source_id: string; has_secret: boolean; secret_hint: string }>("PUT", `/api/event-sources/${enc(sourceId)}/secret`, { secret }),
  clearEventSourceSecret: (sourceId: string) =>
    req<{ source_id: string; has_secret: boolean }>("DELETE", `/api/event-sources/${enc(sourceId)}/secret`),
  busEvents: (params?: { event_type?: string; source_id?: string; limit?: number }) =>
    req<BusEvent[]>("GET", `/api/bus-events${qs({ ...params, limit: params?.limit || undefined })}`),
  workflows: (params?: { scope?: string; space_id?: string }) =>
    req<WorkflowAgent[]>("GET", `/api/workflows${qs(params)}`),
  createWorkflow: (body: Record<string, any>) => req<WorkflowAgent>("POST", "/api/workflows", body),
  patchWorkflow: (workflowId: string, body: Record<string, any>) =>
    req<WorkflowAgent>("PATCH", `/api/workflows/${enc(workflowId)}`, body),
  deleteWorkflow: (workflowId: string) => req<{ deleted: boolean }>("DELETE", `/api/workflows/${enc(workflowId)}`),
  instantiateWorkflow: (workflowId: string, body: Record<string, any>) =>
    req<WorkflowAgent>("POST", `/api/workflows/${enc(workflowId)}/instantiate`, body),
  runWorkflow: (workflowId: string, input = "") =>
    req<WorkflowRun>("POST", `/api/workflows/${enc(workflowId)}/run`, { input }),
  workflowRuns: (workflowId: string, limit = 25) =>
    req<WorkflowRun[]>("GET", `/api/workflows/${enc(workflowId)}/runs${qs({ limit })}`),
  workflowState: (workflowId: string) =>
    req<WorkflowStateEntry[]>("GET", `/api/workflows/${enc(workflowId)}/state`),
  digest: (params?: { min_score?: number; status?: string; limit?: number }) =>
    req<DigestResponse>("GET", `/api/digest${qs({ ...params, limit: params?.limit || undefined })}`),
  updateDigestItem: (itemId: string, status: "active" | "saved" | "dismissed" | "acted") =>
    req<{ ok: boolean; item_id: string; status: string }>("PATCH", `/api/digest/${enc(itemId)}`, { status }),
  divisions: () => req<Division[]>("GET", "/api/divisions"),
  toolCatalog: () => req<CatalogServer[]>("GET", "/api/tool-catalog"),
  groupNames: () => req<{ group_id: string; display_name: string }[]>("GET", "/api/group-names"),
  divisionChoices: (id: string) => req<DivisionChoices>("GET", `/api/divisions/${enc(id)}/choices`),
  patchDivision: (id: string, body: Record<string, any>) => req<Division>("PATCH", `/api/divisions/${id}`, body),
  createDivisionSpace: (divisionId: string, body: Record<string, any>) =>
    req<{ space_id: string; epoch: number }>("POST", `/api/divisions/${divisionId}/spaces`, body),
  previewAdmission: (spaceId: string, body: Record<string, any>) =>
    req<{ current_members: number; would_remove_count: number; running_tasks_to_cancel: number; permitted_labels_before: number; permitted_labels_after: number }>(
      "POST", `/api/spaces/${spaceId}/admission/preview`, body,
    ),
  updateAdmission: (spaceId: string, body: Record<string, any>) =>
    req<{ space_id: string; epoch: number; removed_count: number }>("PATCH", `/api/spaces/${spaceId}/admission`, body),
  approvalPolicies: () => req<ApprovalPolicy[]>("GET", "/api/approval-policies"),
  /** The roles a rule can name. `holders` counts who has each, by division or "*" for the whole firm. */
  approvalRoles: () => req<ApprovalRole[]>("GET", "/api/approval-policies/roles"),
  saveApprovalPolicy: (body: Record<string, any>) => req<ApprovalPolicy>("POST", "/api/approval-policies", body),
  toggleApprovalPolicy: (id: string, enabled: boolean) =>
    req<ApprovalPolicy>("PATCH", `/api/approval-policies/${id}`, { enabled }),
  deleteApprovalPolicy: (id: string) =>
    req<{ deleted: boolean; policy_id: string }>("DELETE", `/api/approval-policies/${enc(id)}`),
  toolApprovals: () => req<ToolApprovalEntry[]>("GET", "/api/tool-approvals"),
  setToolApproval: (tool: string, mode: "required" | "none", reason = "") =>
    req<ToolApprovalEntry>("PUT", `/api/tool-approvals/${enc(tool)}`, { mode, reason }),
  resetToolApproval: (tool: string) =>
    req<ToolApprovalEntry>("DELETE", `/api/tool-approvals/${enc(tool)}`),
  batchSetToolApprovals: (changes: { tool: string; mode: "required" | "none" | "default"; reason?: string }[]) =>
    req<{ updated: ToolApprovalEntry[]; count: number }>("POST", "/api/tool-approvals/batch", { changes }),
  simulateApproval: (body: Record<string, any>) =>
    req<{ required: boolean; matched_policies: { policy_id: string; name: string; owner_tier: string }[]; stages: { role: string; division_id?: string }[] }>(
      "POST", "/api/policies/simulate-approval", body,
    ),
  playbooks: () => req<Playbook[]>("GET", "/api/playbooks"),
  createPlaybook: (body: Record<string, any>) => req<Playbook>("POST", "/api/playbooks", body),
  togglePlaybookSchedule: (id: string, schedule_enabled: boolean) =>
    req<Playbook>("PATCH", `/api/playbooks/${id}/schedule`, { schedule_enabled }),
  runPlaybook: (id: string, space_id?: string, input = "") =>
    req<{ task_id: string; run_id?: string }>("POST", `/api/playbooks/${id}/run`, { space_id, input }),
  schedules: () => req<ScheduleStatus[]>("GET", "/api/schedules"),
  triggerPlaybookSchedule: (id: string) =>
    req<{ triggered: boolean; schedule_id: string }>("POST", `/api/playbooks/${id}/trigger-schedule`),
  playbookRuns: (id: string) => req<PlaybookRun[]>("GET", `/api/playbooks/${id}/runs`),
  citation: (params: { server: string; object_ref: string; message_id?: string; task_id?: string }) =>
    req<CitationEvidence>("GET", `/api/citations${qs(params)}`),
  adminDivisionSpaces: () => req<Space[]>("GET", "/api/admin/division-spaces"),
  channelBindings: (spaceId?: string) =>
    req<ChannelBinding[]>("GET", `/api/channel-bindings${qs({ space_id: spaceId })}`),
  createChannelBinding: (body: Record<string, any>) => req<ChannelBinding>("POST", "/api/channel-bindings", body),
  patchChannelBinding: (id: string, body: Record<string, any>) =>
    req<ChannelBinding>("PATCH", `/api/channel-bindings/${id}`, body),
  deleteChannelBinding: (id: string) => req<{ deleted: boolean }>("DELETE", `/api/channel-bindings/${id}`),
  confirmChannelLink: (id: string, externalUserId: string) =>
    req<{ confirmed: boolean }>("POST", `/api/channel-bindings/${id}/confirm-link`, { external_user_id: externalUserId }),
  rotateChannelSecret: (id: string) =>
    req<{ binding_id: string; signing_secret: string }>("POST", `/api/channel-bindings/${id}/rotate-secret`, {}),
  channelDeliveries: (id: string) => req<ChannelDelivery[]>("GET", `/api/channel-bindings/${id}/deliveries`),
  memories: (spaceId: string) => req<RoomMemory[]>("GET", `/api/spaces/${spaceId}/memories`),
  createMemory: (spaceId: string, body: { title?: string; body?: string; source_message_id?: string; task_id?: string }) =>
    req<RoomMemory>("POST", `/api/spaces/${spaceId}/memories`, body),
  deleteMemory: (spaceId: string, memoryId: string) =>
    req<{ deleted: boolean }>("DELETE", `/api/spaces/${spaceId}/memories/${memoryId}`),
  skills: (spaceId?: string, includeDisabled = false) =>
    req<Skill[]>("GET", `/api/skills${qs({ space_id: spaceId, include_disabled: includeDisabled || undefined })}`),
  createSkill: (body: Record<string, any>) => req<Skill>("POST", "/api/skills", body),
  patchSkill: (skillId: string, body: Record<string, any>) => req<Skill>("PATCH", `/api/skills/${skillId}`, body),
  deleteSkill: (skillId: string) => req<{ deleted: boolean }>("DELETE", `/api/skills/${skillId}`),
  resolveSkill: (spaceId: string, slug: string) =>
    req<Skill>("POST", `/api/spaces/${spaceId}/skills/resolve`, { slug }),
  runSkill: (
    skillId: string,
    body: {
      space_id: string; values?: Record<string, string>; extra_note?: string; thread_root_id?: string;
      artifact_ids?: string[]; model_id?: string | null; thinking_level?: ThinkingLevel | null;
    },
  ) =>
    req<{ task_id: string; workflow_id: string; epoch: number; skill_slug: string; skill_name: string }>(
      "POST", `/api/skills/${skillId}/run`, { ...body, can_ask: true },
    ),
  diffFiles: (spaceId: string, leftId: string, rightId: string) =>
    req<DiffResult>("GET", `/api/spaces/${spaceId}/diff/files${qs({ left_id: leftId, right_id: rightId })}`),
  diffArtifacts: (spaceId: string, leftId: string, rightId: string) =>
    req<DiffResult>("GET", `/api/spaces/${spaceId}/diff/artifacts${qs({ left_id: leftId, right_id: rightId })}`),
  diffPlaybookRuns: (playbookId: string, leftRunId: string, rightRunId: string) =>
    req<DiffResult>("GET", `/api/playbooks/${enc(playbookId)}/diff${qs({ left_run_id: leftRunId, right_run_id: rightRunId })}`),
  async artifactDetail(spaceId: string, artifactId: string, opts?: { fresh?: boolean }): Promise<ArtifactDetail> {
    const key = `${spaceId}:${artifactId}`;
    if (!opts?.fresh) {
      const cached = artifactDetailCache.get(key);
      if (cached && Date.now() - cached.fetchedAt < ARTIFACT_DETAIL_FRESH_MS) {
        artifactDetailCache.delete(key);
        artifactDetailCache.set(key, cached);
        return cached.data;
      }
      const inflight = inflightArtifactDetail.get(key);
      if (inflight) return inflight;
    } else {
      // Bump generation so any older in-flight non-fresh request resolving later cannot overwrite the fresher result.
      artifactDetailGen += 1;
    }
    const ep = getCacheEpoch();
    const gen = artifactDetailGen;
    const job = req<ArtifactDetail>("GET", `/api/spaces/${enc(spaceId)}/artifacts/${enc(artifactId)}`).then((data) => {
      if (ep === getCacheEpoch() && gen === artifactDetailGen) {
        if (artifactDetailCache.size >= MAX_ARTIFACT_DETAIL_CACHE) {
          const oldest = artifactDetailCache.keys().next().value;
          if (oldest) artifactDetailCache.delete(oldest);
        }
        artifactDetailCache.set(key, { data, fetchedAt: Date.now() });
      }
      return data;
    });
    inflightArtifactDetail.set(key, job);
    void job
      .finally(() => {
        if (inflightArtifactDetail.get(key) === job) inflightArtifactDetail.delete(key);
      })
      .catch(() => undefined);
    return job;
  },
  artifactContentUrl: (artifactId: string) => `/api/artifacts/${enc(artifactId)}/content`,
  agentModes: () => req<{ id: string; label: string; instructions: string }[]>("GET", "/api/agent-modes"),
  async artifactBytes(
    artifactId: string,
    opts?: { signal?: AbortSignal },
  ): Promise<{ bytes: ArrayBuffer; contentType: string }> {
    const cached = artifactBytesCache.get(artifactId);
    if (cached) {
      if (Date.now() - cached.fetchedAt < ARTIFACT_BYTES_FRESH_MS) {
        // Refresh LRU position and return an independent copy so Web Worker transfers never detach cached bytes.
        artifactBytesCache.delete(artifactId);
        artifactBytesCache.set(artifactId, cached);
        return { bytes: cached.bytes.slice(0), contentType: cached.contentType };
      }
      artifactBytesCache.delete(artifactId);
      artifactBytesCacheTotal -= cached.size;
    }
    const existing = inflightArtifactBytes.get(artifactId);
    if (existing) {
      if (!opts?.signal) existing.adopted = true;
      const res = await existing.promise;
      return { bytes: res.bytes.slice(0), contentType: res.contentType };
    }
    const ep = getCacheEpoch();
    const gen = artifactBytesGen;
    const ctrl = opts?.signal ? new AbortController() : null;
    const entry: InflightBytesEntry = { promise: null as never, adopted: !opts?.signal };
    const onCallerAbort = () => {
      // If a real click adopted this in-flight prefetch, do not cancel it on pointer leave.
      if (!entry.adopted) ctrl?.abort();
    };
    if (opts?.signal) {
      if (opts.signal.aborted) ctrl?.abort();
      else opts.signal.addEventListener("abort", onCallerAbort, { once: true });
    }
    const job = (async () => {
      const r = await fetch(`/api/artifacts/${enc(artifactId)}/content`, {
        headers: authHeaders(),
        signal: ctrl?.signal,
      });
      if (!r.ok) throw new ApiError(r.status, "You can't open this artifact.");
      const result = {
        bytes: await r.arrayBuffer(),
        contentType: r.headers.get("content-type") ?? "application/octet-stream",
      };
      storeArtifactBytes(artifactId, result, ep, gen);
      return result;
    })();
    entry.promise = job;
    inflightArtifactBytes.set(artifactId, entry);
    try {
      const res = await job;
      return { bytes: res.bytes.slice(0), contentType: res.contentType };
    } finally {
      opts?.signal?.removeEventListener("abort", onCallerAbort);
      if (inflightArtifactBytes.get(artifactId) === entry) {
        inflightArtifactBytes.delete(artifactId);
      }
    }
  },
  saveArtifactVersion(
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
    return reqForm<Artifact>(`/api/spaces/${enc(spaceId)}/artifacts/${enc(artifactId)}/versions`, fd);
  },
  addArtifactComment: (spaceId: string, artifactId: string, body: string, anchor: Record<string, any> = {}) =>
    req<ArtifactComment>("POST", `/api/spaces/${enc(spaceId)}/artifacts/${enc(artifactId)}/comments`, { body, anchor }),
  updateArtifactComment: (spaceId: string, artifactId: string, commentId: string, status: "open" | "resolved") =>
    req<ArtifactComment>("PATCH", `/api/spaces/${enc(spaceId)}/artifacts/${enc(artifactId)}/comments/${enc(commentId)}`, { status }),
  reviseArtifactWithAgent: (
    spaceId: string,
    artifactId: string,
    body: {
      instruction: string; role?: "lead" | "analyst" | "researcher" | "reviewer";
      include_open_comments?: boolean; runtime_error?: string;
      selected_elements?: Array<{ id: string; type: string; label?: string }>;
    },
  ) => req<{ task_id: string }>("POST", `/api/spaces/${enc(spaceId)}/artifacts/${enc(artifactId)}/revise`, body),
  async download(a: { artifact_id: string; name: string }) {
    const r = await fetch(`/api/artifacts/${a.artifact_id}`, { headers: authHeaders() });
    if (!r.ok) throw new ApiError(r.status, "You can't open this file.");
    downloadBlob(await r.blob(), a.name);
  },
};

export type LiveUpdate = {
  messages?: Message[]; approvals?: Approval[]; files?: Artifact[]; memories?: RoomMemory[];
  presence?: PresenceViewer[]; typing?: PresenceViewer[]; stream?: StreamEvent;
  event?: string; space_event?: { kind: string; epoch?: number }; reconnected?: boolean; closedCode?: number;
};
export type LiveHandle = {
  close: () => void;
  reconnect: () => void;
  sendTyping: (typing: boolean, threadRootId?: string | null) => void;
  isConnected?: () => boolean;
};

/** New messages, files, pinned memories, approvals, presence, typing, and live token/activity stream frames. */
export function live(spaceId: string, onUpdate: (u: LiveUpdate) => void): LiveHandle {
  const stream = openWsStream(`/api/spaces/${spaceId}/live`, {
    pingOnResume: true,
    onOpen: (reconnected) => { if (reconnected) onUpdate({ reconnected: true }); },
    onMessage: (u) => onUpdate(u),
    onClose: (code) => {
      if (code === 4401 || code === 4403 || code === 4404) {
        if (code !== 4401) invalidateSpaceCache(spaceId);
        onUpdate({ closedCode: code });
        return true;
      }
    },
  });
  return {
    close: stream.close,
    reconnect: stream.reconnect,
    isConnected: stream.isConnected,
    sendTyping: (typing, threadRootId) => {
      stream.send({ type: "typing", typing, ...(threadRootId ? { thread_root_id: threadRootId } : {}) });
    },
  };
}
