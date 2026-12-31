import { useShellState } from "./useShellState";
import { usePendingApprovals } from "./usePendingApprovals";
import { type Person, type Space, api } from "@/lib/api";
import { recordRecentSpace } from "@/lib/search/recent-spaces";
import { type RefObject, useEffect, useRef, useCallback } from "react";

export const SPACES_POLL_MS = 5000;
export const SPACES_BACKUP_MS = 60000;
export const PENDING_POLL_MS = 60000;
export const PENDING_BACKUP_MS = 300000;
type UseNotificationUpdatesOptions = {
  sessionRef: RefObject<number>;
  me: Person | null;
  reauthOverlay: boolean;
  shellState: ReturnType<typeof useShellState>;
  showArchived: boolean;
  activeSpaceId: string | null;
  spacesAskedAtRef: RefObject<number>;
  pendingApprovalsState: ReturnType<typeof usePendingApprovals>;
  refreshSpaces: (archived?: boolean, withPending?: boolean) => Promise<Space[] | null>;
  bootstrapSession: (isReauthAttempt?: boolean) => Promise<void>;
};
export function useNotificationUpdates({
  sessionRef,
  me,
  reauthOverlay,
  shellState,
  showArchived,
  activeSpaceId,
  spacesAskedAtRef,
  pendingApprovalsState,
  refreshSpaces,
  bootstrapSession,
}: UseNotificationUpdatesOptions) {
  const { setRecentSpaceIds, setModelsCatalog, unread } = shellState;

  const { pendingAskedAtRef, pendingFailedRef, refreshPending } = pendingApprovalsState;

  useEffect(() => {
    void bootstrapSession(false);
  }, []);

  const prevShowArchivedRef = useRef(showArchived);
  useEffect(() => {
    if (prevShowArchivedRef.current === showArchived) return;
    prevShowArchivedRef.current = showArchived;
    if (me) void refreshSpaces(showArchived);
  }, [me, showArchived, refreshSpaces]);

  const refreshModels = useCallback(() => {
    const session = sessionRef.current;
    void api
      .models(true)
      .then((next) => {
        if (sessionRef.current !== session) return;
        setModelsCatalog((prev) => (JSON.stringify(prev) === JSON.stringify(next) ? prev : next));
      })
      .catch(() => undefined);
  }, []);

  const { liveConnectedRef, refreshUnread } = unread;
  useEffect(() => {
    if (!me || reauthOverlay) return;
    const extra = Math.random() * 0.2;
    const poll = () => {
      if (document.hidden) return;
      const told = liveConnectedRef.current;
      const now = Date.now();
      const withPending =
        now - pendingAskedAtRef.current >=
        (told && !pendingFailedRef.current ? PENDING_BACKUP_MS : PENDING_POLL_MS);
      if (withPending) refreshModels();
      if (!told) void refreshUnread();
      if (!told || now - spacesAskedAtRef.current >= SPACES_BACKUP_MS * (1 + extra))
        void refreshSpaces(showArchived, withPending);
      else if (withPending) void refreshPending();
    };
    const looked = () => {
      if (document.hidden) return;
      refreshModels();
      void refreshSpaces(showArchived);
      void refreshUnread();
    };
    const timer = window.setInterval(poll, SPACES_POLL_MS);
    document.addEventListener("visibilitychange", looked);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", looked);
    };
  }, [
    me,
    reauthOverlay,
    showArchived,
    refreshSpaces,
    refreshPending,
    refreshModels,
    liveConnectedRef,
    refreshUnread,
  ]);

  useEffect(() => {
    if (!me || !activeSpaceId) return;
    setRecentSpaceIds(recordRecentSpace(me.principal_id, activeSpaceId));
  }, [me, activeSpaceId]);

  const handleNotificationsChanged = useCallback(() => {
    void unread.refreshUnread();
  }, [unread.refreshUnread]);
  return handleNotificationsChanged;
}
