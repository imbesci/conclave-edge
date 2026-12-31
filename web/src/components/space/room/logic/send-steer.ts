import { type StreamDraft, api } from "@/lib/api";
import { removeRoomPendingSend } from "@/lib/rooms/pending-sends/room-sends";
import { type PendingRoomSend } from "@/lib/rooms/pending-sends/pending-types";
import type { Dispatch, SetStateAction, RefObject } from "react";
import { reduceStreamEvent } from "./reduce-stream-event";

type SendSteerOptions = {
  me: string;
  setStreams: Dispatch<SetStateAction<Record<string, StreamDraft>>>;
  lastSpaceIdRef: RefObject<string>;
  targetSpaceId: string;
  targetTaskId: string;
  text: string;
  mode: "steer" | "follow_up";
  retryEntry: PendingRoomSend | undefined;
  tempSteerId: string;
};

export async function sendSteer({
  me,
  setStreams,
  lastSpaceIdRef,
  targetSpaceId,
  targetTaskId,
  text,
  mode,
  retryEntry,
  tempSteerId,
}: SendSteerOptions) {
  const res = await api.steerRun(targetTaskId, text, mode === "follow_up" ? "follow_up" : undefined);
  if (retryEntry) {
    removeRoomPendingSend(retryEntry.me, targetSpaceId, retryEntry.clientId);
  }
  const steerObj = res.steer;
  if (lastSpaceIdRef.current === targetSpaceId) {
    setStreams((prev) => {
      const cur = prev[targetTaskId];
      const realId = steerObj?.steerId;
      const realItem = {
        steer_id: realId || tempSteerId,
        author: steerObj?.author || me,
        text: steerObj?.text || text,
        mode: steerObj?.mode || mode,
        applied: Boolean(steerObj?.applied),
      };
      if (!cur) {
        return reduceStreamEvent(prev, {
          type: "stream",
          kind: "steer",
          task_id: targetTaskId,
          space_id: targetSpaceId,
          steer_id: realItem.steer_id,
          author: realItem.author,
          text: realItem.text,
          mode: realItem.mode,
          applied: realItem.applied,
        });
      }
      const withoutTemp = cur.steers.filter((s) => s.steer_id !== tempSteerId);
      const existingIdx = realId ? withoutTemp.findIndex((s) => s.steer_id === realId) : -1;
      const nextSteers =
        existingIdx >= 0
          ? withoutTemp.map((s, i) => (i === existingIdx ? { ...s, ...realItem } : s))
          : [...withoutTemp, realItem];
      return { ...prev, [targetTaskId]: { ...cur, steers: nextSteers } };
    });
  }
}
