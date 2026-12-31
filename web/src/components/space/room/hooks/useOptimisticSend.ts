import {
  enqueueRoomOp,
  failRoomPendingSend,
  recordRecentRoomTask,
  removeRoomPendingSend,
  updateRoomPendingSend,
} from "@/lib/rooms/pending-sends/room-sends";
import { sentFilesCache } from "@/lib/rooms/pending-sends/pending-store";
import { type PendingRoomSend } from "@/lib/rooms/pending-sends/pending-types";
import { useCallback, useRef, type RefObject } from "react";
import type { SteerFallbackPayload } from "../../composer/composer-types";
import { type ThreadModelPref, type LiveHandle, api } from "@/lib/api";
import { reviewApi } from "@/lib/review/review-api";
import { useRoomState } from "./useRoomState";
import { deliverQueuedSend } from "../logic/deliver-queued-send";
import { mergeIncrementalMessages } from "../room-helpers";

export async function resendQueuedSteer(
  dispatchSteerRef: RefObject<
    (
      targetSpaceId: string,
      targetTaskId: string | undefined,
      text: string,
      mode: "steer" | "follow_up",
      fallback: SteerFallbackPayload,
      retryEntry?: PendingRoomSend,
    ) => Promise<void>
  >,
  entry: PendingRoomSend,
  targetSpaceId: string,
) {
  await dispatchSteerRef.current(
    targetSpaceId,
    entry.steerTaskId,
    entry.text,
    entry.steerMode ?? "steer",
    {
      to: entry.to,
      asAgent: true,
      role: entry.role,
      stagedArtifacts: entry.stagedArtifacts,
      checkAnswer: entry.checkAnswer,
      skillMatch: entry.skillMatch,
    },
    entry,
  );
  return;
}
type UseOptimisticSendOptions = {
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
export function useOptimisticSend({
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
}: UseOptimisticSendOptions) {
  const { setMessages, setStreams, tasksRef } = room;

  const dispatchSteerRef = useRef<
    (
      targetSpaceId: string,
      targetTaskId: string | undefined,
      text: string,
      mode: "steer" | "follow_up",
      fallback: SteerFallbackPayload,
      retryEntry?: PendingRoomSend,
    ) => Promise<void>
  >(async () => {});
  const runOptimisticSend = useCallback(
    (entry: PendingRoomSend): Promise<void> => {
      const targetSpaceId = entry.spaceId;
      updateRoomPendingSend(entry.me, targetSpaceId, entry.clientId, {
        status: entry.files.length > 0 ? "uploading" : "sending",
        error: undefined,
      });

      return enqueueRoomOp(entry.me, targetSpaceId, async () => {
        if (entry.kind === "steer") {
          await resendQueuedSteer(dispatchSteerRef, entry, targetSpaceId);
          return;
        }

        try {
          if (entry.skillMatch) {
            await api.runSkill(entry.skillMatch.skill.skill_id, {
              space_id: targetSpaceId,
              values: {},
              extra_note: entry.skillMatch.extraNote || undefined,
              artifact_ids: entry.existingArtifactIds.length ? entry.existingArtifactIds : undefined,
              model_id: canModelPicker ? modelPref.modelId : undefined,
              thinking_level: canModelPicker ? modelPref.thinkingLevel : undefined,
            });
            removeRoomPendingSend(entry.me, targetSpaceId, entry.clientId);
            if (lastSpaceIdRef.current === targetSpaceId) {
              if (newerCursorRef.current !== null) {
                await jumpToLatest();
              } else {
                void refreshSpaceData(targetSpaceId);
                scrollToBottom(true);
              }
            }
            onRefreshSpaces();
            return;
          }

          const deliverQueuedSendResult = await deliverQueuedSend({
            setStreams,
            tasksRef,
            scrollToBottom,
            lastSpaceIdRef,
            entry,
            targetSpaceId,
          });
          if (!deliverQueuedSendResult) return;
          const { allArtifactIds } = deliverQueuedSendResult;

          const wsLive = Boolean(liveRef.current?.isConnected?.());
          if (entry.text) {
            const res = await reviewApi.sendMessage(targetSpaceId, {
              text: entry.text,
              to: entry.to,
              role: entry.role === "analyst" && !canSandboxPython ? "lead" : entry.role,
              artifact_ids: allArtifactIds.length ? allArtifactIds : undefined,
              model_id: canModelPicker ? modelPref.modelId : undefined,
              thinking_level: canModelPicker ? modelPref.thinkingLevel : undefined,
              check_answer: canVerification ? entry.checkAnswer : undefined,
            });
            if (res.to === "people" && res.message) {
              const created = res.message;
              updateRoomPendingSend(entry.me, targetSpaceId, entry.clientId, {
                status: "sent",
                resolvedMessageId: created.message_id,
                files: [],
                stagedArtifacts: [],
              });
              if (lastSpaceIdRef.current === targetSpaceId && newerCursorRef.current === null) {
                setMessages((prev) => mergeIncrementalMessages(prev, [created]));
                scrollToBottom(true);
              }
              removeRoomPendingSend(entry.me, targetSpaceId, entry.clientId);
              if (!wsLive) onRefreshSpaces();
            } else if (res.to === "agent" && res.run?.task_id) {
              const taskId = res.run.task_id;
              recordRecentRoomTask(entry.me, targetSpaceId, taskId);
              if (lastSpaceIdRef.current === targetSpaceId) {
                updateRoomPendingSend(entry.me, targetSpaceId, entry.clientId, {
                  status: "sent",
                  resolvedTaskId: taskId,
                  files: [],
                  stagedArtifacts: [],
                });
                if (newerCursorRef.current !== null) {
                  await jumpToLatest();
                } else if (wsLive) {
                  scheduleSendFallbackRefresh(targetSpaceId, taskId);
                  scrollToBottom(true);
                } else {
                  void refreshSpaceData(targetSpaceId);
                  scrollToBottom(true);
                }
              } else {
                removeRoomPendingSend(entry.me, targetSpaceId, entry.clientId);
              }
              if (!wsLive) onRefreshSpaces();
            } else {
              removeRoomPendingSend(entry.me, targetSpaceId, entry.clientId);
              if (lastSpaceIdRef.current === targetSpaceId) {
                void refreshSpaceData(targetSpaceId);
              }
              onRefreshSpaces();
            }
          } else {
            if (lastSpaceIdRef.current === targetSpaceId) {
              if (newerCursorRef.current !== null) {
                await jumpToLatest();
              } else {
                await refreshSpaceData(targetSpaceId);
                scrollToBottom(true);
              }
            }
            removeRoomPendingSend(entry.me, targetSpaceId, entry.clientId);
            onRefreshSpaces();
          }

          for (const f of entry.files) sentFilesCache.delete(f);
        } catch (err) {
          const msg = (err as Error).message || "Could not send message";
          failRoomPendingSend(entry, msg);
        }
      });
    },
    [
      canSandboxPython,
      canModelPicker,
      canVerification,
      jumpToLatest,
      modelPref.modelId,
      modelPref.thinkingLevel,
      onRefreshSpaces,
      refreshSpaceData,
      scheduleSendFallbackRefresh,
      scrollToBottom,
    ],
  );
  return { dispatchSteerRef, runOptimisticSend };
}
