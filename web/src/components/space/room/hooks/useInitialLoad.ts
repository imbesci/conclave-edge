import { type Message, api, setCachedSpace } from "@/lib/api";
import { getCacheEpoch } from "@/lib/http/cache-epoch";
import type { ReviewAnchor } from "@/lib/review/review-types";
import { searchApi } from "@/lib/search/search-api";
import { type RefObject, type Dispatch, type SetStateAction, useState, useCallback } from "react";
import type { MessageFeedHandle } from "../../feed/feed-types";
import { usePanelState } from "./usePanelState";
import { useLoadingState } from "./useLoadingState";
import { usePagingState } from "./usePagingState";
import { useRoomState } from "./useRoomState";

type UseInitialLoadOptions = {
  callbacksRef: RefObject<{
    onRefreshSpaces: () => void;
    onAuthExpired: () => void;
    onSpaceMissing: (() => void) | undefined;
    onClearFocusMessage: (() => void) | undefined;
    onConsumedPrompt: (() => void) | undefined;
  }>;
  room: ReturnType<typeof useRoomState>;
  paging: ReturnType<typeof usePagingState>;
  flashHighlight: (messageId: string) => void;
  feedListRef: RefObject<MessageFeedHandle | null>;
  loading: ReturnType<typeof useLoadingState>;
  loadSecondaryData: (sid: string, ep: number, opts?: { skipTasks?: boolean }) => void;
  setActiveArtifact: Dispatch<
    SetStateAction<{
      id: string;
      page?: number | null;
      ord?: number | null;
      highlight?: string | null;
      anchor?: ReviewAnchor | null;
      jump?: number;
      commentId?: string | null;
      reviewId?: string | null;
    } | null>
  >;
  panels: ReturnType<typeof usePanelState>;
};

export function useInitialLoad({
  callbacksRef,
  room,
  paging,
  flashHighlight,
  feedListRef,
  loading,
  loadSecondaryData,
  setActiveArtifact,
  panels,
}: UseInitialLoadOptions) {
  const { setMessages, setTasks, setSpace, setFreshTasksOf } = room;
  const { setOlderCursor, setNewerCursor, pageSeqRef, setLoadingPage, setPagingError, setPendingLiveCount } =
    paging;
  const { lastSpaceIdRef, setLoadingSpace, setLoadError, spaceFetchSeqRef } = loading;
  const { setThreadRoot, setFocusNotice, setFocusThreadReplyId, setCitationTarget, setProofTarget } = panels;

  const [shareMessage, setShareMessage] = useState<Message | null>(null);
  const loadSpaceInitial = useCallback(
    async (sid: string, aroundId?: string | null) => {
      const ep = getCacheEpoch();
      const seq = ++pageSeqRef.current;
      const spaceSeq = ++spaceFetchSeqRef.current;
      setLoadingPage(true);
      setPagingError(null);
      setFocusNotice(null);
      const tasksPromise = api.spaceTasks(sid).then(
        (t) => {
          if (lastSpaceIdRef.current === sid) {
            setTasks(t);
            setFreshTasksOf(sid);
            setCachedSpace(sid, { tasks: t }, ep);
          }
          return t;
        },
        () => null,
      );
      try {
        const spPromise = api.space(sid);
        if (aroundId) {
          const [sp, aroundRes] = await Promise.all([
            spPromise,
            searchApi
              .messagesPage(sid, { around: aroundId, limit: 60 })
              .then((page) => ({ ok: true as const, page }))
              .catch((err) => ({ ok: false as const, err })),
          ]);
          if (lastSpaceIdRef.current !== sid || pageSeqRef.current !== seq) return;
          if (spaceFetchSeqRef.current === spaceSeq) {
            setSpace(sp);
            setCachedSpace(sid, { space: sp }, ep);
          }
          setLoadingSpace(false);
          setLoadError(undefined);
          if (aroundRes.ok) {
            const page = aroundRes.page;
            setMessages(page.messages);
            setOlderCursor(page.older);
            setNewerCursor(page.newer);
            setPendingLiveCount(0);
            setLoadingPage(false);
            const feedTarget = page.thread_root_id ?? page.focus_id ?? aroundId;
            flashHighlight(feedTarget);
            feedListRef.current?.scrollToMessage(feedTarget);
            const wantThread = Boolean(new URLSearchParams(window.location.search).get("thread"));
            if (page.thread_root_id) {
              const rootMsg = page.messages.find((m) => m.message_id === page.thread_root_id);
              if (rootMsg) {
                setActiveArtifact(null);
                setCitationTarget(null);
                setProofTarget(null);
                setShareMessage(null);
                setThreadRoot(rootMsg);
                setFocusThreadReplyId(page.focus_id ?? aroundId);
              }
            } else if (wantThread) {
              const rootMsg = page.messages.find((m) => m.message_id === feedTarget);
              if (rootMsg) {
                setActiveArtifact(null);
                setCitationTarget(null);
                setProofTarget(null);
                setShareMessage(null);
                setThreadRoot(rootMsg);
                setFocusThreadReplyId(null);
              }
            }
            loadSecondaryData(sid, ep, { skipTasks: true });
            return;
          }
          const aroundErr: any = aroundRes.err;
          if (aroundErr?.status === 401) {
            callbacksRef.current.onAuthExpired();
            return;
          }
          if (aroundErr?.status === 404) {
            setFocusNotice("That message is not available.");
          } else {
            setPagingError((aroundErr as Error).message || "Could not jump to that message.");
          }
          const latest = await searchApi.messagesPage(sid, { limit: 60 });
          if (lastSpaceIdRef.current !== sid || pageSeqRef.current !== seq) return;
          setMessages(latest.messages);
          setOlderCursor(latest.older);
          setNewerCursor(null);
          setPendingLiveCount(0);
          setLoadingPage(false);
          setCachedSpace(sid, { messages: latest.messages, olderCursor: latest.older }, ep);
          feedListRef.current?.scrollToBottom(true);
          loadSecondaryData(sid, ep, { skipTasks: true });
          return;
        }

        const [sp, latest] = await Promise.all([spPromise, searchApi.messagesPage(sid, { limit: 60 })]);
        void tasksPromise;
        if (lastSpaceIdRef.current !== sid || pageSeqRef.current !== seq) return;
        if (spaceFetchSeqRef.current === spaceSeq) {
          setSpace(sp);
          setCachedSpace(sid, { space: sp }, ep);
        }
        setLoadingSpace(false);
        setLoadError(undefined);
        setMessages(latest.messages);
        setOlderCursor(latest.older);
        setNewerCursor(null);
        setPendingLiveCount(0);
        setLoadingPage(false);
        setCachedSpace(sid, { messages: latest.messages, olderCursor: latest.older }, ep);
        feedListRef.current?.scrollToBottom(true);
        loadSecondaryData(sid, ep, { skipTasks: true });
      } catch (err: any) {
        if (lastSpaceIdRef.current !== sid || pageSeqRef.current !== seq) return;
        setLoadingSpace(false);
        setLoadingPage(false);
        if (err?.status === 401) {
          callbacksRef.current.onAuthExpired();
          return;
        }
        if (err?.status === 404 || err?.status === 403) {
          setLoadError("This space is not available.");
          callbacksRef.current.onSpaceMissing?.();
          return;
        }
        setLoadError((err as Error).message || "Could not load space.");
      }
    },
    [flashHighlight, loadSecondaryData],
  );
  return { shareMessage, setShareMessage, loadSpaceInitial };
}
