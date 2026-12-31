import type { RoomUnread } from "@/lib/notifications/notification-types";
import { useRef, useState } from "react";

export function useUnreadMarks(roomUnread: RoomUnread | undefined) {
  const roomUnreadRef = useRef<RoomUnread | undefined>(roomUnread);
  roomUnreadRef.current = roomUnread;
  const manualUnreadRef = useRef<boolean>(false);
  const lastMarkedMsgRef = useRef<string>("");
  const capturedUnreadSpaceRef = useRef<string>("");
  const [newSinceAt, setNewSinceAt] = useState<string | null>(null);
  return {
    roomUnreadRef,
    manualUnreadRef,
    lastMarkedMsgRef,
    capturedUnreadSpaceRef,
    newSinceAt,
    setNewSinceAt,
  };
}
