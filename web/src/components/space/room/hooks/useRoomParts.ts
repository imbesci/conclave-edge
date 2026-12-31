import { type ForwardedRef, useMemo } from "react";
import type { SpaceViewHandle } from "../room-types";
import type { SpaceViewProps } from "../space-view-props";
import { useRoomCommands } from "./useRoomCommands";
import { useRoomContent } from "./useRoomContent";
import { useRoomNavigation } from "./useRoomNavigation";
import { useRoomStores } from "./useRoomStores";

export function useRoomParts(props: SpaceViewProps, ref: ForwardedRef<SpaceViewHandle>) {
  const {
    spaceId,
    focusMessageId,
    onConsumedPrompt,
    roomUnread,
    onRefreshSpaces,
    onClearFocusMessage,
    onAuthExpired,
    onSpaceMissing,
  } = props;
  const roomStores = useRoomStores({
    spaceId,
    focusMessageId,
    onConsumedPrompt,
    roomUnread,
    onRefreshSpaces,
    onClearFocusMessage,
    onAuthExpired,
    onSpaceMissing,
  });
  const { marks, tabVisibleState, room, paging, loading } = roomStores;
  const { manualUnreadRef } = marks;
  const { callbacksRef } = tabVisibleState;
  const { space, typing } = room;
  const { newerCursorRef } = paging;
  const { lastSpaceIdRef } = loading;
  const roomContent = useRoomContent(props, ref, roomStores);
  const { modelPreference, roomLoading, threadReadMarks, roomPanelClosing, openQuestionsState } = roomContent;
  const { composerRef } = modelPreference;
  const { markThreadSeen } = threadReadMarks;
  const { closeArtifact } = roomPanelClosing;
  const roomNavigation = useRoomNavigation({
    props,
    callbacksRef,
    roomStores,
    lastSpaceIdRef,
    roomContent,
    markThreadSeen,
  });
  const { roomFocus, openArtifact, taskStreams } = roomNavigation;
  const { setMobileAsideOpen } = roomFocus;
  const { liveThreadRoot } = taskStreams;
  const roomCommands = useRoomCommands({
    props,
    roomStores,
    callbacksRef,
    newerCursorRef,
    roomContent,
    markThreadSeen,
    setMobileAsideOpen,
    openArtifact,
    taskStreams,
  });
  const stablePeople = useMemo(() => space?.people ?? [], [space?.people]);
  const mainTyping = useMemo(() => typing.filter((p) => !p.thread_root_id), [typing]);
  const threadTyping = useMemo(
    () => (liveThreadRoot ? typing.filter((p) => p.thread_root_id === liveThreadRoot.message_id) : []),
    [typing, liveThreadRoot],
  );
  return {
    roomStores,
    manualUnreadRef,
    lastSpaceIdRef,
    roomContent,
    roomLoading,
    threadReadMarks,
    openQuestionsState,
    composerRef,
    closeArtifact,
    roomNavigation,
    liveThreadRoot,
    roomCommands,
    stablePeople,
    mainTyping,
    threadTyping,
  };
}
