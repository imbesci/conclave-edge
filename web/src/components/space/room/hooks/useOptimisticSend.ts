import type { PendingRoomSend } from "@/lib/rooms/pending-sends/pending-types";
import {
  enqueueRoomOp,
  failRoomPendingSend,
  updateRoomPendingSend,
} from "@/lib/rooms/pending-sends/room-sends";
import { useCallback, useRef } from "react";
import type { SteerFallbackPayload } from "../../composer/composer-types";
import { sendQueuedMessage, type RoomSending } from "../logic/send-queued-message";

type DispatchSteer = (
  targetSpaceId: string,
  targetTaskId: string | undefined,
  text: string,
  mode: "steer" | "follow_up",
  fallback: SteerFallbackPayload,
  retryEntry?: PendingRoomSend,
) => Promise<void>;

function resendSteer(dispatchSteer: DispatchSteer, entry: PendingRoomSend) {
  const fallback: SteerFallbackPayload = {
    to: entry.to,
    asAgent: true,
    role: entry.role,
    stagedArtifacts: entry.stagedArtifacts,
    checkAnswer: entry.checkAnswer,
    skillMatch: entry.skillMatch,
  };
  const mode = entry.steerMode ?? "steer";
  return dispatchSteer(entry.spaceId, entry.steerTaskId, entry.text, mode, fallback, entry);
}

export function useOptimisticSend(sending: RoomSending) {
  const { canSandboxPython, canModelPicker, canVerification, modelPref } = sending;
  const { jumpToLatest, onRefreshSpaces, refreshSpaceData, scheduleSendFallbackRefresh, scrollToBottom } =
    sending;
  const dispatchSteerRef = useRef<DispatchSteer>(async () => {});
  const runOptimisticSend = useCallback(
    (entry: PendingRoomSend): Promise<void> => {
      updateRoomPendingSend(entry.me, entry.spaceId, entry.clientId, {
        status: entry.files.length > 0 ? "uploading" : "sending",
        error: undefined,
      });
      return enqueueRoomOp(entry.me, entry.spaceId, async () => {
        if (entry.kind === "steer") return resendSteer(dispatchSteerRef.current, entry);
        try {
          await sendQueuedMessage(sending, entry);
        } catch (err) {
          failRoomPendingSend(entry, (err as Error).message || "Could not send message");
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
