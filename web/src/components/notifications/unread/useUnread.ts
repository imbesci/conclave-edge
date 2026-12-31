import { type RefObject, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";

import { type Person } from "@/lib/api";
import { formatBadgeCount, notificationsApi } from "@/lib/notifications/notifications-api";
import { type RoomUnread, type UnreadSummary } from "@/lib/notifications/notification-types";
import type { AppRoute } from "@/lib/navigation/route-types";
import type { UnreadCallbacks } from "./unread-types";
import { useUnreadRefresh } from "./useUnreadRefresh";

type UseUnreadOptions = {
  me: Person | null;
  reauthOverlay: boolean;
  onAuthExpired: () => void;
  onRoomsChanged: () => void;
  onPendingChanged?: () => void;
  onFeaturesChanged?: (features?: Record<string, boolean>) => void;
  navigate: (route: AppRoute, replace?: boolean) => void;
};
function useUnreadSummary(
  me: Person | null,
  reauthOverlay: boolean,
  callbacksRef: RefObject<UnreadCallbacks>,
) {
  const principalId = me?.principal_id ?? "";
  const principalIdRef = useRef(principalId);
  principalIdRef.current = principalId;
  const unreadSeqRef = useRef({ asked: 0, shown: 0 });
  const [summary, setSummary] = useState<UnreadSummary>({
    rooms: [],
    notifications: 0,
    approval_notifications: 0,
    cap: 100,
  });
  const { refreshUnread, liveVersion, liveRef, liveConnectedRef } = useUnreadRefresh({
    reauthOverlay,
    callbacksRef,
    principalId,
    principalIdRef,
    unreadSeqRef,
    setSummary,
  });
  const unreadBySpace = useMemo(() => {
    const map: Record<string, RoomUnread> = {};
    for (const r of summary.rooms) map[r.space_id] = r;
    return map;
  }, [summary.rooms]);
  const totalBadge = useMemo(() => {
    let roomCount = 0;
    for (const r of summary.rooms) {
      if (r.muted) continue;
      if (r.unread > 0) roomCount += r.unread;
      else if (r.marked_unread) roomCount += 1;
    }
    return summary.notifications + roomCount;
  }, [summary]);
  useEffect(() => {
    if (!principalId || totalBadge <= 0) {
      document.title = "Conclave";
    } else {
      document.title = `(${formatBadgeCount(totalBadge, summary.cap)}) Conclave`;
    }
    const nav = navigator as Navigator & {
      setAppBadge?: (count?: number) => Promise<void>;
      clearAppBadge?: () => Promise<void>;
    };
    try {
      if (principalId && totalBadge > 0 && typeof nav.setAppBadge === "function") {
        void nav.setAppBadge(Math.min(totalBadge, summary.cap)).catch(() => undefined);
      } else if (typeof nav.clearAppBadge === "function") {
        void nav.clearAppBadge().catch(() => undefined);
      }
    } catch {}
  }, [principalId, totalBadge, summary.cap]);
  const patchRoomLocal = useCallback((updated: RoomUnread) => {
    setSummary((prev) => {
      const rest = prev.rooms.filter((r) => r.space_id !== updated.space_id);
      const keep = updated.unread > 0 || updated.mentions > 0 || updated.muted || updated.marked_unread;
      return { ...prev, rooms: keep ? [...rest, updated] : rest };
    });
  }, []);
  return { summary, refreshUnread, liveVersion, liveRef, liveConnectedRef, unreadBySpace, patchRoomLocal };
}

export function useUnread({
  me,
  reauthOverlay,
  onAuthExpired,
  onRoomsChanged,
  onPendingChanged,
  onFeaturesChanged,
  navigate,
}: UseUnreadOptions) {
  const callbacksRef = useRef({
    onAuthExpired,
    onRoomsChanged,
    onPendingChanged,
    onFeaturesChanged,
    navigate,
  });
  callbacksRef.current = { onAuthExpired, onRoomsChanged, onPendingChanged, onFeaturesChanged, navigate };
  const { summary, refreshUnread, liveVersion, liveRef, liveConnectedRef, unreadBySpace, patchRoomLocal } =
    useUnreadSummary(me, reauthOverlay, callbacksRef);
  const markRoomRead = useCallback(
    async (spaceId: string, messageId?: string) => {
      try {
        const res = await notificationsApi.setRoomReadState(spaceId, {
          ...(messageId ? { message_id: messageId } : {}),
        });
        patchRoomLocal(res);
      } catch {}
    },
    [patchRoomLocal],
  );
  const markRoomUnread = useCallback(
    async (spaceId: string, messageId?: string) => {
      try {
        const res = await notificationsApi.setRoomReadState(spaceId, {
          unread: true,
          ...(messageId ? { message_id: messageId } : {}),
        });
        patchRoomLocal(res);
        toast.success("Marked room as unread");
      } catch (err) {
        toast.error((err as Error).message || "Could not mark room unread");
      }
    },
    [patchRoomLocal],
  );
  const toggleRoomMute = useCallback(
    async (spaceId: string, muted: boolean) => {
      try {
        const res = await notificationsApi.setRoomReadState(spaceId, { muted });
        patchRoomLocal(res);
        toast.success(muted ? "Room muted (mentions still notify you)" : "Room unmuted");
      } catch (err) {
        toast.error((err as Error).message || "Could not update room mute setting");
      }
    },
    [patchRoomLocal],
  );
  const markThreadRead = useCallback(
    async (spaceId: string, threadRootId: string) => {
      try {
        const res = await notificationsApi.setRoomReadState(spaceId, {
          thread_root_id: threadRootId,
        });
        patchRoomLocal(res);
      } catch {}
    },
    [patchRoomLocal],
  );
  return {
    unreadBySpace,
    notificationCount: summary.notifications,
    approvalNotificationCount: summary.approval_notifications ?? 0,
    cap: summary.cap,
    liveVersion,
    liveConnectedRef,
    refreshUnread,
    reconnectLive: () => liveRef.current?.reconnect(),
    markRoomRead,
    markRoomUnread,
    toggleRoomMute,
    markThreadRead,
  };
}
