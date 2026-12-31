import type { Message } from "@/lib/api";
import type { PendingRoomSend, PendingThreadReply } from "@/lib/rooms/pending-sends/pending-types";

export function hasMatchingCanonicalMessage(
  entry: Pick<
    PendingRoomSend | PendingThreadReply,
    "me" | "text" | "asAgent" | "status" | "resolvedMessageId" | "resolvedTaskId" | "preExistingIds"
  >,
  messages: readonly Message[],
): boolean {
  if (entry.resolvedMessageId && messages.some((m) => m.message_id === entry.resolvedMessageId)) {
    return true;
  }
  if (entry.resolvedTaskId && messages.some((m) => m.kind === "task" && m.task_id === entry.resolvedTaskId)) {
    return true;
  }
  if (entry.status === "failed" || !entry.text) return false;
  const targetText = entry.text.trim();
  return messages.some((m) => {
    if (entry.preExistingIds.has(m.message_id)) return false;
    if (m.author !== entry.me) return false;
    if (entry.asAgent) {
      return m.kind === "task" && String(m.body?.prompt ?? "").trim() === targetText;
    }
    return m.kind === "chat" && String(m.body?.text ?? "").trim() === targetText;
  });
}
