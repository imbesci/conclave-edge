import {
  roomEntries,
  threadEntries,
  roomQueues,
  recentRoomTasks,
  emitRoom,
  emitThread,
} from "@/lib/rooms/pending-sends/pending-store";

export function clearPendingSends(): void {
  roomEntries.clear();
  threadEntries.clear();
  roomQueues.clear();
  recentRoomTasks.clear();
  emitRoom();
  emitThread();
}
