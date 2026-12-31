import { restoreToDraft, threadDraftKey } from "@/lib/rooms/drafts";
import {
  pendingThreadKey,
  threadOwners,
  threadEntries,
  emitThread,
  EMPTY_THREAD,
  threadListeners,
} from "@/lib/rooms/pending-sends/pending-store";
import type { PendingThreadReply } from "@/lib/rooms/pending-sends/pending-types";
import { useSyncExternalStore } from "react";
import { toast } from "sonner";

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
