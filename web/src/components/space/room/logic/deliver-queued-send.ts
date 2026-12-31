import { type StreamDraft, type SpaceTaskSummary, api } from "@/lib/api";
import { ApiError } from "@/lib/http/request";
import {
  getRecentRoomTask,
  removeRoomPendingSend,
  clearRecentRoomTask,
  updateRoomPendingSend,
} from "@/lib/rooms/pending-sends/room-sends";
import { sentFilesCache } from "@/lib/rooms/pending-sends/pending-store";
import { type PendingRoomSend } from "@/lib/rooms/pending-sends/pending-types";
import type { Dispatch, SetStateAction, RefObject } from "react";
import { reduceStreamEvent } from "./reduce-stream-event";

type DeliverQueuedSendOptions = {
  setStreams: Dispatch<SetStateAction<Record<string, StreamDraft>>>;
  tasksRef: RefObject<SpaceTaskSummary[]>;
  scrollToBottom: (force?: boolean) => void;
  lastSpaceIdRef: RefObject<string>;
  entry: PendingRoomSend;
  targetSpaceId: string;
};

export async function deliverQueuedSend({
  setStreams,
  tasksRef,
  scrollToBottom,
  lastSpaceIdRef,
  entry,
  targetSpaceId,
}: DeliverQueuedSendOptions) {
  if (entry.asAgent && entry.text && entry.files.length === 0 && entry.existingArtifactIds.length === 0) {
    const recentTid = getRecentRoomTask(entry.me, targetSpaceId);
    const taskKnownDone =
      recentTid &&
      tasksRef.current.some(
        (t) =>
          t.task_id === recentTid &&
          t.status !== "running" &&
          t.status !== "queued" &&
          t.status !== "pending",
      );
    if (recentTid && !taskKnownDone) {
      try {
        const res = await api.steerRun(recentTid, entry.text, "follow_up");
        const steerObj = res.steer;
        removeRoomPendingSend(entry.me, targetSpaceId, entry.clientId);
        if (lastSpaceIdRef.current === targetSpaceId && steerObj) {
          setStreams((prev) =>
            reduceStreamEvent(prev, {
              type: "stream",
              kind: "steer",
              task_id: recentTid,
              space_id: targetSpaceId,
              steer_id: steerObj.steerId,
              author: steerObj.author || entry.me,
              text: steerObj.text || entry.text,
              mode: steerObj.mode || "follow_up",
              applied: Boolean(steerObj.applied),
            }),
          );
          scrollToBottom(true);
        }
        return undefined;
      } catch (steerErr) {
        if (steerErr instanceof ApiError && (steerErr.status === 404 || steerErr.status === 409)) {
          clearRecentRoomTask(entry.me, targetSpaceId, recentTid);
        } else {
          throw steerErr;
        }
      }
    }
  }

  const uploadedIds: string[] = [];
  if (entry.files.length > 0) {
    const post = !entry.asAgent && !entry.text;
    for (const f of entry.files) {
      const before = sentFilesCache.get(f);
      if (before && before.spaceId === targetSpaceId && before.post === post) {
        uploadedIds.push(before.artifactId);
        continue;
      }
      const up = await api.uploadFile(targetSpaceId, f, { postMessage: post });
      sentFilesCache.set(f, { spaceId: targetSpaceId, post, artifactId: up.artifact_id });
      uploadedIds.push(up.artifact_id);
    }
    updateRoomPendingSend(entry.me, targetSpaceId, entry.clientId, { status: "sending" });
  }

  const allArtifactIds = [...entry.existingArtifactIds, ...uploadedIds];
  return { allArtifactIds };
}
