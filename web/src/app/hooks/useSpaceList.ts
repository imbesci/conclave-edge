import { type Person, type Space, api } from "@/lib/api";
import type { AppRoute } from "@/lib/navigation/route-types";
import { type RefObject, type Dispatch, type SetStateAction, useCallback, useRef, useEffect } from "react";

export const TOLD_SPREAD_MS = 1000;
export const TOLD_GAP_MS = 3000;
type UseSpaceListOptions = {
  sessionRef: RefObject<number>;
  me: Person | null;
  reauthOverlay: boolean;
  setReauthOverlay: Dispatch<SetStateAction<boolean>>;
  setSpaces: Dispatch<SetStateAction<Space[]>>;
  showArchived: boolean;
  navigate: (next: AppRoute, replace?: boolean, opts?: { confirmed?: boolean }) => void;
  spacesAskedAtRef: RefObject<number>;
  spacesAskRef: RefObject<{ asked: number; shown: number }>;
  pendingAskedAtRef: RefObject<number>;
  refreshPending: () => Promise<void>;
};
export function useSpaceList({
  sessionRef,
  me,
  reauthOverlay,
  setReauthOverlay,
  setSpaces,
  showArchived,
  navigate,
  spacesAskedAtRef,
  spacesAskRef,
  pendingAskedAtRef,
  refreshPending,
}: UseSpaceListOptions) {
  const refreshSpaces = useCallback(
    async (archived = showArchived, withPending = true) => {
      const session = sessionRef.current;
      spacesAskedAtRef.current = Date.now();
      const ask = ++spacesAskRef.current.asked;
      try {
        const [spList] = await Promise.all([
          api.spaces(archived),
          withPending ? refreshPending() : undefined,
        ]);
        if (sessionRef.current !== session) return null;
        if (ask < spacesAskRef.current.shown) return spList;
        spacesAskRef.current.shown = ask;
        setSpaces((prev) => (JSON.stringify(prev) === JSON.stringify(spList) ? prev : spList));
        return spList;
      } catch (err: any) {
        spacesAskedAtRef.current = 0;
        if (sessionRef.current === session && err?.status === 401) {
          setReauthOverlay(true);
        }
        return null;
      }
    },
    [showArchived, refreshPending],
  );

  const handleAuthExpired = useCallback(() => {
    setReauthOverlay(true);
  }, []);

  const handleRoomsChanged = useCallback(() => {
    void refreshSpaces(showArchived);
  }, [refreshSpaces, showArchived]);

  const refreshRoomsRef = useRef(refreshSpaces);
  refreshRoomsRef.current = refreshSpaces;
  const toldTimersRef = useRef<{ rooms?: number; pending?: number }>({});
  const askSoon = useCallback((what: "rooms" | "pending", askedAt: number, ask: () => void) => {
    const timers = toldTimersRef.current;
    if (document.hidden || timers[what] !== undefined) return;
    timers[what] = window.setTimeout(
      () => {
        timers[what] = undefined;
        ask();
      },
      Math.max(askedAt + TOLD_GAP_MS - Date.now(), 0) + Math.random() * TOLD_SPREAD_MS,
    );
  }, []);
  const handleToldRoomsChanged = useCallback(
    () => askSoon("rooms", spacesAskedAtRef.current, () => void refreshRoomsRef.current(undefined, false)),
    [askSoon],
  );
  const handleToldPendingChanged = useCallback(
    () => askSoon("pending", pendingAskedAtRef.current, () => void refreshPending()),
    [askSoon, refreshPending],
  );
  useEffect(
    () => () => {
      window.clearTimeout(toldTimersRef.current.rooms);
      window.clearTimeout(toldTimersRef.current.pending);
      toldTimersRef.current = {};
    },
    [me?.principal_id, reauthOverlay],
  );

  const handleSelectSpace = useCallback(
    (sid: string) => navigate({ view: "space", spaceId: sid }),
    [navigate],
  );
  return {
    refreshSpaces,
    handleAuthExpired,
    handleRoomsChanged,
    handleToldRoomsChanged,
    handleToldPendingChanged,
    handleSelectSpace,
  };
}
