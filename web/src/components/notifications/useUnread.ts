import {
  type Dispatch,
  type RefObject,
  type SetStateAction,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { toast } from "sonner";

import { api, type Person } from "@/lib/api";
import {
  formatBadgeCount,
  liveMe,
  notificationsApi,
  parseNotificationLink,
  type MeLiveHandle,
  type RoomUnread,
  type UnreadSummary,
} from "@/lib/notifications";
import type { AppRoute } from "@/lib/router";

type UseUnreadOptions = {
  me: Person | null;
  reauthOverlay: boolean;
  onAuthExpired: () => void;
  onRoomsChanged: () => void;
  onPendingChanged?: () => void;
  onFeaturesChanged?: (features?: Record<string, boolean>) => void;
  navigate: (route: AppRoute, replace?: boolean) => void;
};
type UnreadCallbacks = {
  onAuthExpired: () => void;
  onRoomsChanged: () => void;
  onPendingChanged: (() => void) | undefined;
  onFeaturesChanged: ((features?: Record<string, boolean>) => void) | undefined;
  navigate: (route: AppRoute, replace?: boolean) => void;
};
type UseUnreadRefreshOptions = {
  reauthOverlay: boolean;
  callbacksRef: RefObject<UnreadCallbacks>;
  principalId: string;
  principalIdRef: RefObject<string>;
  unreadSeqRef: RefObject<{ asked: number; shown: number }>;
  setSummary: Dispatch<SetStateAction<UnreadSummary>>;
};

function useUnreadRefresh({
  reauthOverlay,
  callbacksRef,
  principalId,
  principalIdRef,
  unreadSeqRef,
  setSummary,
}: UseUnreadRefreshOptions) {
  const applySummary = useCallback((next: UnreadSummary) => {
    const seq = ++unreadSeqRef.current.asked;
    unreadSeqRef.current.shown = seq;
    setSummary(next);
  }, []);
  const refreshUnread = useCallback(async () => {
    if (!principalId) return;
    const pid = principalId;
    const ask = ++unreadSeqRef.current.asked;
    try {
      const data = await notificationsApi.unread();
      if (principalIdRef.current !== pid || ask < unreadSeqRef.current.shown) return;
      unreadSeqRef.current.shown = ask;
      setSummary(data);
    } catch {}
  }, [principalId]);
  const hydratedAlertsRef = useRef(false);
  const seenAlertsRef = useRef<Set<string>>(new Set());
  const checkUrgentToasts = useCallback(
    async (seedOnly: boolean) => {
      try {
        const page = await notificationsApi.list({ unread: true, limit: 8 });
        const alerts = page.items.filter((n) => n.severity === "alert");
        if (seedOnly || !hydratedAlertsRef.current) {
          for (const a of alerts) seenAlertsRef.current.add(a.notification_id);
          hydratedAlertsRef.current = true;
          return;
        }
        for (const a of alerts) {
          if (seenAlertsRef.current.has(a.notification_id)) continue;
          seenAlertsRef.current.add(a.notification_id);
          toast.warning(a.title, {
            description: a.body ? a.body.slice(0, 140) : undefined,
            duration: 8000,
            action: a.link
              ? {
                  label: "Open",
                  onClick: () => {
                    void notificationsApi
                      .mark({ ids: [a.notification_id], action: "read" })
                      .then(() => void refreshUnread());
                    callbacksRef.current.navigate(parseNotificationLink(a.link));
                  },
                }
              : undefined,
          });
        }
      } catch {}
    },
    [refreshUnread],
  );
  const probeTimesRef = useRef<number[]>([]);
  const [liveVersion, setLiveVersion] = useState(0);
  const liveRef = useRef<MeLiveHandle | null>(null);
  const liveConnectedRef = useRef(false);
  useEffect(() => {
    if (!principalId || reauthOverlay) {
      liveRef.current?.close();
      liveRef.current = null;
      if (!principalId) {
        unreadSeqRef.current = { asked: 0, shown: 0 };
        setSummary({ rooms: [], notifications: 0, approval_notifications: 0, cap: 100 });
        seenAlertsRef.current.clear();
        hydratedAlertsRef.current = false;
      }
      return;
    }

    unreadSeqRef.current.asked += 1;
    unreadSeqRef.current.shown = unreadSeqRef.current.asked;
    seenAlertsRef.current.clear();
    hydratedAlertsRef.current = false;

    const setupTimer = window.setTimeout(() => {
      void checkUrgentToasts(true);
      try {
        const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
        if (tz) {
          void notificationsApi.saveSettings({ time_zone: tz, only_if_unset: true }).catch(() => undefined);
        }
      } catch {}
    }, 1500);

    const handle = liveMe((u) => {
      if (u.connected !== undefined) {
        liveConnectedRef.current = u.connected;
        return;
      }
      if (u.closedCode === 4401) {
        const now = Date.now();
        probeTimesRef.current = probeTimesRef.current.filter((t) => now - t < 10_000);
        if (probeTimesRef.current.length >= 2) {
          callbacksRef.current.onAuthExpired();
          return;
        }
        probeTimesRef.current.push(now);
        void api
          .me()
          .then(() => handle.reconnect())
          .catch(() => callbacksRef.current.onAuthExpired());
        return;
      }
      if (u.closedCode === 4403) {
        callbacksRef.current.onAuthExpired();
        return;
      }
      if (u.reconnected) {
        void refreshUnread();
        callbacksRef.current.onPendingChanged?.();
        callbacksRef.current.onFeaturesChanged?.(undefined);
        setLiveVersion((v) => v + 1);
        return;
      }
      if (u.unread) {
        applySummary(u.unread);
      } else if (u.what?.length) {
        void refreshUnread();
      }
      const what = u.what ?? [];
      if (what.includes("features") || u.features) {
        callbacksRef.current.onFeaturesChanged?.(u.features);
      }
      if (what.includes("rooms") || what.includes("all")) {
        callbacksRef.current.onRoomsChanged();
      }
      if (["pending", "notifications", "features", "all"].some((w) => what.includes(w))) {
        callbacksRef.current.onPendingChanged?.();
      }
      if (what.includes("notifications") || what.includes("read") || what.includes("all")) {
        setLiveVersion((v) => v + 1);
      }
      if (what.includes("notifications")) {
        void checkUrgentToasts(false);
      }
    });

    liveRef.current = handle;
    return () => {
      window.clearTimeout(setupTimer);
      handle.close();
      liveConnectedRef.current = false;
      if (liveRef.current === handle) liveRef.current = null;
    };
  }, [principalId, reauthOverlay, applySummary, refreshUnread, checkUrgentToasts]);
  return { refreshUnread, liveVersion, liveRef, liveConnectedRef };
}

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
