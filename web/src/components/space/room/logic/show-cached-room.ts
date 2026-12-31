import { getCachedSpace } from "@/lib/api";
import type { RefObject, Dispatch, SetStateAction } from "react";
import { usePagingState } from "../hooks/usePagingState";
import { usePanelState } from "../hooks/usePanelState";
import { useRoomState } from "../hooks/useRoomState";
import { useUnreadMarks } from "../hooks/useUnreadMarks";
import { useLoadingState } from "../hooks/useLoadingState";

type ShowCachedRoomOptions = {
  spaceId: string;
  focusMessageIdRef: RefObject<string | undefined>;
  setHighlightedMessageId: Dispatch<SetStateAction<string | null>>;
  handledFocusRef: RefObject<string | null>;
  marks: ReturnType<typeof useUnreadMarks>;
  room: ReturnType<typeof useRoomState>;
  paging: ReturnType<typeof usePagingState>;
  loading: ReturnType<typeof useLoadingState>;
  panels: ReturnType<typeof usePanelState>;
};

export function showCachedRoom({
  spaceId,
  focusMessageIdRef,
  setHighlightedMessageId,
  handledFocusRef,
  marks,
  room,
  paging,
  loading,
  panels,
}: ShowCachedRoomOptions) {
  const { roomUnreadRef, manualUnreadRef, lastMarkedMsgRef, capturedUnreadSpaceRef, setNewSinceAt } = marks;
  const {
    setMessages,
    setFiles,
    filesRef,
    setMemories,
    memoriesRef,
    setApprovals,
    approvalsRef,
    setStreams,
    setTasks,
    setSpace,
    spaceEpochRef,
    setFreshTasksOf,
    setMemoriesLoaded,
    setBindings,
    setSkills,
    setPresence,
    setTyping,
  } = room;
  const {
    setOlderCursor,
    setNewerCursor,
    setLoadingOlder,
    setLoadingNewer,
    setLoadingPage,
    setPagingError,
    setPendingLiveCount,
  } = paging;
  const { lastSpaceIdRef, setLoadingSpace, setLoadError } = loading;
  const { setFocusNotice, setFocusThreadReplyId, returnThreadRef, citationSeqRef } = panels;

  lastSpaceIdRef.current = spaceId;
  returnThreadRef.current = null;
  citationSeqRef.current++;
  const initialFocus = focusMessageIdRef.current ?? null;
  handledFocusRef.current = initialFocus;
  manualUnreadRef.current = false;
  lastMarkedMsgRef.current = "";
  const initialUnread = roomUnreadRef.current;
  if (initialUnread && (initialUnread.unread > 0 || initialUnread.marked_unread)) {
    capturedUnreadSpaceRef.current = spaceId;
    setNewSinceAt(initialUnread.last_read_at);
  } else {
    capturedUnreadSpaceRef.current = "";
    setNewSinceAt(null);
  }
  const cached = initialFocus ? undefined : getCachedSpace(spaceId);
  setSpace(cached?.space);
  setMessages(cached?.messages ?? []);
  setOlderCursor(cached?.olderCursor ?? null);
  setNewerCursor(null);
  setLoadingPage(!cached?.messages);
  setLoadingOlder(false);
  setLoadingNewer(false);
  setPagingError(null);
  setFocusNotice(null);
  setHighlightedMessageId(null);
  setFocusThreadReplyId(null);
  setPendingLiveCount(0);
  setMemoriesLoaded(Boolean(cached?.memories));
  const initialFiles = cached?.files ?? [];
  const initialMemories = cached?.memories ?? [];
  filesRef.current = initialFiles;
  memoriesRef.current = initialMemories;
  approvalsRef.current = [];
  setFiles(initialFiles);
  setMemories(initialMemories);
  setApprovals([]);
  setTasks(cached?.tasks ?? []);
  setFreshTasksOf(undefined);
  setPresence(cached?.presence ?? []);
  setBindings(cached?.bindings ?? []);
  setSkills(cached?.skills ?? []);
  setTyping([]);
  setStreams({});
  setLoadingSpace(!cached?.space);
  spaceEpochRef.current = cached?.space?.current_epoch ?? null;
  setLoadError(undefined);
  return initialFocus;
}
