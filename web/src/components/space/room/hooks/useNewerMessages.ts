import type { Message } from "@/lib/api";
import { searchApi } from "@/lib/search/search-api";
import { type RefObject, type Dispatch, type SetStateAction, useCallback, useRef } from "react";
import type { MessageFeedHandle } from "../../feed/feed-types";
import { usePagingState } from "./usePagingState";
import { mergeIncrementalMessages } from "../room-helpers";

type UseNewerMessagesOptions = {
  callbacksRef: RefObject<{
    onRefreshSpaces: () => void;
    onAuthExpired: () => void;
    onSpaceMissing: (() => void) | undefined;
    onClearFocusMessage: (() => void) | undefined;
    onConsumedPrompt: (() => void) | undefined;
  }>;
  setMessages: Dispatch<SetStateAction<Message[]>>;
  paging: ReturnType<typeof usePagingState>;
  feedListRef: RefObject<MessageFeedHandle | null>;
  lastSpaceIdRef: RefObject<string>;
  setFocusNotice: Dispatch<SetStateAction<string | null>>;
};

export function useNewerMessages({
  callbacksRef,
  setMessages,
  paging,
  feedListRef,
  lastSpaceIdRef,
  setFocusNotice,
}: UseNewerMessagesOptions) {
  const {
    setOlderCursor,
    newerCursorRef,
    setNewerCursor,
    loadingNewerRef,
    setLoadingNewer,
    pageSeqRef,
    setLoadingPage,
    setPagingError,
    setPendingLiveCount,
  } = paging;

  const loadNewer = useCallback(async () => {
    const cursor = newerCursorRef.current;
    if (!cursor || loadingNewerRef.current) return;
    const sid = lastSpaceIdRef.current;
    const seq = pageSeqRef.current;
    loadingNewerRef.current = true;
    setLoadingNewer(true);
    setPagingError(null);
    try {
      const page = await searchApi.messagesPage(sid, { after: cursor, limit: 60 });
      if (lastSpaceIdRef.current !== sid || pageSeqRef.current !== seq) return;
      setMessages((prev) => mergeIncrementalMessages(prev, page.messages));
      setNewerCursor(page.newer);
      if (page.newer === null) {
        setPendingLiveCount(0);
        callbacksRef.current.onClearFocusMessage?.();
      }
    } catch (err: any) {
      if (lastSpaceIdRef.current !== sid || pageSeqRef.current !== seq) return;
      if (err?.status === 401) {
        callbacksRef.current.onAuthExpired();
      } else {
        setPagingError((err as Error).message || "Could not load newer messages.");
      }
    } finally {
      if (lastSpaceIdRef.current === sid) {
        loadingNewerRef.current = false;
        setLoadingNewer(false);
      }
    }
  }, []);
  const handledFocusRef = useRef<string | null>(null);
  const jumpToLatest = useCallback(async () => {
    const sid = lastSpaceIdRef.current;
    const seq = ++pageSeqRef.current;
    handledFocusRef.current = null;
    setFocusNotice(null);
    setPagingError(null);
    setLoadingPage(true);
    callbacksRef.current.onClearFocusMessage?.();
    try {
      const latest = await searchApi.messagesPage(sid, { limit: 60 });
      if (lastSpaceIdRef.current !== sid || pageSeqRef.current !== seq) return;
      setMessages(latest.messages);
      setOlderCursor(latest.older);
      setNewerCursor(null);
      setPendingLiveCount(0);
      setLoadingPage(false);
      feedListRef.current?.scrollToBottom(true);
    } catch (err: any) {
      if (lastSpaceIdRef.current !== sid || pageSeqRef.current !== seq) return;
      setLoadingPage(false);
      if (err?.status === 401) callbacksRef.current.onAuthExpired();
      else setPagingError((err as Error).message || "Could not load latest messages.");
    }
  }, []);
  return { loadNewer, handledFocusRef, jumpToLatest };
}
