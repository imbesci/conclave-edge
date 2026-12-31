import { restoreToDraft, roomDraftKey } from "@/lib/rooms/drafts";
import {
  pendingRoomKey,
  roomOwners,
  roomEntries,
  emitRoom,
  EMPTY_ROOM,
  recentRoomTasks,
  roomListeners,
  roomQueues,
} from "@/lib/rooms/pending-sends/pending-store";
import type { PendingRoomSend } from "@/lib/rooms/pending-sends/pending-types";
import { useSyncExternalStore } from "react";
import { toast } from "sonner";

export function mountRoomOwner(me: string, spaceId: string): () => void {
  const key = pendingRoomKey(me, spaceId);
  roomOwners.set(key, (roomOwners.get(key) ?? 0) + 1);
  return () => {
    const next = (roomOwners.get(key) ?? 1) - 1;
    if (next <= 0) {
      roomOwners.delete(key);
      const list = roomEntries.get(key);
      if (list) {
        const kept = list.filter((e) => e.status !== "sent");
        if (kept.length !== list.length) {
          if (kept.length) roomEntries.set(key, kept);
          else roomEntries.delete(key);
          emitRoom();
        }
      }
    } else {
      roomOwners.set(key, next);
    }
  };
}

export function hasRoomOwner(me: string, spaceId: string): boolean {
  return (roomOwners.get(pendingRoomKey(me, spaceId)) ?? 0) > 0;
}
export function getRoomPendingSends(me: string, spaceId: string): readonly PendingRoomSend[] {
  return roomEntries.get(pendingRoomKey(me, spaceId)) ?? EMPTY_ROOM;
}

export function addRoomPendingSend(entry: PendingRoomSend): void {
  const key = pendingRoomKey(entry.me, entry.spaceId);
  const prev = roomEntries.get(key) ?? [];
  roomEntries.set(key, [...prev, entry]);
  emitRoom();
}

export function updateRoomPendingSend(
  me: string,
  spaceId: string,
  clientId: string,
  patch: Partial<PendingRoomSend>,
): void {
  const key = pendingRoomKey(me, spaceId);
  const prev = roomEntries.get(key);
  if (!prev) return;
  let changed = false;
  const next = prev.map((e) => {
    if (e.clientId !== clientId) return e;
    changed = true;
    return { ...e, ...patch };
  });
  if (changed) {
    roomEntries.set(key, next);
    emitRoom();
  }
}

export function removeRoomPendingSend(me: string, spaceId: string, clientId: string): void {
  const key = pendingRoomKey(me, spaceId);
  const prev = roomEntries.get(key);
  if (!prev) return;
  const next = prev.filter((e) => e.clientId !== clientId);
  if (next.length !== prev.length) {
    if (next.length) roomEntries.set(key, next);
    else roomEntries.delete(key);
    emitRoom();
  }
}

export function failRoomPendingSend(entry: PendingRoomSend, errorMsg: string): void {
  if (hasRoomOwner(entry.me, entry.spaceId)) {
    const key = pendingRoomKey(entry.me, entry.spaceId);
    const prev = roomEntries.get(key) ?? [];
    const exists = prev.some((e) => e.clientId === entry.clientId);
    const failed: PendingRoomSend = { ...entry, status: "failed", error: errorMsg };
    roomEntries.set(
      key,
      exists ? prev.map((e) => (e.clientId === entry.clientId ? failed : e)) : [...prev, failed],
    );
    emitRoom();
    return;
  }
  restoreToDraft(roomDraftKey(entry.me, entry.spaceId), {
    text: entry.text,
    files: entry.files,
    artifacts: entry.stagedArtifacts,
  });
  removeRoomPendingSend(entry.me, entry.spaceId, entry.clientId);
  toast.error("Message could not be sent — draft restored", {
    description: errorMsg,
  });
}

export function pruneRoomPendingSends(
  me: string,
  spaceId: string,
  predicate: (entry: PendingRoomSend) => boolean,
): void {
  const key = pendingRoomKey(me, spaceId);
  const prev = roomEntries.get(key);
  if (!prev || prev.length === 0) return;
  const next = prev.filter((e) => !predicate(e));
  if (next.length !== prev.length) {
    if (next.length) roomEntries.set(key, next);
    else roomEntries.delete(key);
    emitRoom();
  }
}

export function recordRecentRoomTask(me: string, spaceId: string, taskId: string): void {
  recentRoomTasks.set(pendingRoomKey(me, spaceId), { taskId, at: Date.now() });
}

export function clearRecentRoomTask(me: string, spaceId: string, taskId?: string): void {
  const key = pendingRoomKey(me, spaceId);
  const cur = recentRoomTasks.get(key);
  if (!cur) return;
  if (!taskId || cur.taskId === taskId) recentRoomTasks.delete(key);
}

export function getRecentRoomTask(me: string, spaceId: string, maxAgeMs = 60000): string | null {
  const cur = recentRoomTasks.get(pendingRoomKey(me, spaceId));
  if (!cur) return null;
  if (Date.now() - cur.at > maxAgeMs) {
    recentRoomTasks.delete(pendingRoomKey(me, spaceId));
    return null;
  }
  return cur.taskId;
}

export function enqueueRoomOp(me: string, spaceId: string, op: () => Promise<void>): Promise<void> {
  const key = pendingRoomKey(me, spaceId);
  const prev = roomQueues.get(key) ?? Promise.resolve();
  const next = prev.catch(() => undefined).then(op);
  const settled = next.finally(() => {
    if (roomQueues.get(key) === settled) roomQueues.delete(key);
  });
  roomQueues.set(key, settled);
  return next;
}

export function useRoomPendingSends(me: string, spaceId: string): readonly PendingRoomSend[] {
  return useSyncExternalStore(
    (cb) => {
      roomListeners.add(cb);
      return () => roomListeners.delete(cb);
    },
    () => getRoomPendingSends(me, spaceId),
  );
}
