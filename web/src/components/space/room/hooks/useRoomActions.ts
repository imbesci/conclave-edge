import type {
  StreamDraft,
  SpaceTaskSummary,
  Artifact,
  LiveHandle,
  RoomMemory,
  Skill,
  ThreadModelPref,
} from "@/lib/api";
import type { ReviewAnchor } from "@/lib/review/review-types";
import { type RefObject, useMemo, useEffect } from "react";
import { removeScenarioFromRoom } from "../logic/remove-scenario-from-room";
import { useRoomMessaging } from "./useRoomMessaging";
import { usePanelState } from "./usePanelState";
import { useRoomState } from "./useRoomState";
import { useRoomLifecycle } from "./useRoomLifecycle";
import { useDiverge } from "./useDiverge";
import { useRoomLoading } from "./useRoomLoading";

export function activeRoomRun(
  streams: Pick<StreamDraft, "task_id" | "thread_root_id">[],
  tasks: SpaceTaskSummary[],
  me: string,
): string | null {
  const byId = new Map(tasks.map((t) => [t.task_id, t]));
  const shown = streams.filter((d) => !d.thread_root_id && !byId.get(d.task_id)?.thread_root_id);
  const mine = shown.find((d) => byId.get(d.task_id)?.requested_by === me);
  if (mine ?? shown[0]) return (mine ?? shown[0])!.task_id;
  const running = tasks.find(
    (t) =>
      !t.thread_root_id &&
      t.requested_by === me &&
      !["done", "completed", "failed", "cancelled", "canceled"].includes(t.status),
  );
  return running?.task_id ?? null;
}
type UseRoomActionsOptions = {
  spaceId: string;
  pendingPrompt: { id: number; text: string; skill?: Skill; send?: boolean } | null | undefined;
  me: string;
  onRefreshSpaces: () => void;
  onSelectSpace: (spaceId: string) => void;
  onLeftSpace: () => void;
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
  spaceFetchSeqRef: RefObject<number>;
  panels: ReturnType<typeof usePanelState>;
  modelPref: ThreadModelPref;
  liveRef: RefObject<LiveHandle | null>;
  scrollToBottom: (force?: boolean) => void;
  roomLoading: ReturnType<typeof useRoomLoading>;
  activeArtifactRef: RefObject<{
    id: string;
    page?: number | null;
    ord?: number | null;
    highlight?: string | null;
    anchor?: ReviewAnchor | null;
    jump?: number;
    commentId?: string | null;
    reviewId?: string | null;
  } | null>;
  closeArtifactRef: RefObject<() => void>;
  mainStreams: StreamDraft[];
  pinnedByMessageId: Map<string, RoomMemory>;
};
export function useRoomActions({
  spaceId,
  pendingPrompt,
  me,
  onRefreshSpaces,
  onSelectSpace,
  onLeftSpace,
  canModelPicker,
  canSandboxPython,
  canVerification,
  callbacksRef,
  room,
  newerCursorRef,
  lastSpaceIdRef,
  spaceFetchSeqRef,
  panels,
  modelPref,
  liveRef,
  scrollToBottom,
  roomLoading,
  activeArtifactRef,
  closeArtifactRef,
  mainStreams,
  pinnedByMessageId,
}: UseRoomActionsOptions) {
  const { tasks, space, setSpace } = room;
  const { setRenaming, setArtifactFull } = panels;
  const { refreshTasks, activeArtifact, refreshSpaceData, scheduleSendFallbackRefresh, jumpToLatest } =
    roomLoading;

  const activeTaskId = useMemo(() => activeRoomRun(mainStreams, tasks, me), [mainStreams, tasks, me]);

  useEffect(() => {
    if (!activeArtifact) setArtifactFull(false);
  }, [activeArtifact]);
  const roomMessaging = useRoomMessaging({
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
  });
  const { handleCancelTask, handleUnpinMemory } = roomMessaging;
  const handleRemoveScenario = async (artifact: Artifact) => {
    if (
      await removeScenarioFromRoom({
        spaceId,
        room,
        lastSpaceIdRef,
        activeArtifactRef,
        closeArtifactRef,
        artifact,
      })
    )
      return;
  };
  const { openDiverge, submitDiverge, uploading, handleUploadFromAside } = useDiverge({
    spaceId,
    onRefreshSpaces,
    onSelectSpace,
    modelPref,
    refreshSpaceData,
    panels,
  });
  const closed = Boolean(space?.closed_at);
  const roomContext = useMemo(() => ({ spaceId, me, closed }), [spaceId, me, closed]);
  const roomLifecycle = useRoomLifecycle({
    spaceId,
    onRefreshSpaces,
    onLeftSpace,
    space,
    setSpace,
    spaceFetchSeqRef,
    refreshSpaceData,
    setRenaming,
  });
  return {
    activeTaskId,
    roomMessaging,
    handleCancelTask,
    handleUnpinMemory,
    handleRemoveScenario,
    openDiverge,
    submitDiverge,
    uploading,
    handleUploadFromAside,
    closed,
    roomContext,
    roomLifecycle,
  };
}
