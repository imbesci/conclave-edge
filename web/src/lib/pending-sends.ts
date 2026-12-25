import { useSyncExternalStore } from "react";
import { toast } from "sonner";

import type { Artifact, Message, Skill } from "./api";
import { restoreToDraft, roomDraftKey, threadDraftKey } from "./drafts";
import type { AudienceMode, ReviewRole } from "./review";

export type PendingRole = "lead" | "analyst" | "researcher" | "reviewer";

export type PendingRoomSend = {
  clientId: string;
  me: string;
  spaceId: string;
  kind: "send" | "steer";
  steerMode?: "steer" | "follow_up";
  steerTaskId?: string;
  text: string;
  to: AudienceMode;
  asAgent: boolean;
  role: PendingRole;
  files: File[];
  stagedArtifacts: Artifact[];
  existingArtifactIds: string[];
  attachmentLabels: string[];
  checkAnswer?: boolean;
  skillMatch?: { skill: Skill; extraNote: string };
  createdAt: string;
  preExistingIds: Set<string>;
  status: "uploading" | "sending" | "sent" | "failed";
  error?: string;
  resolvedMessageId?: string;
  resolvedTaskId?: string;
};

export type PendingThreadReply = {
  clientId: string;
  me: string;
  spaceId: string;
  rootMessageId: string;
  text: string;
  to: AudienceMode;
  asAgent: boolean;
  role: ReviewRole | null;
  checkAnswer: boolean;
  createdAt: string;
  preExistingIds: Set<string>;
  status: "sending" | "sent" | "failed";
  error?: string;
  resolvedMessageId?: string;
  resolvedTaskId?: string;
};

const EMPTY_ROOM: readonly PendingRoomSend[] = [];
const EMPTY_THREAD: readonly PendingThreadReply[] = [];

const roomEntries = new Map<string, PendingRoomSend[]>();
const threadEntries = new Map<string, PendingThreadReply[]>();
const roomOwners = new Map<string, number>();
const threadOwners = new Map<string, number>();
const roomListeners = new Set<() => void>();
const threadListeners = new Set<() => void>();

/** Per-room FIFO promise chain so rapid sends preserve order and don't race into parallel agent runs. */
const roomQueues = new Map<string, Promise<void>>();
/** Most recently launched agent task per room (used to steer/queue rapid back-to-back agent prompts). */
const recentRoomTasks = new Map<string, { taskId: string; at: number }>();

/** Upload reuse cache across retries (even if SpaceView unmounted and remounted). */
export const sentFilesCache = new WeakMap<File, { spaceId: string; post: boolean; artifactId: string }>();

let seq = 0;
export function nextClientId(prefix: string): string {
  return `${prefix}_${++seq}`;
}

export const pendingRoomKey = (me: string, spaceId: string) => `${me}\u0000${spaceId}`;
export const pendingThreadKey = (me: string, rootMessageId: string) => `${me}\u0000${rootMessageId}`;

function emitRoom(): void {
  for (const l of roomListeners) l();
}

function emitThread(): void {
  for (const l of threadListeners) l();
}

export function mountRoomOwner(me: string, spaceId: string): () => void {
  const key = pendingRoomKey(me, spaceId);
  roomOwners.set(key, (roomOwners.get(key) ?? 0) + 1);
  return () => {
    const next = (roomOwners.get(key) ?? 1) - 1;
    if (next <= 0) {
      roomOwners.delete(key);
      // Drop already-durable "sent" entries on room leave so old rows & File refs are never retained.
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

export function mountThreadOwner(me: string, rootMessageId: string): () => void {
  const key = pendingThreadKey(me, rootMessageId);
  threadOwners.set(key, (threadOwners.get(key) ?? 0) + 1);
  return () => {
    const next = (threadOwners.get(key) ?? 1) - 1;
    if (next <= 0) {
      threadOwners.delete(key);
      const list = threadEntries.get(key);
      if (list) {
        const kept = list.filter((e) => e.status !== "sent");
        if (kept.length !== list.length) {
          if (kept.length) threadEntries.set(key, kept);
          else threadEntries.delete(key);
          emitThread();
        }
      }
    } else {
      threadOwners.set(key, next);
    }
  };
}

export function hasThreadOwner(me: string, rootMessageId: string): boolean {
  return (threadOwners.get(pendingThreadKey(me, rootMessageId)) ?? 0) > 0;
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
  // User navigated away or switched rooms: restore the draft and notify globally so nothing is silently lost.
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

export function getRecentRoomTask(me: string, spaceId: string, maxAgeMs = 60_000): string | null {
  const cur = recentRoomTasks.get(pendingRoomKey(me, spaceId));
  if (!cur) return null;
  if (Date.now() - cur.at > maxAgeMs) {
    recentRoomTasks.delete(pendingRoomKey(me, spaceId));
    return null;
  }
  return cur.taskId;
}

/** Serialize network sends per room so rapid back-to-back messages land in order and chain cleanly. */
export function enqueueRoomOp(me: string, spaceId: string, op: () => Promise<void>): Promise<void> {
  const key = pendingRoomKey(me, spaceId);
  const prev = roomQueues.get(key) ?? Promise.resolve();
  const next = prev
    .catch(() => undefined)
    .then(op);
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

/* ---------- Thread pending replies ---------- */

export function getThreadPendingReplies(me: string, rootMessageId: string): readonly PendingThreadReply[] {
  return threadEntries.get(pendingThreadKey(me, rootMessageId)) ?? EMPTY_THREAD;
}

export function addThreadPendingReply(entry: PendingThreadReply): void {
  const key = pendingThreadKey(entry.me, entry.rootMessageId);
  const prev = threadEntries.get(key) ?? [];
  threadEntries.set(key, [...prev, entry]);
  emitThread();
}

export function updateThreadPendingReply(
  me: string,
  rootMessageId: string,
  clientId: string,
  patch: Partial<PendingThreadReply>,
): void {
  const key = pendingThreadKey(me, rootMessageId);
  const prev = threadEntries.get(key);
  if (!prev) return;
  let changed = false;
  const next = prev.map((e) => {
    if (e.clientId !== clientId) return e;
    changed = true;
    return { ...e, ...patch };
  });
  if (changed) {
    threadEntries.set(key, next);
    emitThread();
  }
}

export function removeThreadPendingReply(me: string, rootMessageId: string, clientId: string): void {
  const key = pendingThreadKey(me, rootMessageId);
  const prev = threadEntries.get(key);
  if (!prev) return;
  const next = prev.filter((e) => e.clientId !== clientId);
  if (next.length !== prev.length) {
    if (next.length) threadEntries.set(key, next);
    else threadEntries.delete(key);
    emitThread();
  }
}

export function failThreadPendingReply(entry: PendingThreadReply, errorMsg: string): void {
  if (hasThreadOwner(entry.me, entry.rootMessageId)) {
    updateThreadPendingReply(entry.me, entry.rootMessageId, entry.clientId, {
      status: "failed",
      error: errorMsg,
    });
    return;
  }
  restoreToDraft(threadDraftKey(entry.me, entry.rootMessageId), { text: entry.text });
  removeThreadPendingReply(entry.me, entry.rootMessageId, entry.clientId);
  toast.error("Reply could not be sent — draft restored", {
    description: errorMsg,
  });
}

export function pruneThreadPendingReplies(
  me: string,
  rootMessageId: string,
  predicate: (entry: PendingThreadReply) => boolean,
): void {
  const key = pendingThreadKey(me, rootMessageId);
  const prev = threadEntries.get(key);
  if (!prev || prev.length === 0) return;
  const next = prev.filter((e) => !predicate(e));
  if (next.length !== prev.length) {
    if (next.length) threadEntries.set(key, next);
    else threadEntries.delete(key);
    emitThread();
  }
}

export function useThreadPendingReplies(me: string, rootMessageId: string): readonly PendingThreadReply[] {
  return useSyncExternalStore(
    (cb) => {
      threadListeners.add(cb);
      return () => threadListeners.delete(cb);
    },
    () => getThreadPendingReplies(me, rootMessageId),
  );
}

/** Match an optimistic row against the canonical server message list (covers WS-before-HTTP too). */
export function hasMatchingCanonicalMessage(
  entry: Pick<PendingRoomSend | PendingThreadReply, "me" | "text" | "asAgent" | "status" | "resolvedMessageId" | "resolvedTaskId" | "preExistingIds">,
  messages: readonly Message[],
): boolean {
  if (entry.resolvedMessageId && messages.some((m) => m.message_id === entry.resolvedMessageId)) {
    return true;
  }
  if (entry.resolvedTaskId && messages.some((m) => m.kind === "task" && m.task_id === entry.resolvedTaskId)) {
    return true;
  }
  if (entry.status === "failed" || !entry.text) return false;
  const targetText = entry.text.trim();
  return messages.some((m) => {
    if (entry.preExistingIds.has(m.message_id)) return false;
    if (m.author !== entry.me) return false;
    if (entry.asAgent) {
      return m.kind === "task" && String(m.body?.prompt ?? "").trim() === targetText;
    }
    return m.kind === "chat" && String(m.body?.text ?? "").trim() === targetText;
  });
}

export function clearPendingSends(): void {
  roomEntries.clear();
  threadEntries.clear();
  roomQueues.clear();
  recentRoomTasks.clear();
  emitRoom();
  emitThread();
}
