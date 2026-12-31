import type { Message, SpaceDetail } from "@/lib/api";
import type { RoomUnread } from "@/lib/notifications/notification-types";
import { useEffect, useMemo } from "react";
import { useUnreadMarks } from "./useUnreadMarks";

type UseOpenQuestionsOptions = {
  spaceId: string;
  me: string;
  roomUnread: RoomUnread | undefined;
  onMarkRoomRead: ((spaceId: string, messageId?: string) => void) | undefined;
  tabVisible: boolean;
  messages: Message[];
  olderCursor: string | null;
  newerCursor: string | null;
  space: SpaceDetail | undefined;
  marks: ReturnType<typeof useUnreadMarks>;
};
export function useOpenQuestions({
  spaceId,
  me,
  roomUnread,
  onMarkRoomRead,
  tabVisible,
  messages,
  olderCursor,
  newerCursor,
  space,
  marks,
}: UseOpenQuestionsOptions) {
  const { manualUnreadRef, lastMarkedMsgRef, capturedUnreadSpaceRef, newSinceAt, setNewSinceAt } = marks;

  useEffect(() => {
    if (
      capturedUnreadSpaceRef.current !== spaceId &&
      roomUnread &&
      (roomUnread.unread > 0 || roomUnread.marked_unread)
    ) {
      capturedUnreadSpaceRef.current = spaceId;
      setNewSinceAt(roomUnread.last_read_at);
    }
    if (
      !tabVisible ||
      (typeof document !== "undefined" && document.visibilityState !== "visible") ||
      !space ||
      space.space_id !== spaceId ||
      manualUnreadRef.current ||
      newerCursor !== null
    ) {
      return;
    }
    const feedMsgs = messages.filter(
      (m) => !m.thread_root_id && (m.kind === "chat" || m.kind === "task" || m.kind === "agent"),
    );
    const latest = feedMsgs[feedMsgs.length - 1];
    const latestKey = `${spaceId}:${latest?.message_id ?? "empty"}`;
    const hasAnyUnread = Boolean(
      roomUnread && (roomUnread.unread > 0 || roomUnread.mentions > 0 || roomUnread.marked_unread),
    );
    if (!hasAnyUnread && (!latest || latest.author === me || lastMarkedMsgRef.current === latestKey)) {
      return;
    }
    lastMarkedMsgRef.current = latestKey;
    onMarkRoomRead?.(spaceId, latest?.message_id);
  }, [tabVisible, space, spaceId, messages, newerCursor, roomUnread, me, onMarkRoomRead]);
  const openQuestions = useMemo(
    () => messages.filter((m) => m.kind === "question" && m.body.status === "pending"),
    [messages],
  );
  const firstUnreadMessageId = useMemo(() => {
    if (!newSinceAt) return null;
    const feedMsgs = messages.filter(
      (m) => !m.thread_root_id && (m.kind === "chat" || m.kind === "task" || m.kind === "agent"),
    );
    if (feedMsgs.length === 0) return null;
    if (olderCursor !== null && feedMsgs[0]!.created_at > newSinceAt) {
      return null;
    }
    const hit = feedMsgs.find((m) => m.author !== me && m.created_at > newSinceAt);
    return hit?.message_id ?? null;
  }, [messages, newSinceAt, me, olderCursor]);
  return { openQuestions, firstUnreadMessageId };
}
