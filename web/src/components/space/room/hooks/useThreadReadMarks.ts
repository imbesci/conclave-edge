import type { Message } from "@/lib/api";
import { useState, useRef, useCallback } from "react";

export function useThreadReadMarks(
  spaceId: string,
  me: string,
  onMarkThreadRead: ((spaceId: string, threadRootId: string) => void) | undefined,
  threadRoot: Message | null,
) {
  const [threadSeen, setThreadSeen] = useState<Record<string, string>>({});
  const threadMarkedRef = useRef<Record<string, string>>({});
  const markThreadSeen = useCallback(
    (rootId: string, stamp?: string | null) => {
      if (typeof document !== "undefined" && document.visibilityState !== "visible") return;
      const ts = stamp || new Date().toISOString();
      setThreadSeen((prev) => {
        if (prev[rootId] && prev[rootId]! >= ts) return prev;
        return { ...prev, [rootId]: ts };
      });
      if (!threadMarkedRef.current[rootId] || threadMarkedRef.current[rootId]! < ts) {
        threadMarkedRef.current[rootId] = ts;
        onMarkThreadRead?.(spaceId, rootId);
      }
    },
    [onMarkThreadRead, spaceId],
  );
  const isThreadUnread = useCallback(
    (m: Message) => {
      if (!m.reply_count || !m.last_reply_at) return false;
      if (threadRoot?.message_id === m.message_id) return false;
      if (m.last_reply_by === me) return false;
      const localSeen = threadSeen[m.message_id];
      const serverSeen = m.thread_read_at ?? undefined;
      const seen =
        localSeen && serverSeen
          ? localSeen > serverSeen
            ? localSeen
            : serverSeen
          : (localSeen ?? serverSeen);
      return !seen || m.last_reply_at > seen;
    },
    [me, threadRoot?.message_id, threadSeen],
  );
  return { markThreadSeen, isThreadUnread };
}
