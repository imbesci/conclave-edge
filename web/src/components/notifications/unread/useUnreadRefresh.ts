import { api } from "@/lib/api";
import { type MeLiveHandle, liveMe } from "@/lib/notifications/live-me";
import { notificationsApi, parseNotificationLink } from "@/lib/notifications/notifications-api";
import { type UnreadSummary } from "@/lib/notifications/notification-types";
import {
  type RefObject,
  type Dispatch,
  type SetStateAction,
  useCallback,
  useRef,
  useState,
  useEffect,
} from "react";
import { toast } from "sonner";
import type { UnreadCallbacks } from "./unread-types";

type UseUnreadRefreshOptions = {
  reauthOverlay: boolean;
  callbacksRef: RefObject<UnreadCallbacks>;
  principalId: string;
  principalIdRef: RefObject<string>;
  unreadSeqRef: RefObject<{ asked: number; shown: number }>;
  setSummary: Dispatch<SetStateAction<UnreadSummary>>;
};
type UseRefreshOnEventsOptions = {
  reauthOverlay: boolean;
  callbacksRef: RefObject<UnreadCallbacks>;
  principalId: string;
  unreadSeqRef: RefObject<{ asked: number; shown: number }>;
  setSummary: Dispatch<SetStateAction<UnreadSummary>>;
  applySummary: (next: UnreadSummary) => void;
  refreshUnread: () => Promise<void>;
  hydratedAlertsRef: RefObject<boolean>;
  seenAlertsRef: RefObject<Set<string>>;
  checkUrgentToasts: (seedOnly: boolean) => Promise<void>;
  probeTimesRef: RefObject<number[]>;
  setLiveVersion: Dispatch<SetStateAction<number>>;
  liveRef: RefObject<MeLiveHandle | null>;
};

function startUnreadChecks(
  {
    callbacksRef,
    unreadSeqRef,
    applySummary,
    refreshUnread,
    hydratedAlertsRef,
    seenAlertsRef,
    checkUrgentToasts,
    probeTimesRef,
    setLiveVersion,
    liveRef,
  }: UseRefreshOnEventsOptions,
  liveConnectedRef: RefObject<boolean>,
) {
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
      probeTimesRef.current = probeTimesRef.current.filter((t) => now - t < 10000);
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
  return { setupTimer, handle };
}

function useRefreshOnEvents(options: UseRefreshOnEventsOptions) {
  const {
    reauthOverlay,
    principalId,
    unreadSeqRef,
    setSummary,
    applySummary,
    refreshUnread,
    hydratedAlertsRef,
    seenAlertsRef,
    checkUrgentToasts,
    liveRef,
  } = options;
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

    const { setupTimer, handle } = startUnreadChecks(options, liveConnectedRef);

    return () => {
      window.clearTimeout(setupTimer);
      handle.close();
      liveConnectedRef.current = false;
      if (liveRef.current === handle) liveRef.current = null;
    };
  }, [principalId, reauthOverlay, applySummary, refreshUnread, checkUrgentToasts]);
  return liveConnectedRef;
}

export function useUnreadRefresh({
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
  const liveConnectedRef = useRefreshOnEvents({
    reauthOverlay,
    callbacksRef,
    principalId,
    unreadSeqRef,
    setSummary,
    applySummary,
    refreshUnread,
    hydratedAlertsRef,
    seenAlertsRef,
    checkUrgentToasts,
    probeTimesRef,
    setLiveVersion,
    liveRef,
  });
  return { refreshUnread, liveVersion, liveRef, liveConnectedRef };
}
