import type { SpaceViewCallbacks, ActiveArtifact } from "@/components/space/room/room-types";
import { live, type LiveHandle, type LiveUpdate } from "@/lib/api";
import { type RefObject, type Dispatch, type SetStateAction, useEffect } from "react";
import { useUnreadMarks } from "./useUnreadMarks";
import { useLoadingState } from "./useLoadingState";
import { usePagingState } from "./usePagingState";
import { usePanelState } from "./usePanelState";
import { useRoomLoading } from "./useRoomLoading";
import { useRoomState } from "./useRoomState";
import { openLinkedArtifact } from "../logic/open-linked-artifact";
import { newRoomFeedState, takeLiveUpdate } from "../logic/room-live-updates";
import { showCachedRoom } from "../logic/show-cached-room";
import { createStreamBatches } from "../logic/stream-batches";

export type UseRoomSessionOptions = {
  spaceId: string;
  initialArtifactId: string | undefined;
  initialArtifactPage: number | undefined;
  initialArtifactHighlight: string | undefined;
  initialArtifactCommentId: string | undefined;
  initialArtifactReviewId: string | undefined;
  me: string;
  focusMessageIdRef: RefObject<string | undefined>;
  marks: ReturnType<typeof useUnreadMarks>;
  callbacksRef: RefObject<SpaceViewCallbacks>;
  room: ReturnType<typeof useRoomState>;
  paging: ReturnType<typeof usePagingState>;
  loading: ReturnType<typeof useLoadingState>;
  cancelPendingSendRefresh: (taskId: string) => void;
  clearAllPendingSendRefreshes: () => void;
  panels: ReturnType<typeof usePanelState>;
  liveRef: RefObject<LiveHandle | null>;
  setHighlightedMessageId: Dispatch<SetStateAction<string | null>>;
  scrollToBottom: (force?: boolean) => void;
  roomLoading: ReturnType<typeof useRoomLoading>;
  setLiveReviewTick: Dispatch<SetStateAction<number>>;
  setLiveMessageTick: Dispatch<SetStateAction<number>>;
  activeArtifactRef: RefObject<ActiveArtifact | null>;
  closeArtifactRef: RefObject<() => void>;
};
export function useRoomSession(options: UseRoomSessionOptions) {
  const {
    spaceId,
    initialArtifactId,
    initialArtifactPage,
    initialArtifactHighlight,
    initialArtifactCommentId,
    initialArtifactReviewId,
    me,
    focusMessageIdRef,
    marks,
    room,
    paging,
    loading,
    clearAllPendingSendRefreshes,
    panels,
    liveRef,
    setHighlightedMessageId,
    scrollToBottom,
    roomLoading,
  } = options;
  const { setActiveArtifact, setShareMessage, loadSpaceInitial, refreshSpaceData, handledFocusRef } =
    roomLoading;

  useEffect(() => {
    const initialFocus = showCachedRoom({
      spaceId,
      focusMessageIdRef,
      setHighlightedMessageId,
      handledFocusRef,
      marks,
      room,
      paging,
      loading,
      panels,
    });
    openLinkedArtifact({
      initialArtifactId,
      initialArtifactPage,
      initialArtifactHighlight,
      initialArtifactCommentId,
      initialArtifactReviewId,
      setActiveArtifact,
      setShareMessage,
      panels,
    });

    void loadSpaceInitial(spaceId, initialFocus);

    const { setStreams } = room;
    const streams = createStreamBatches({
      setStreams,
      newerCursorRef: paging.newerCursorRef,
      scrollToBottom,
    });
    const feed = newRoomFeedState(streams);
    const handle = live(spaceId, (u: LiveUpdate) =>
      takeLiveUpdate(options, feed, u, () => handle.reconnect()),
    );

    liveRef.current = handle;
    return () => {
      streams.cancel();
      window.clearTimeout(feed.forgetEnded);
      clearAllPendingSendRefreshes();
      handle.close();
      if (liveRef.current === handle) liveRef.current = null;
    };
  }, [spaceId, me, loadSpaceInitial, refreshSpaceData, scrollToBottom]);
}
