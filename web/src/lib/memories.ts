/** Typed client for Autonomous Memory governance, pre-flight inspector, sharing, and change requests. */

import { req } from "./api";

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
  // Present when effective_scope === "shared"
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

export const memoriesApi = {
  list(params?: { scope?: string; status?: string; space_id?: string; q?: string; limit?: number }): Promise<{
    memories: GovernedMemory[];
    autonomous_memory_enabled: boolean;
  }> {
    const sp = new URLSearchParams();
    if (params?.scope) sp.set("scope", params.scope);
    if (params?.status) sp.set("status", params.status);
    if (params?.space_id) sp.set("space_id", params.space_id);
    if (params?.q) sp.set("q", params.q);
    if (params?.limit) sp.set("limit", String(params.limit));
    const qs = sp.toString();
    return req("GET", `/api/memories${qs ? `?${qs}` : ""}`);
  },

  create(body: {
    scope: "personal" | "session" | "space" | "division";
    space_id?: string;
    division_id?: string;
    kind: MemoryKind;
    authority: MemoryAuthority;
    title: string;
    body: string;
    subject_key?: string;
    keywords?: string[];
    shared_room_opt_in?: boolean;
  }): Promise<GovernedMemory> {
    return req("POST", "/api/memories", body);
  },

  get(memoryId: string): Promise<MemoryDetail> {
    return req("GET", `/api/memories/${encodeURIComponent(memoryId)}`);
  },

  patch(
    memoryId: string,
    body: {
      title?: string;
      body?: string;
      kind?: MemoryKind;
      authority?: MemoryAuthority;
      subject_key?: string;
      keywords?: string[];
      shared_room_opt_in?: boolean;
      status?: "active" | "candidate" | "removed";
      change_note?: string;
    },
  ): Promise<GovernedMemory> {
    return req("PATCH", `/api/memories/${encodeURIComponent(memoryId)}`, body);
  },

  confirm(
    memoryId: string,
    opts?: MemoryAuthority | { authority?: MemoryAuthority; confirm_untrusted?: boolean },
  ): Promise<GovernedMemory> {
    const body =
      typeof opts === "string"
        ? { authority: opts }
        : opts
          ? {
              ...(opts.authority ? { authority: opts.authority } : {}),
              ...(opts.confirm_untrusted ? { confirm_untrusted: true } : {}),
            }
          : {};
    return req("POST", `/api/memories/${encodeURIComponent(memoryId)}/confirm`, body);
  },

  undo(memoryId: string): Promise<{ undone: boolean; memory_id: string; restored_memory_id?: string | null }> {
    return req("POST", `/api/memories/${encodeURIComponent(memoryId)}/undo`, {});
  },

  remove(memoryId: string): Promise<{ deleted: boolean; memory_id: string }> {
    return req("DELETE", `/api/memories/${encodeURIComponent(memoryId)}`);
  },

  eligible(spaceId: string, opts?: { threadRootId?: string; prompt?: string }): Promise<EligibleMemoriesResponse> {
    return req("POST", `/api/spaces/${encodeURIComponent(spaceId)}/memories/eligible`, {
      ...(opts?.threadRootId ? { thread_root_id: opts.threadRootId } : {}),
      ...(opts?.prompt ? { prompt: opts.prompt } : {}),
    });
  },

  taskSourced(taskId: string): Promise<{ task_id: string; sourced: TaskSourcedMemory[] }> {
    return req("GET", `/api/tasks/${encodeURIComponent(taskId)}/memories/sourced`);
  },

  share(memoryId: string, recipientIds: string[], note = ""): Promise<{ shares: MemoryShare[] }> {
    return req("POST", `/api/memories/${encodeURIComponent(memoryId)}/shares`, {
      recipient_ids: recipientIds,
      note,
    });
  },

  listShares(): Promise<{ incoming: MemoryShare[]; outgoing: MemoryShare[] }> {
    return req("GET", "/api/memory-shares");
  },

  respondShare(shareId: string, action: "accept" | "reaccept" | "decline" | "mute"): Promise<MemoryShare> {
    return req("POST", `/api/memory-shares/${encodeURIComponent(shareId)}/respond`, { action });
  },

  revokeShare(shareId: string): Promise<{ revoked: boolean; share_id: string }> {
    return req("DELETE", `/api/memory-shares/${encodeURIComponent(shareId)}`);
  },

  publish(
    memoryId: string,
    body: {
      request_kind: "upgrade_room_directive" | "publish_space" | "publish_division";
      target_space_id?: string;
      target_division_id?: string;
      target_authority?: MemoryAuthority;
      rationale?: string;
    },
  ): Promise<{ applied_directly: boolean; memory?: GovernedMemory; request?: MemoryChangeRequest }> {
    return req("POST", `/api/memories/${encodeURIComponent(memoryId)}/publish`, body);
  },

  listChangeRequests(status?: string): Promise<MemoryChangeRequest[]> {
    const qs = status ? `?status=${encodeURIComponent(status)}` : "";
    return req("GET", `/api/memory-change-requests${qs}`);
  },

  decideChangeRequest(
    requestId: string,
    body: { allow: boolean; reason?: string; reviewed_sha256?: string },
  ): Promise<MemoryChangeRequest> {
    return req("POST", `/api/memory-change-requests/${encodeURIComponent(requestId)}/decide`, body);
  },

  cancelChangeRequest(requestId: string, reason = ""): Promise<MemoryChangeRequest> {
    return req("POST", `/api/memory-change-requests/${encodeURIComponent(requestId)}/cancel`, { reason });
  },
};

function normMemoryText(text?: string | null): string {
  return (text || "")
    .replace(/[\u2026]+$/g, "")
    .replace(/\.{3,}$/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

/** True when `title` is identical to `body` or is an auto-truncated verbatim prefix of `body`,
 * so UI surfaces render the rule text once instead of repeating identical bold + muted lines. */
export function isTitleDerivedFromBody(title?: string | null, body?: string | null): boolean {
  const nt = normMemoryText(title);
  const nb = normMemoryText(body);
  if (!nb) return true;
  if (!nt) return true;
  if (nt === nb) return true;
  return nt.length >= 16 && nb.startsWith(nt);
}

export function memoryScopeMeta(scope: string): {
  label: string;
  hint: string;
  variant: "accent" | "secondary" | "outline";
} {
  switch (scope) {
    case "personal":
      return { label: "Personal", hint: "Applies across all your personal chats", variant: "accent" };
    case "session":
      return { label: "This chat", hint: "Applies only in this session", variant: "outline" };
    case "shared":
      return { label: "Shared", hint: "Shared with you by a colleague", variant: "secondary" };
    case "space":
      return { label: "Room", hint: "Shared context for this room", variant: "secondary" };
    case "division":
      return { label: "Division", hint: "Division-wide team standard", variant: "accent" };
    default:
      return { label: scope, hint: "", variant: "outline" };
  }
}
