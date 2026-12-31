import { useFeature } from "@/lib/account/feature-flags";
import { getCachedSpace } from "@/lib/api";
import type { RoomUnread } from "@/lib/notifications/notification-types";
import { useRef, useEffect } from "react";
import { useLoadingState } from "./useLoadingState";
import { usePagingState } from "./usePagingState";
import { usePanelState } from "./usePanelState";
import { usePendingSendRefreshes } from "./usePendingSendRefreshes";
import { useRoomState } from "./useRoomState";
import { useTabVisible } from "./useTabVisible";
import { useUnreadMarks } from "./useUnreadMarks";

type UseRoomStoresOptions = {
  spaceId: string;
  focusMessageId: string | undefined;
  onConsumedPrompt: (() => void) | undefined;
  roomUnread: RoomUnread | undefined;
  onRefreshSpaces: () => void;
  onClearFocusMessage: (() => void) | undefined;
  onAuthExpired: () => void;
  onSpaceMissing: (() => void) | undefined;
};
export function useRoomStores({
  spaceId,
  focusMessageId,
  onConsumedPrompt,
  roomUnread,
  onRefreshSpaces,
  onClearFocusMessage,
  onAuthExpired,
  onSpaceMissing,
}: UseRoomStoresOptions) {
  const canModelPicker = useFeature("model_picker");
  const canSandboxPython = useFeature("sandbox_python");
  const canVerification = useFeature("verification");
  const focusMessageIdRef = useRef<string | undefined>(focusMessageId);
  focusMessageIdRef.current = focusMessageId;
  const marks = useUnreadMarks(roomUnread);

  const tabVisibleState = useTabVisible({
    onConsumedPrompt,
    onRefreshSpaces,
    onClearFocusMessage,
    onAuthExpired,
    onSpaceMissing,
  });
  const initialCache = focusMessageId ? undefined : getCachedSpace(spaceId);
  const room = useRoomState(initialCache);
  const { space, spaceEpochRef } = room;

  const paging = usePagingState(initialCache);

  const loading = useLoadingState(initialCache);
  const { sendFallbackTimersRef } = loading;

  const pendingSendRefreshes = usePendingSendRefreshes(sendFallbackTimersRef);

  const panels = usePanelState();
  const { setAsideTab } = panels;

  useEffect(() => {
    setAsideTab("overview");
  }, [spaceId]);

  useEffect(() => {
    spaceEpochRef.current = space?.current_epoch ?? null;
  }, [space?.current_epoch]);
  return {
    canModelPicker,
    canSandboxPython,
    canVerification,
    focusMessageIdRef,
    marks,
    tabVisibleState,
    room,
    paging,
    loading,
    pendingSendRefreshes,
    panels,
  };
}
