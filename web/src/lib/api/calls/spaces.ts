import { enc, qs, req } from "@/lib/http/request";
import type { Message } from "../types/messages";
import type { RoomMemory, Space, SpaceDetail } from "../types/spaces";

export const spacesCalls = {
  spaces: (includeArchived = false) =>
    req<Space[]>("GET", `/api/spaces${qs({ include_archived: includeArchived || undefined })}`),
  newPersonalSession: (name = "New session") => req<Space>("POST", "/api/personal/sessions", { name }),
  forkSpace: (spaceId: string, body: { up_to_message_id: string; name?: string }) =>
    req<
      Space & {
        copied_messages: number;
        copied_artifacts: number;
        copied_memories: number;
        source_space_id: string;
        up_to_message_id: string;
      }
    >("POST", `/api/spaces/${enc(spaceId)}/fork`, body),
  updateSpace: (id: string, patch: { name?: string; archived?: boolean }) =>
    req<Space>("PATCH", `/api/spaces/${enc(id)}`, patch),
  space: (id: string) => req<SpaceDetail>("GET", `/api/spaces/${id}`),
  checkInvite: (candidate: string, existing_members: string[] = [], space_id?: string) =>
    req<{ allowed: boolean; reason: string | null }>("POST", "/api/spaces/check-invite", {
      candidate,
      existing_members,
      space_id,
    }),
  newRoom: (name: string, members: string[]) =>
    req<{ space_id: string }>("POST", "/api/spaces", { name, members }),
  join: (id: string) => req<unknown>("POST", `/api/spaces/${id}/join`),
  invite: (id: string, principal_id: string) =>
    req<unknown>("POST", `/api/spaces/${id}/members`, { principal_id }),
  leave: (id: string) => req<unknown>("DELETE", `/api/spaces/${id}/members/me`),
  messages: (id: string, threadRootId?: string) =>
    req<Message[]>("GET", `/api/spaces/${id}/messages${qs({ thread_root_id: threadRootId })}`),
  post: (id: string, text: string, thread_root_id?: string) =>
    req<{ message_id: string }>(
      "POST",
      `/api/spaces/${id}/messages`,
      thread_root_id ? { text, thread_root_id } : { text },
    ),
  shareMessage: (messageId: string, target_space_id: string) =>
    req<{ message_id: string; space_id: string; epoch: number }>("POST", `/api/messages/${messageId}/share`, {
      target_space_id,
    }),
  memories: (spaceId: string) => req<RoomMemory[]>("GET", `/api/spaces/${spaceId}/memories`),
  createMemory: (
    spaceId: string,
    body: { title?: string; body?: string; source_message_id?: string; task_id?: string },
  ) => req<RoomMemory>("POST", `/api/spaces/${spaceId}/memories`, body),
  deleteMemory: (spaceId: string, memoryId: string) =>
    req<{ deleted: boolean }>("DELETE", `/api/spaces/${spaceId}/memories/${memoryId}`),
};
