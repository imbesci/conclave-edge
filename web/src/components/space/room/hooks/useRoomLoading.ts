import type { Message } from "@/lib/api";
import type { ReviewAnchor } from "@/lib/review/review-types";
import { searchApi } from "@/lib/search/search-api";
import { useCallback, useState, type Dispatch, type RefObject, type SetStateAction } from "react";
import type { MessageFeedHandle } from "../../feed/feed-types";
import { usePanelState } from "./usePanelState";
import { useLoadingState } from "./useLoadingState";
import { usePagingState } from "./usePagingState";
import { useRoomState } from "./useRoomState";
import { useInitialLoad } from "./useInitialLoad";
import { useNewerMessages } from "./useNewerMessages";
import { useSpaceRefresh } from "./useSpaceRefresh";
import { mergeIncrementalMessages } from "../room-helpers";
import { useSecondaryData } from "./useSecondaryData";

type UseActiveArtifactOptions = {
  initialArtifactId: string | undefined;
  initialArtifactPage: number | undefined;
  initialArtifactHighlight: string | undefined;
  initialArtifactCommentId: string | undefined;
  initialArtifactReviewId: string | undefined;
};
export function useActiveArtifact({
  initialArtifactId,
  initialArtifactPage,
  initialArtifactHighlight,
  initialArtifactCommentId,
  initialArtifactReviewId,
}: UseActiveArtifactOptions) {
  const [activeArtifact, setActiveArtifact] = useState<{
    id: string;
    page?: number | null;
    ord?: number | null;
    highlight?: string | null;
    anchor?: ReviewAnchor | null;
    jump?: number;
    commentId?: string | null;
    reviewId?: string | null;
  } | null>(() => {
    if (!initialArtifactId) return null;
    const urlParams = new URLSearchParams(window.location.search);
    return {
      id: initialArtifactId,
      page: initialArtifactPage ?? null,
      highlight: initialArtifactHighlight ?? null,
      commentId: initialArtifactCommentId ?? urlParams.get("comment"),
      reviewId: initialArtifactReviewId ?? urlParams.get("review"),
    };
  });
  return { activeArtifact, setActiveArtifact };
}
type UseOlderMessagesOptions = {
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
};
export function useOlderMessages({
  callbacksRef,
  setMessages,
  paging,
  feedListRef,
  lastSpaceIdRef,
}: UseOlderMessagesOptions) {
  const { olderCursorRef, setOlderCursor, loadingOlderRef, setLoadingOlder, pageSeqRef, setPagingError } =
    paging;

  const loadOlder = useCallback(async () => {
    const cursor = olderCursorRef.current;
    if (!cursor || loadingOlderRef.current) return;
    const sid = lastSpaceIdRef.current;
    const seq = pageSeqRef.current;
    loadingOlderRef.current = true;
    setLoadingOlder(true);
    setPagingError(null);
    try {
      const page = await searchApi.messagesPage(sid, { before: cursor, limit: 60 });
      if (lastSpaceIdRef.current !== sid || pageSeqRef.current !== seq) return;
      feedListRef.current?.captureAnchor();
      setMessages((prev) => mergeIncrementalMessages(prev, page.messages));
      setOlderCursor(page.older);
    } catch (err: any) {
      if (lastSpaceIdRef.current !== sid || pageSeqRef.current !== seq) return;
      if (err?.status === 401) {
        callbacksRef.current.onAuthExpired();
      } else {
        setPagingError((err as Error).message || "Could not load older messages.");
      }
    } finally {
      if (lastSpaceIdRef.current === sid) {
        loadingOlderRef.current = false;
        setLoadingOlder(false);
      }
    }
  }, []);
  return loadOlder;
}
type UseRoomLoadingOptions = {
  initialArtifactId: string | undefined;
  initialArtifactPage: number | undefined;
  initialArtifactHighlight: string | undefined;
  initialArtifactCommentId: string | undefined;
  initialArtifactReviewId: string | undefined;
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
  panels: ReturnType<typeof usePanelState>;
  flashHighlight: (messageId: string) => void;
  feedListRef: RefObject<MessageFeedHandle | null>;
};

export function useRoomLoading({
  initialArtifactId,
  initialArtifactPage,
  initialArtifactHighlight,
  initialArtifactCommentId,
  initialArtifactReviewId,
  callbacksRef,
  room,
  paging,
  loading,
  cancelPendingSendRefresh,
  panels,
  flashHighlight,
  feedListRef,
}: UseRoomLoadingOptions) {
  const { setMessages } = room;
  const { lastSpaceIdRef } = loading;
  const { setFocusNotice } = panels;

  const { loadSecondaryData, refreshTasks } = useSecondaryData({
    room,
    lastSpaceIdRef,
  });
  const { activeArtifact, setActiveArtifact } = useActiveArtifact({
    initialArtifactId,
    initialArtifactPage,
    initialArtifactHighlight,
    initialArtifactCommentId,
    initialArtifactReviewId,
  });

  const { shareMessage, setShareMessage, loadSpaceInitial } = useInitialLoad({
    callbacksRef,
    room,
    paging,
    flashHighlight,
    feedListRef,
    loading,
    loadSecondaryData,
    setActiveArtifact,
    panels,
  });
  const { refreshSpaceData, scheduleSendFallbackRefresh } = useSpaceRefresh({
    callbacksRef,
    room,
    paging,
    loading,
    cancelPendingSendRefresh,
    loadSecondaryData,
  });
  const loadOlder = useOlderMessages({
    callbacksRef,
    setMessages,
    paging,
    feedListRef,
    lastSpaceIdRef,
  });
  const { loadNewer, handledFocusRef, jumpToLatest } = useNewerMessages({
    callbacksRef,
    setMessages,
    paging,
    feedListRef,
    lastSpaceIdRef,
    setFocusNotice,
  });
  return {
    refreshTasks,
    activeArtifact,
    setActiveArtifact,
    shareMessage,
    setShareMessage,
    loadSpaceInitial,
    refreshSpaceData,
    scheduleSendFallbackRefresh,
    loadOlder,
    loadNewer,
    handledFocusRef,
    jumpToLatest,
  };
}
