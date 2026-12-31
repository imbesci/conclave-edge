import { ApiError, type SpaceTaskSummary, type Message, type StreamDraft } from "@/lib/api";
import { removeSent, roomDraftKey } from "@/lib/rooms/drafts";
import {
  removeRoomPendingSend,
  addRoomPendingSend,
  clearRecentRoomTask,
  failRoomPendingSend,
} from "@/lib/rooms/pending-sends/room-sends";
import { nextClientId } from "@/lib/rooms/pending-sends/pending-store";
import { type PendingRoomSend } from "@/lib/rooms/pending-sends/pending-types";
import { useCallback, type Dispatch, type RefObject, type SetStateAction } from "react";
import type { SteerFallbackPayload } from "../../composer/composer-types";
import { useRoomState } from "./useRoomState";
import { sendSteer } from "../logic/send-steer";
import { reduceStreamEvent } from "../logic/reduce-stream-event";

export type UseSteeringOptions = {
  spaceId: string;
  me: string;
  room: ReturnType<typeof useRoomState>;
  newerCursorRef: RefObject<string | null>;
  scrollToBottom: (force?: boolean) => void;
  lastSpaceIdRef: RefObject<string>;
  refreshTasks: (sid: string) => void;
  jumpToLatest: () => Promise<void>;
  activeTaskId: string | null;
  dispatchSteerRef: RefObject<
    (
      targetSpaceId: string,
      targetTaskId: string | undefined,
      text: string,
      mode: "steer" | "follow_up",
      fallback: SteerFallbackPayload,
      retryEntry?: PendingRoomSend,
    ) => Promise<void>
  >;
  runOptimisticSend: (entry: PendingRoomSend) => Promise<void>;
};
type CreateSteerEntryOptions = {
  me: string;
  messagesRef: RefObject<Message[]>;
  lastSpaceIdRef: RefObject<string>;
  targetSpaceId: string;
  text: string;
  fallback: SteerFallbackPayload;
  retryEntry: PendingRoomSend | undefined;
};
export function createSteerEntry({
  me,
  messagesRef,
  lastSpaceIdRef,
  targetSpaceId,
  text,
  fallback,
  retryEntry,
}: CreateSteerEntryOptions) {
  if (retryEntry) {
    removeRoomPendingSend(retryEntry.me, targetSpaceId, retryEntry.clientId);
  }
  if (fallback.stagedArtifacts.length > 0) {
    removeSent(roomDraftKey(me, targetSpaceId), {
      text: "",
      files: [],
      artifacts: fallback.stagedArtifacts,
    });
  }
  const entry: PendingRoomSend = {
    clientId: nextClientId("opt"),
    me,
    spaceId: targetSpaceId,
    kind: "send",
    text,
    to: fallback.to,
    asAgent: true,
    role: fallback.role,
    files: [],
    stagedArtifacts: fallback.stagedArtifacts,
    existingArtifactIds: fallback.stagedArtifacts.map((a) => a.artifact_id),
    attachmentLabels: fallback.stagedArtifacts.map((a) => a.title || a.name),
    checkAnswer: fallback.checkAnswer,
    skillMatch: fallback.skillMatch,
    createdAt: new Date().toISOString(),
    preExistingIds: new Set(
      lastSpaceIdRef.current === targetSpaceId ? messagesRef.current.map((m) => m.message_id) : [],
    ),
    status: "sending",
  };
  addRoomPendingSend(entry);
  return entry;
}
function dropFailedSteer(
  setStreams: Dispatch<SetStateAction<Record<string, StreamDraft>>>,
  targetTaskId: string,
  tempSteerId: string,
  hadStreamBefore: boolean,
) {
  setStreams((prev) => {
    const cur = prev[targetTaskId];
    if (!cur) return prev;
    const remainingSteers = cur.steers.filter((s) => s.steer_id !== tempSteerId);
    const isEmptyDraft =
      !hadStreamBefore &&
      !cur.text &&
      !cur.thinking &&
      cur.activities.length === 0 &&
      remainingSteers.length === 0;
    if (isEmptyDraft) {
      const next = { ...prev };
      delete next[targetTaskId];
      return next;
    }
    return { ...prev, [targetTaskId]: { ...cur, steers: remainingSteers } };
  });
}
type KeepFailedSteerOptions = {
  me: string;
  targetSpaceId: string;
  targetTaskId: string;
  text: string;
  mode: "steer" | "follow_up";
  fallback: SteerFallbackPayload;
  retryEntry: PendingRoomSend | undefined;
  err: unknown;
};

function keepFailedSteer({
  me,
  targetSpaceId,
  targetTaskId,
  text,
  mode,
  fallback,
  retryEntry,
  err,
}: KeepFailedSteerOptions) {
  const msg = (err as Error).message || "Could not steer run";
  const failedEntry: PendingRoomSend = retryEntry ?? {
    clientId: nextClientId("opt"),
    me,
    spaceId: targetSpaceId,
    kind: "steer",
    steerMode: mode,
    steerTaskId: targetTaskId,
    text,
    to: fallback.to,
    asAgent: true,
    role: fallback.role,
    files: [],
    stagedArtifacts: fallback.stagedArtifacts,
    existingArtifactIds: fallback.stagedArtifacts.map((a) => a.artifact_id),
    attachmentLabels: [],
    checkAnswer: fallback.checkAnswer,
    skillMatch: fallback.skillMatch,
    createdAt: new Date().toISOString(),
    preExistingIds: new Set(),
    status: "failed",
    error: msg,
  };
  failRoomPendingSend(failedEntry, msg);
}

type FallBackToSendOptions = {
  options: UseSteeringOptions;
  messagesRef: RefObject<Message[]>;
  targetSpaceId: string;
  text: string;
  fallback: SteerFallbackPayload;
  retryEntry: PendingRoomSend | undefined;
};

function fallBackToSend({
  options,
  messagesRef,
  targetSpaceId,
  text,
  fallback,
  retryEntry,
}: FallBackToSendOptions) {
  const { me, newerCursorRef, scrollToBottom, lastSpaceIdRef, jumpToLatest, runOptimisticSend } = options;
  const entry = createSteerEntry({
    me,
    messagesRef,
    lastSpaceIdRef,
    targetSpaceId,
    text,
    fallback,
    retryEntry,
  });
  if (lastSpaceIdRef.current === targetSpaceId) {
    if (newerCursorRef.current !== null) void jumpToLatest();
    else scrollToBottom(true);
  }
  void runOptimisticSend(entry);
}

type ShowPendingSteerOptions = {
  options: UseSteeringOptions;
  setStreams: Dispatch<SetStateAction<Record<string, StreamDraft>>>;
  targetSpaceId: string;
  targetTaskId: string;
  text: string;
  mode: "steer" | "follow_up";
  tempSteerId: string;
};

function showPendingSteer({
  options,
  setStreams,
  targetSpaceId,
  targetTaskId,
  text,
  mode,
  tempSteerId,
}: ShowPendingSteerOptions) {
  const { me, scrollToBottom, lastSpaceIdRef } = options;
  if (lastSpaceIdRef.current === targetSpaceId) {
    setStreams((prev) =>
      reduceStreamEvent(prev, {
        type: "stream",
        kind: "steer",
        task_id: targetTaskId,
        space_id: targetSpaceId,
        steer_id: tempSteerId,
        author: me,
        text,
        mode,
        applied: false,
      }),
    );
    scrollToBottom(true);
  }
}

type ClearEndedRunOptions = {
  me: string;
  lastSpaceIdRef: RefObject<string>;
  refreshTasks: (sid: string) => void;
  setStreams: Dispatch<SetStateAction<Record<string, StreamDraft>>>;
  setTasks: Dispatch<SetStateAction<SpaceTaskSummary[]>>;
  targetSpaceId: string;
  targetTaskId: string;
  sendFallbackToTargetSpace: () => void;
};

function clearEndedRun({
  me,
  lastSpaceIdRef,
  refreshTasks,
  setStreams,
  setTasks,
  targetSpaceId,
  targetTaskId,
  sendFallbackToTargetSpace,
}: ClearEndedRunOptions) {
  clearRecentRoomTask(me, targetSpaceId, targetTaskId);
  if (lastSpaceIdRef.current === targetSpaceId) {
    setStreams((prev) =>
      reduceStreamEvent(prev, {
        type: "stream",
        kind: "clear",
        task_id: targetTaskId,
        space_id: targetSpaceId,
      }),
    );
    setTasks((prev) => prev.filter((t) => t.task_id !== targetTaskId));
    refreshTasks(targetSpaceId);
  }
  sendFallbackToTargetSpace();
}

export function useSteering(options: UseSteeringOptions) {
  const {
    spaceId,
    me,
    room,
    scrollToBottom,
    lastSpaceIdRef,
    refreshTasks,
    jumpToLatest,
    activeTaskId,
    dispatchSteerRef,
    runOptimisticSend,
  } = options;
  const { messagesRef, setStreams, streamsRef, setTasks } = room;

  const dispatchSteer = useCallback(
    async (
      targetSpaceId: string,
      targetTaskId: string | undefined,
      text: string,
      mode: "steer" | "follow_up",
      fallback: SteerFallbackPayload,
      retryEntry?: PendingRoomSend,
    ) => {
      const sendFallbackToTargetSpace = () => {
        fallBackToSend({ options, messagesRef, targetSpaceId, text, fallback, retryEntry });
      };

      if (!targetTaskId) {
        sendFallbackToTargetSpace();
        return;
      }

      const tempSteerId = nextClientId("opt_steer");
      const hadStreamBefore = Boolean(streamsRef.current[targetTaskId]);
      showPendingSteer({ options, setStreams, targetSpaceId, targetTaskId, text, mode, tempSteerId });

      try {
        await sendSteer({
          me,
          setStreams,
          lastSpaceIdRef,
          targetSpaceId,
          targetTaskId,
          text,
          mode,
          retryEntry,
          tempSteerId,
        });
      } catch (err) {
        if (lastSpaceIdRef.current === targetSpaceId) {
          dropFailedSteer(setStreams, targetTaskId, tempSteerId, hadStreamBefore);
        }
        if (err instanceof ApiError && (err.status === 404 || err.status === 409)) {
          clearEndedRun({
            me,
            lastSpaceIdRef,
            refreshTasks,
            setStreams,
            setTasks,
            targetSpaceId,
            targetTaskId,
            sendFallbackToTargetSpace,
          });
          return;
        }
        keepFailedSteer({ me, targetSpaceId, targetTaskId, text, mode, fallback, retryEntry, err });
      }
    },
    [jumpToLatest, me, refreshTasks, runOptimisticSend, scrollToBottom],
  );
  dispatchSteerRef.current = dispatchSteer;
  const handleSteer = async (
    text: string,
    mode: "steer" | "follow_up" = "steer",
    fallback: SteerFallbackPayload,
  ): Promise<boolean | "ended"> => {
    const targetTaskId = activeTaskId;
    const targetSpaceId = spaceId;
    if (!targetTaskId) return "ended";
    void dispatchSteer(targetSpaceId, targetTaskId, text, mode, fallback);
    return true;
  };
  return handleSteer;
}
