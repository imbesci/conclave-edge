import type { Skill, ThreadModelPref, LiveHandle, RoomMemory } from "@/lib/api";
import { useRoomPendingSends, mountRoomOwner } from "@/lib/rooms/pending-sends/room-sends";
import { type RefObject, useEffect, useState } from "react";
import { useMessageActions } from "./useMessageActions";
import { useOptimisticSend } from "./useOptimisticSend";
import { useRoomState } from "./useRoomState";
import { useSendMessage } from "./useSendMessage";
import { useSkillRun } from "./useSkillRun";
import { useSteering } from "./useSteering";

type UseRoomMessagingOptions = {
  spaceId: string;
  pendingPrompt: { id: number; text: string; skill?: Skill; send?: boolean } | null | undefined;
  me: string;
  onRefreshSpaces: () => void;
  onSelectSpace: (spaceId: string) => void;
  canModelPicker: boolean;
  canSandboxPython: boolean;
  canVerification: boolean;
  callbacksRef: RefObject<{
    onRefreshSpaces: () => void;
    onAuthExpired: () => void;
    onSpaceMissing: (() => void) | undefined;
    onClearFocusMessage: (() => void) | undefined;
    onConsumedPrompt: (() => void) | undefined;
  }>;
  room: ReturnType<typeof useRoomState>;
  newerCursorRef: RefObject<string | null>;
  lastSpaceIdRef: RefObject<string>;
  modelPref: ThreadModelPref;
  liveRef: RefObject<LiveHandle | null>;
  scrollToBottom: (force?: boolean) => void;
  refreshTasks: (sid: string) => void;
  refreshSpaceData: (sid: string) => Promise<void>;
  scheduleSendFallbackRefresh: (sid: string, taskId: string) => void;
  jumpToLatest: () => Promise<void>;
  pinnedByMessageId: Map<string, RoomMemory>;
  activeTaskId: string | null;
};

export function useRoomMessaging({
  spaceId,
  pendingPrompt,
  me,
  onRefreshSpaces,
  onSelectSpace,
  canModelPicker,
  canSandboxPython,
  canVerification,
  callbacksRef,
  room,
  newerCursorRef,
  lastSpaceIdRef,
  modelPref,
  liveRef,
  scrollToBottom,
  refreshTasks,
  refreshSpaceData,
  scheduleSendFallbackRefresh,
  jumpToLatest,
  pinnedByMessageId,
  activeTaskId,
}: UseRoomMessagingOptions) {
  const optimisticSends = useRoomPendingSends(me, spaceId);
  useEffect(() => mountRoomOwner(me, spaceId), [me, spaceId]);
  const { dispatchSteerRef, runOptimisticSend } = useOptimisticSend({
    onRefreshSpaces,
    canModelPicker,
    canSandboxPython,
    canVerification,
    room,
    newerCursorRef,
    modelPref,
    liveRef,
    scrollToBottom,
    lastSpaceIdRef,
    refreshSpaceData,
    scheduleSendFallbackRefresh,
    jumpToLatest,
  });
  const handleSend = useSendMessage({
    spaceId,
    pendingPrompt,
    me,
    callbacksRef,
    room,
    newerCursorRef,
    scrollToBottom,
    jumpToLatest,
    runOptimisticSend,
  });
  const [sending, setSending] = useState(false);
  const handleRunSkill = useSkillRun({
    spaceId,
    onRefreshSpaces,
    newerCursorRef,
    modelPref,
    scrollToBottom,
    lastSpaceIdRef,
    refreshSpaceData,
    jumpToLatest,
    setSending,
  });
  const handleSteer = useSteering({
    spaceId,
    me,
    room,
    newerCursorRef,
    scrollToBottom,
    lastSpaceIdRef,
    refreshTasks,
    jumpToLatest,
    activeTaskId,
    dispatchSteerRef,
    runOptimisticSend,
  });
  const { handleRerun, handleCancelTask, handlePinMessage, handleUnpinMemory } = useMessageActions({
    spaceId,
    onRefreshSpaces,
    onSelectSpace,
    room,
    modelPref,
    scrollToBottom,
    lastSpaceIdRef,
    refreshSpaceData,
    pinnedByMessageId,
    setSending,
  });
  return {
    optimisticSends,
    runOptimisticSend,
    handleSend,
    sending,
    handleRunSkill,
    handleSteer,
    handleRerun,
    handleCancelTask,
    handlePinMessage,
    handleUnpinMemory,
  };
}
