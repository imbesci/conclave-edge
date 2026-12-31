import { api, type LiveHandle, type Message, type ThreadModelPref } from "@/lib/api";
import { reviewApi } from "@/lib/review/review-api";
import { sentFilesCache } from "@/lib/rooms/pending-sends/pending-store";
import type { PendingRoomSend } from "@/lib/rooms/pending-sends/pending-types";
import {
  recordRecentRoomTask,
  removeRoomPendingSend,
  updateRoomPendingSend,
} from "@/lib/rooms/pending-sends/room-sends";
import type { RefObject } from "react";
import type { useRoomState } from "../hooks/useRoomState";
import { mergeIncrementalMessages } from "../room-helpers";
import { deliverQueuedSend } from "./deliver-queued-send";

export type RoomSending = {
  onRefreshSpaces: () => void;
  canModelPicker: boolean;
  canSandboxPython: boolean;
  canVerification: boolean;
  room: ReturnType<typeof useRoomState>;
  newerCursorRef: RefObject<string | null>;
  modelPref: ThreadModelPref;
  liveRef: RefObject<LiveHandle | null>;
  scrollToBottom: (force?: boolean) => void;
  lastSpaceIdRef: RefObject<string>;
  refreshSpaceData: (sid: string) => Promise<void>;
  scheduleSendFallbackRefresh: (sid: string, taskId: string) => void;
  jumpToLatest: () => Promise<void>;
};

export async function sendQueuedMessage(sending: RoomSending, entry: PendingRoomSend) {
  if (entry.skillMatch) return runQueuedSkill(sending, entry, entry.skillMatch);
  const delivered = await deliverQueuedSend({
    setStreams: sending.room.setStreams,
    tasksRef: sending.room.tasksRef,
    scrollToBottom: sending.scrollToBottom,
    lastSpaceIdRef: sending.lastSpaceIdRef,
    entry,
    targetSpaceId: entry.spaceId,
  });
  if (!delivered) return;
  if (entry.text) await sendText(sending, entry, delivered.allArtifactIds);
  else await showSharedFiles(sending, entry);
  for (const file of entry.files) sentFilesCache.delete(file);
}

async function runQueuedSkill(
  sending: RoomSending,
  entry: PendingRoomSend,
  { skill, extraNote }: NonNullable<PendingRoomSend["skillMatch"]>,
) {
  await api.runSkill(skill.skill_id, {
    space_id: entry.spaceId,
    values: {},
    extra_note: extraNote || undefined,
    artifact_ids: entry.existingArtifactIds.length ? entry.existingArtifactIds : undefined,
    ...chosenModel(sending),
  });
  forgetPending(entry);
  if (isShowing(sending, entry)) await showLatest(sending, entry);
  sending.onRefreshSpaces();
}

async function sendText(sending: RoomSending, entry: PendingRoomSend, artifactIds: string[]) {
  const wsLive = Boolean(sending.liveRef.current?.isConnected?.());
  const res = await reviewApi.sendMessage(entry.spaceId, {
    text: entry.text,
    to: entry.to,
    role: entry.role === "analyst" && !sending.canSandboxPython ? "lead" : entry.role,
    artifact_ids: artifactIds.length ? artifactIds : undefined,
    ...chosenModel(sending),
    check_answer: sending.canVerification ? entry.checkAnswer : undefined,
  });
  if (res.to === "people" && res.message) {
    showSentMessage(sending, entry, res.message);
    if (!wsLive) sending.onRefreshSpaces();
  } else if (res.to === "agent" && res.run?.task_id) {
    await showStartedRun(sending, entry, res.run.task_id, wsLive);
    if (!wsLive) sending.onRefreshSpaces();
  } else {
    forgetPending(entry);
    if (isShowing(sending, entry)) void sending.refreshSpaceData(entry.spaceId);
    sending.onRefreshSpaces();
  }
}

async function showSharedFiles(sending: RoomSending, entry: PendingRoomSend) {
  if (isShowing(sending, entry)) {
    if (sending.newerCursorRef.current !== null) {
      await sending.jumpToLatest();
    } else {
      await sending.refreshSpaceData(entry.spaceId);
      sending.scrollToBottom(true);
    }
  }
  forgetPending(entry);
  sending.onRefreshSpaces();
}

function showSentMessage(sending: RoomSending, entry: PendingRoomSend, message: Message) {
  updateRoomPendingSend(entry.me, entry.spaceId, entry.clientId, {
    status: "sent",
    resolvedMessageId: message.message_id,
    files: [],
    stagedArtifacts: [],
  });
  if (isShowing(sending, entry) && sending.newerCursorRef.current === null) {
    sending.room.setMessages((prev) => mergeIncrementalMessages(prev, [message]));
    sending.scrollToBottom(true);
  }
  forgetPending(entry);
}

async function showStartedRun(sending: RoomSending, entry: PendingRoomSend, taskId: string, wsLive: boolean) {
  recordRecentRoomTask(entry.me, entry.spaceId, taskId);
  if (!isShowing(sending, entry)) {
    forgetPending(entry);
    return;
  }
  updateRoomPendingSend(entry.me, entry.spaceId, entry.clientId, {
    status: "sent",
    resolvedTaskId: taskId,
    files: [],
    stagedArtifacts: [],
  });
  if (wsLive && sending.newerCursorRef.current === null) {
    sending.scheduleSendFallbackRefresh(entry.spaceId, taskId);
    sending.scrollToBottom(true);
  } else {
    await showLatest(sending, entry);
  }
}

async function showLatest(sending: RoomSending, entry: PendingRoomSend) {
  if (sending.newerCursorRef.current !== null) {
    await sending.jumpToLatest();
    return;
  }
  void sending.refreshSpaceData(entry.spaceId);
  sending.scrollToBottom(true);
}

function chosenModel({ canModelPicker, modelPref }: RoomSending) {
  return {
    model_id: canModelPicker ? modelPref.modelId : undefined,
    thinking_level: canModelPicker ? modelPref.thinkingLevel : undefined,
  };
}

function isShowing({ lastSpaceIdRef }: RoomSending, entry: PendingRoomSend): boolean {
  return lastSpaceIdRef.current === entry.spaceId;
}

function forgetPending({ me, spaceId, clientId }: PendingRoomSend) {
  removeRoomPendingSend(me, spaceId, clientId);
}
