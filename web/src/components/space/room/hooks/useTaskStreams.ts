import type { Message, RoomMemory } from "@/lib/api";
import { useMemo } from "react";
import { useRoomState } from "./useRoomState";

type UseTaskStreamsOptions = {
  room: ReturnType<typeof useRoomState>;
  threadRoot: Message | null;
};
export function useTaskStreams({ room, threadRoot }: UseTaskStreamsOptions) {
  const { messages, memories, streams, tasks } = room;

  const taskStatusMap = useMemo(() => {
    const map: Record<string, string> = {};
    for (const t of tasks) map[t.task_id] = t.status;
    return map;
  }, [tasks]);
  const taskDurations = useMemo(() => {
    const map: Record<string, number> = {};
    for (const t of tasks) {
      const ms =
        typeof t.usage?.latency_ms === "number" && Number.isFinite(t.usage.latency_ms)
          ? t.usage.latency_ms
          : t.created_at && t.ended_at
            ? Math.max(0, Date.parse(t.ended_at) - Date.parse(t.created_at))
            : undefined;
      if (ms !== undefined && Number.isFinite(ms)) map[t.task_id] = ms;
    }
    return map;
  }, [tasks]);
  const startOf = (taskId: string) => tasks.find((t) => t.task_id === taskId)?.created_at;
  const activeStreams = useMemo(() => Object.values(streams), [streams]);
  const mainStreams = useMemo(() => activeStreams.filter((d) => !d.thread_root_id), [activeStreams]);
  const threadStreams = useMemo(
    () => (threadRoot ? activeStreams.filter((d) => d.thread_root_id === threadRoot.message_id) : []),
    [activeStreams, threadRoot],
  );
  const liveThreadRoot = useMemo(() => {
    if (!threadRoot) return null;
    return messages.find((m) => m.message_id === threadRoot.message_id) ?? threadRoot;
  }, [messages, threadRoot]);
  const pinnedByMessageId = useMemo(() => {
    const map = new Map<string, RoomMemory>();
    for (const mem of memories) {
      if (mem.source_message_id && !map.has(mem.source_message_id)) {
        map.set(mem.source_message_id, mem);
      }
    }
    return map;
  }, [memories]);
  return {
    taskStatusMap,
    taskDurations,
    startOf,
    mainStreams,
    threadStreams,
    liveThreadRoot,
    pinnedByMessageId,
  };
}
