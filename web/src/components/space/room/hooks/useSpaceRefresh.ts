import { api, setCachedSpace } from "@/lib/api";
import { getCacheEpoch } from "@/lib/http/cache-epoch";
import { searchApi } from "@/lib/search/search-api";
import { type RefObject, useCallback } from "react";
import { useLoadingState } from "./useLoadingState";
import { usePagingState } from "./usePagingState";
import { useRoomState } from "./useRoomState";
import { compareMessages, mergeIncrementalMessages } from "../room-helpers";

type UseSpaceRefreshOptions = {
  callbacksRef: RefObject<{
    onRefreshSpaces: () => void;
    onAuthExpired: () => void;
    onSpaceMissing: (() => void) | undefined;
    onClearFocusMessage: (() => void) | undefined;
    onConsumedPrompt: (() => void) | undefined;
  }>;
  room: ReturnType<typeof useRoomState>;
  paging: ReturnType<typeof usePagingState>;
  loading: ReturnType<typeof useLoadingState>;
  cancelPendingSendRefresh: (taskId: string) => void;
  loadSecondaryData: (sid: string, ep: number, opts?: { skipTasks?: boolean }) => void;
};

export function useSpaceRefresh({
  callbacksRef,
  room,
  paging,
  loading,
  cancelPendingSendRefresh,
  loadSecondaryData,
}: UseSpaceRefreshOptions) {
  const { messagesRef, setMessages, setSpace } = room;
  const { olderCursorRef, setOlderCursor, newerCursorRef } = paging;
  const { sendFallbackTimersRef, lastSpaceIdRef, setLoadingSpace, setLoadError, spaceFetchSeqRef } = loading;

  const refreshSpaceData = useCallback(
    async (sid: string) => {
      const ep = getCacheEpoch();
      const spaceSeq = ++spaceFetchSeqRef.current;
      try {
        const [sp, latest] = await Promise.all([api.space(sid), searchApi.messagesPage(sid, { limit: 60 })]);
        if (lastSpaceIdRef.current !== sid) return;
        if (spaceFetchSeqRef.current === spaceSeq) {
          setSpace(sp);
          setCachedSpace(sid, { space: sp }, ep);
        }
        setLoadingSpace(false);
        setLoadError(undefined);

        if (newerCursorRef.current === null) {
          const cur = messagesRef.current;
          const existingIds = new Set(cur.map((m) => m.message_id));
          const touchesLoaded = cur.length > 0 && latest.messages.some((m) => existingIds.has(m.message_id));
          const shouldResetToLatest = cur.length === 0 || (latest.messages.length > 0 && !touchesLoaded);
          if (shouldResetToLatest) {
            setMessages(latest.messages);
            setOlderCursor(latest.older);
            olderCursorRef.current = latest.older;
            setCachedSpace(sid, { messages: latest.messages, olderCursor: latest.older }, ep);
          } else {
            setMessages((prev) => {
              let accepted = latest.messages;
              if (prev.length > 0 && olderCursorRef.current !== null) {
                const prevIds = new Set(prev.map((m) => m.message_id));
                const oldestLoaded = prev[0]!;
                accepted = latest.messages.filter(
                  (m) => prevIds.has(m.message_id) || compareMessages(m, oldestLoaded) >= 0,
                );
              }
              const merged = mergeIncrementalMessages(prev, accepted);
              setCachedSpace(
                sid,
                { messages: merged.slice(-60), olderCursor: olderCursorRef.current ?? latest.older },
                ep,
              );
              return merged;
            });
          }
        } else {
          setMessages((prev) => {
            const existingIds = new Set(prev.map((m) => m.message_id));
            const overlapping = latest.messages.filter((m) => existingIds.has(m.message_id));
            return overlapping.length > 0 ? mergeIncrementalMessages(prev, overlapping) : prev;
          });
        }
        loadSecondaryData(sid, ep);
      } catch (err: any) {
        if (lastSpaceIdRef.current !== sid) return;
        if (err?.status === 401) {
          callbacksRef.current.onAuthExpired();
          return;
        }
        if (err?.status === 404 || err?.status === 403) {
          setLoadError("This space is not available.");
          callbacksRef.current.onSpaceMissing?.();
        }
      }
    },
    [loadSecondaryData],
  );
  const scheduleSendFallbackRefresh = useCallback(
    (sid: string, taskId: string) => {
      cancelPendingSendRefresh(taskId);
      const timer = window.setTimeout(() => {
        sendFallbackTimersRef.current.delete(taskId);
        if (lastSpaceIdRef.current === sid) void refreshSpaceData(sid);
      }, 1200);
      sendFallbackTimersRef.current.set(taskId, timer);
    },
    [cancelPendingSendRefresh, refreshSpaceData],
  );
  return { refreshSpaceData, scheduleSendFallbackRefresh };
}
