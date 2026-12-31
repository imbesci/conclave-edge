export type MemoryScope = "session" | "personal" | "space" | "division" | "shared";
export type MemoryKind = "correction" | "preference" | "procedure" | "decision" | "fact" | "reference";
export type MemoryAuthority = "directive" | "data";
export type MemoryStatus = "candidate" | "active" | "superseded" | "expired" | "removed";

export type GovernedMemory = {
  memory_id: string;
  scope: "session" | "personal" | "space" | "division";
  effective_scope?: MemoryScope;
  owner_id?: string | null;
  space_id?: string | null;
  space_name?: string | null;
  division_id?: string | null;
  division_name?: string | null;
  epoch?: number | null;
  thread_root_id?: string | null;
  kind: MemoryKind;
  authority: MemoryAuthority;
  status: MemoryStatus;
  subject_key: string;
  keywords: string[];
  title: string;
  body: string;
  version: number;
  supersedes_id?: string | null;
  body_sha256: string;
  label_ids: number[];
  pinned: boolean;
  untrusted: boolean;
  shared_room_opt_in: boolean;
  origin: "human" | "agent" | "extractor" | "published";
  valid_until?: string | null;
  created_by: string;
  created_by_name?: string;
  updated_by?: string | null;
  created_at: string;
  updated_at: string;
  hit_count: number;
  last_used_at?: string | null;
  distinct_sessions: number;
  graduation_ready: boolean;
  evidence_count: number;
  pending_request_id?: string | null;
  can_edit?: boolean;
  can_delete?: boolean;
  share_id?: string;
  share_status?: "offered" | "accepted" | "declined" | "muted" | "revoked";
  share_owner_id?: string;
  share_owner_name?: string;
  share_note?: string;
  accepted_version?: number | null;
  accepted_title?: string | null;
  accepted_body?: string | null;
  needs_reacceptance?: boolean;
};

export type MemoryEvidence = {
  evidence_id: string;
  memory_id: string;
  kind: string;
  space_id?: string | null;
  space_name?: string | null;
  message_id?: string | null;
  task_id?: string | null;
  artifact_id?: string | null;
  steer_id?: string | null;
  speaker_id?: string | null;
  speaker_name?: string | null;
  quote: string;
  created_at: string;
};

export type MemoryVersion = {
  version_id: string;
  memory_id: string;
  version: number;
  title: string;
  body: string;
  body_sha256: string;
  authority: MemoryAuthority;
  kind: MemoryKind;
  keywords: string[];
  edited_by: string;
  edited_by_name?: string;
  change_note: string;
  created_at: string;
};

export type MemoryShare = {
  share_id: string;
  memory_id: string;
  owner_id: string;
  owner_name?: string;
  recipient_id: string;
  recipient_name?: string;
  status: "offered" | "accepted" | "declined" | "muted" | "revoked";
  accepted_version?: number | null;
  accepted_sha256?: string | null;
  accepted_title?: string | null;
  accepted_body?: string | null;
  accepted_authority?: MemoryAuthority | null;
  note: string;
  title?: string;
  body?: string;
  kind?: MemoryKind;
  authority?: MemoryAuthority;
  version?: number;
  body_sha256?: string;
  needs_reacceptance?: boolean;
  created_at: string;
  updated_at: string;
};

export type MemoryChangeRequest = {
  request_id: string;
  request_kind: "remove_active" | "upgrade_room_directive" | "publish_space" | "publish_division";
  source_memory_id?: string | null;
  source_scope: string;
  target_scope?: "space" | "division" | null;
  target_space_id?: string | null;
  target_space_name?: string | null;
  target_division_id?: string | null;
  target_division_name?: string | null;
  target_authority: MemoryAuthority;
  target_kind: MemoryKind;
  snapshot_title: string;
  snapshot_body: string;
  snapshot_keywords?: string[];
  snapshot_subject_key?: string;
  snapshot_sha256: string;
  snapshot_version: number;
  rationale: string;
  requested_by: string;
  requested_by_name?: string;
  source_task_id?: string | null;
  untrusted_source: boolean;
  stages: Array<{
    stage?: number;
    kind: string;
    id?: string;
    label?: string;
    status: string;
    decided_by?: string | null;
    decided_at?: string | null;
  }>;
  current_stage: number;
  status: "pending" | "approved" | "applied" | "declined" | "expired" | "cancelled";
  decision_reason?: string | null;
  applied_memory_id?: string | null;
  can_decide?: boolean;
  created_at: string;
  updated_at: string;
};

export type MemoryDetail = GovernedMemory & {
  evidence: MemoryEvidence[];
  versions: MemoryVersion[];
  shares: MemoryShare[];
  pending_requests: Array<{
    request_id: string;
    request_kind: string;
    status: string;
    untrusted_source: boolean;
    rationale: string;
    created_at: string;
  }>;
};

export type EligibleMemoryItem = {
  memory_id: string;
  scope: MemoryScope;
  kind: MemoryKind;
  authority: MemoryAuthority;
  subject_key: string;
  title: string;
  body: string;
  pinned: boolean;
  untrusted: boolean;
  has_labels: boolean;
  shared_room_opt_in: boolean;
  needs_reacceptance: boolean;
  created_by: string;
  created_by_name: string;
  division_name?: string | null;
  hit_count: number;
  predicted_push?: boolean;
  updated_at: string;
};

export type EligibleMemoriesResponse = {
  space_id: string;
  space_kind: "personal" | "private" | "division";
  teams_bridged: boolean;
  bridged?: boolean;
  autonomous_memory_enabled: boolean;
  always_active: EligibleMemoryItem[];
  available_to_recall: EligibleMemoryItem[];
  exclusions: Array<{
    memory_id: string;
    scope: string;
    title: string;
    kind: string;
    authority: string;
    status: string;
    reason: string;
  }>;
  total_eligible: number;
};

export type TaskSourcedMemory = {
  memory_id: string;
  title: string;
  scope: MemoryScope;
  authority: MemoryAuthority;
  kind: MemoryKind;
  snippet: string;
  deleted: boolean;
  read_at: string;
};

export type CorrectionWarning = {
  memory_id: string;
  title: string;
  detail: string;
};

export type MemoryGraduationReady = {
  memory_id: string;
  title: string;
  body: string;
  kind: MemoryKind;
  subject_key: string;
  untrusted?: boolean;
  distinct_sessions: number;
  updated_at: string;
};
