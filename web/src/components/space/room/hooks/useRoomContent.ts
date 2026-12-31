import type { Message, ThreadModelPref, LiveHandle } from "@/lib/api";
import { type RefObject, type Dispatch, type SetStateAction, useState, type ForwardedRef } from "react";
import type { SpaceComposerHandle } from "../../composer/composer-types";
import type { MessageFeedHandle } from "../../feed/feed-types";
import type { SpaceViewHandle } from "../room-types";
import type { SpaceViewProps } from "../space-view-props";
import { useModelPreference } from "./useModelPreference";
import type { ArtifactRouteChange } from "./useOpenArtifact";
import { useOpenQuestions } from "./useOpenQuestions";
import { useRoomLoading } from "./useRoomLoading";
import { useRoomPanelClosing } from "./useRoomPanelClosing";
import { useRoomStores } from "./useRoomStores";
import { useThreadReadMarks } from "./useThreadReadMarks";

type UseRoomReadingOptions = {
  spaceId: string;
  initialArtifactId: string | undefined;
  initialArtifactPage: number | undefined;
  initialArtifactHighlight: string | undefined;
  initialArtifactCommentId: string | undefined;
  initialArtifactReviewId: string | undefined;
  me: string;
  onMarkThreadRead: ((spaceId: string, threadRootId: string) => void) | undefined;
  onArtifactRouteChange: ArtifactRouteChange | undefined;
  roomStores: ReturnType<typeof useRoomStores>;
  callbacksRef: ReturnType<typeof useRoomStores>["tabVisibleState"]["callbacksRef"];
  threadRoot: Message | null;
  modelPreference: {
    modelPref: ThreadModelPref;
    handleModelPrefChange: (next: ThreadModelPref) => void;
    composerRef: RefObject<SpaceComposerHandle | null>;
    liveRef: RefObject<LiveHandle | null>;
    highlightedMessageId: string | null;
    setHighlightedMessageId: Dispatch<SetStateAction<string | null>>;
    flashHighlight: (messageId: string) => void;
    feedListRef: RefObject<MessageFeedHandle | null>;
    scrollToBottom: (force?: boolean) => void;
  };
};
function useRoomReading({
  spaceId,
  initialArtifactId,
  initialArtifactPage,
  initialArtifactHighlight,
  initialArtifactCommentId,
  initialArtifactReviewId,
  me,
  onMarkThreadRead,
  onArtifactRouteChange,
  roomStores,
  callbacksRef,
  threadRoot,
  modelPreference,
}: UseRoomReadingOptions) {
  const { focusMessageIdRef, marks, room, paging, loading, panels, pendingSendRefreshes } = roomStores;
  const { cancelPendingSendRefresh, clearAllPendingSendRefreshes } = pendingSendRefreshes;
  const { liveRef, setHighlightedMessageId, flashHighlight, feedListRef, scrollToBottom } = modelPreference;

  const roomLoading = useRoomLoading({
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
  });
  const threadReadMarks = useThreadReadMarks(spaceId, me, onMarkThreadRead, threadRoot);

  const [liveReviewTick, setLiveReviewTick] = useState(0);
  const [liveMessageTick, setLiveMessageTick] = useState(0);

  const roomPanelClosing = useRoomPanelClosing({
    spaceId,
    initialArtifactId,
    initialArtifactPage,
    initialArtifactHighlight,
    initialArtifactCommentId,
    initialArtifactReviewId,
    me,
    onArtifactRouteChange,
    focusMessageIdRef,
    marks,
    callbacksRef,
    room,
    paging,
    loading,
    cancelPendingSendRefresh,
    clearAllPendingSendRefreshes,
    panels,
    liveRef,
    setHighlightedMessageId,
    scrollToBottom,
    roomLoading,
    setLiveReviewTick,
    setLiveMessageTick,
  });
  return { roomLoading, threadReadMarks, liveReviewTick, liveMessageTick, roomPanelClosing };
}
function useRoomContentLoading(
  {
    spaceId,
    initialArtifactId,
    initialArtifactPage,
    initialArtifactHighlight,
    initialArtifactCommentId,
    initialArtifactReviewId,
    pendingPrompt,
    me,
    modelsCatalog,
    roomUnread,
    onMarkRoomRead,
    onMarkThreadRead,
    onArtifactRouteChange,
  }: SpaceViewProps,
  ref: ForwardedRef<SpaceViewHandle>,
  roomStores: ReturnType<typeof useRoomStores>,
) {
  const { marks, tabVisibleState, room, paging, panels } = roomStores;
  const { tabVisible, callbacksRef } = tabVisibleState;
  const { messages, space } = room;
  const { olderCursor, newerCursor } = paging;
  const { threadRoot } = panels;
  const modelPreference = useModelPreference({
    spaceId,
    pendingPrompt,
    me,
    modelsCatalog,
    ref,
    callbacksRef,
  });
  const { roomLoading, threadReadMarks, liveReviewTick, liveMessageTick, roomPanelClosing } = useRoomReading({
    spaceId,
    initialArtifactId,
    initialArtifactPage,
    initialArtifactHighlight,
    initialArtifactCommentId,
    initialArtifactReviewId,
    me,
    onMarkThreadRead,
    onArtifactRouteChange,
    roomStores,
    callbacksRef,
    threadRoot,
    modelPreference,
  });

  const openQuestionsState = useOpenQuestions({
    spaceId,
    me,
    roomUnread,
    onMarkRoomRead,
    tabVisible,
    messages,
    olderCursor,
    newerCursor,
    space,
    marks,
  });
  return {
    modelPreference,
    roomLoading,
    threadReadMarks,
    liveReviewTick,
    liveMessageTick,
    roomPanelClosing,
    openQuestionsState,
  };
}
export function useRoomContent(
  props: SpaceViewProps,
  ref: ForwardedRef<SpaceViewHandle>,
  roomStores: ReturnType<typeof useRoomStores>,
) {
  const {
    modelPreference,
    roomLoading,
    threadReadMarks,
    liveReviewTick,
    liveMessageTick,
    roomPanelClosing,
    openQuestionsState,
  } = useRoomContentLoading(props, ref, roomStores);

  return {
    modelPreference,
    roomLoading,
    threadReadMarks,
    liveReviewTick,
    liveMessageTick,
    roomPanelClosing,
    openQuestionsState,
  };
}
