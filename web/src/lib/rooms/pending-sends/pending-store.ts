import type { PendingRoomSend, PendingThreadReply } from "@/lib/rooms/pending-sends/pending-types";

export const EMPTY_ROOM: readonly PendingRoomSend[] = [];
export const EMPTY_THREAD: readonly PendingThreadReply[] = [];
export const roomEntries = new Map<string, PendingRoomSend[]>();
export const threadEntries = new Map<string, PendingThreadReply[]>();
export const roomOwners = new Map<string, number>();
export const threadOwners = new Map<string, number>();
export const roomListeners = new Set<() => void>();
export const threadListeners = new Set<() => void>();
export const roomQueues = new Map<string, Promise<void>>();
export const recentRoomTasks = new Map<string, { taskId: string; at: number }>();

export const sentFilesCache = new WeakMap<File, { spaceId: string; post: boolean; artifactId: string }>();
let seq = 0;
export function nextClientId(prefix: string): string {
  return `${prefix}_${++seq}`;
}

export const pendingRoomKey = (me: string, spaceId: string) => `${me}\u0000${spaceId}`;
export const pendingThreadKey = (me: string, rootMessageId: string) => `${me}\u0000${rootMessageId}`;
export function emitRoom(): void {
  for (const l of roomListeners) l();
}
export function emitThread(): void {
  for (const l of threadListeners) l();
}
