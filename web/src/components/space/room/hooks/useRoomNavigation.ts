import { type RefObject, useEffect } from "react";
import type { SpaceViewProps } from "../space-view-props";
import { useOpenArtifact } from "./useOpenArtifact";
import { useRoomContent } from "./useRoomContent";
import { useRoomFocus } from "./useRoomFocus";
import { useRoomStores } from "./useRoomStores";
import { useRoomWindowEvents } from "./useRoomWindowEvents";
import { useTabVisible } from "./useTabVisible";
import { useTaskStreams } from "./useTaskStreams";

type UseRoomNavigationOptions = {
  props: SpaceViewProps;
  callbacksRef: ReturnType<typeof useTabVisible>["callbacksRef"];
  roomStores: ReturnType<typeof useRoomStores>;
  lastSpaceIdRef: RefObject<string>;
  roomContent: ReturnType<typeof useRoomContent>;
  markThreadSeen: (rootId: string, stamp?: string | null) => void;
};
export function useRoomNavigation({
  props,
  callbacksRef,
  roomStores,
  lastSpaceIdRef,
  roomContent,
  markThreadSeen,
}: UseRoomNavigationOptions) {
  const { room, paging, panels } = roomStores;
  const { modelPreference, roomLoading, roomPanelClosing } = roomContent;
  const {
    spaceId,
    initialArtifactId,
    initialArtifactPage,
    initialArtifactHighlight,
    initialArtifactCommentId,
    initialArtifactReviewId,
    focusMessageId,
    focusNoteId,
    onArtifactRouteChange,
  } = props;
  const { setMessages, messagesRef, memories, memoriesLoaded } = room;
  const { threadRoot, setFocusNotice } = panels;
  const { composerRef, flashHighlight, feedListRef } = modelPreference;
  const { setActiveArtifact, setShareMessage, handledFocusRef } = roomLoading;
  const roomFocus = useRoomFocus({
    spaceId,
    focusMessageId,
    focusNoteId,
    callbacksRef,
    setMessages,
    messagesRef,
    paging,
    flashHighlight,
    feedListRef,
    lastSpaceIdRef,
    setActiveArtifact,
    panels,
    setShareMessage,
    handledFocusRef,
    markThreadSeen,
  });
  const { mobileAsideOpen, setMobileAsideOpen } = roomFocus;
  const openArtifact = useOpenArtifact({ panels, roomLoading, setMobileAsideOpen, onArtifactRouteChange });
  const focusNoteMissing =
    Boolean(focusNoteId) && memoriesLoaded && !memories.some((m) => m.memory_id === focusNoteId);
  useEffect(() => {
    if (focusNoteMissing) setFocusNotice("That pinned note is not available.");
  }, [spaceId, focusNoteId, focusNoteMissing]);
  useRoomWindowEvents({
    initialArtifactId,
    initialArtifactPage,
    initialArtifactHighlight,
    initialArtifactCommentId,
    initialArtifactReviewId,
    panels,
    composerRef,
    roomLoading,
    roomPanelClosing,
    mobileAsideOpen,
    setMobileAsideOpen,
  });
  const taskStreams = useTaskStreams({ room, threadRoot });
  return { roomFocus, openArtifact, taskStreams };
}
