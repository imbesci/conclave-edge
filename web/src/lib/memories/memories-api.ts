import { req } from "../http/request";
import type {
  GovernedMemory,
  MemoryKind,
  MemoryAuthority,
  MemoryDetail,
  EligibleMemoriesResponse,
  TaskSourcedMemory,
  MemoryShare,
  MemoryChangeRequest,
} from "@/lib/memories/memory-types";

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

  undo(
    memoryId: string,
  ): Promise<{ undone: boolean; memory_id: string; restored_memory_id?: string | null }> {
    return req("POST", `/api/memories/${encodeURIComponent(memoryId)}/undo`, {});
  },

  remove(memoryId: string): Promise<{ deleted: boolean; memory_id: string }> {
    return req("DELETE", `/api/memories/${encodeURIComponent(memoryId)}`);
  },

  eligible(
    spaceId: string,
    opts?: { threadRootId?: string; prompt?: string },
  ): Promise<EligibleMemoriesResponse> {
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
