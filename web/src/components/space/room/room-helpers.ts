import { setCachedSpace, type Message, type StreamSubagent } from "@/lib/api";
import { LASTING, SUBAGENT_ENDED } from "./room-constants";
import { clearRecentRoomTask } from "@/lib/rooms/pending-sends/room-sends";
import type { MergeIncomingMessagesOptions, ClearAnsweredStreamsOptions } from "./room-types";

export function withKnown<T extends object>(next: T, known: T | undefined): T {
  const missing = Object.entries(known ?? {}).filter(
    ([k, v]) => v && LASTING.includes(k) && !next[k as keyof T],
  );
  return { ...next, ...Object.fromEntries(missing) };
}

export function withSubagent(subagents: StreamSubagent[], said: StreamSubagent): StreamSubagent[] {
  const known = subagents.find((s) => s.task_id === said.task_id);
  if (!known) return [...subagents, said];
  let next = withKnown(said, known);
  const again =
    Boolean(known.spawned_from_step_id) && next.spawned_from_step_id !== known.spawned_from_step_id;
  if (SUBAGENT_ENDED.includes(known.status) && !again) {
    next = { ...next, status: known.status, ended_at: known.ended_at ?? said.ended_at };
    if (!SUBAGENT_ENDED.includes(said.status)) next = { ...next, detail: known.detail, error: known.error };
  }
  return subagents.map((s) => (s === known ? next : s));
}
export function compareMessages(a: Message, b: Message): number {
  const ta = Date.parse(a.created_at);
  const tb = Date.parse(b.created_at);
  if (Number.isFinite(ta) && Number.isFinite(tb) && ta !== tb) return ta - tb;
  if (a.created_at !== b.created_at) return a.created_at < b.created_at ? -1 : 1;
  return a.message_id < b.message_id ? -1 : a.message_id > b.message_id ? 1 : 0;
}
export function mergeIncrementalMessages(prev: Message[], incoming: Message[]): Message[] {
  if (incoming.length === 0) return prev;
  const byId = new Map<string, Message>();
  for (const m of prev) byId.set(m.message_id, m);
  let changed = false;
  for (const m of incoming) {
    const existing = byId.get(m.message_id);
    if (!existing) {
      byId.set(m.message_id, m);
      changed = true;
    } else if (
      existing.reply_count !== m.reply_count ||
      existing.last_reply_at !== m.last_reply_at ||
      existing.last_reply_by !== m.last_reply_by ||
      existing.created_at !== m.created_at ||
      existing.body !== m.body
    ) {
      byId.set(m.message_id, { ...existing, ...m });
      changed = true;
    }
  }
  if (!changed) return prev;
  return Array.from(byId.values()).sort(compareMessages);
}
export function mergeIncomingMessages({
  spaceId,
  messagesRef,
  setMessages,
  olderCursorRef,
  scrollToBottom,
  refreshSpaceData,
  u,
  ep,
}: MergeIncomingMessagesOptions) {
  const cur = messagesRef.current;
  const curIds = new Set(cur.map((m) => m.message_id));
  const touchesLoaded = cur.length > 0 && u.messages!.some((m) => curIds.has(m.message_id));
  if (cur.length > 0 && u.messages!.length >= 60 && !touchesLoaded) {
    void refreshSpaceData(spaceId);
  } else {
    setMessages((prev) => {
      let accepted = u.messages!;
      if (prev.length > 0 && olderCursorRef.current !== null) {
        const byId = new Set(prev.map((m) => m.message_id));
        const oldestLoaded = prev[0]!;
        accepted = u.messages!.filter((m) => byId.has(m.message_id) || compareMessages(m, oldestLoaded) >= 0);
      }
      const merged = mergeIncrementalMessages(prev, accepted);
      setCachedSpace(spaceId, { messages: merged.slice(-60), olderCursor: olderCursorRef.current }, ep);
      return merged;
    });
    scrollToBottom();
  }
}
export function clearAnsweredStreams({
  spaceId,
  me,
  callbacksRef,
  setStreams,
  refreshTasks,
  u,
}: ClearAnsweredStreamsOptions) {
  const answeredTaskIds = new Set(
    u.messages!.filter((m) => m.kind === "agent" && m.task_id).map((m) => m.task_id!),
  );
  if (answeredTaskIds.size > 0) {
    setStreams((prev) => {
      let changed = false;
      const next = { ...prev };
      for (const tid of answeredTaskIds) {
        if (tid in next) {
          delete next[tid];
          changed = true;
        }
      }
      return changed ? next : prev;
    });
    for (const tid of answeredTaskIds) {
      clearRecentRoomTask(me, spaceId, tid);
    }
    refreshTasks(spaceId);
    callbacksRef.current.onRefreshSpaces();
  }
}
