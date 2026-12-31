import { type Message, api } from "@/lib/api";
import { ApiError } from "@/lib/http/request";
import { searchApi } from "@/lib/search/search-api";
import { type Dispatch, type SetStateAction, type RefObject, useRef, useCallback } from "react";

type UseThreadRepliesOptions = {
  spaceId: string;
  rootMessage: Message;
  onThreadSeen: ((rootId: string, stamp?: string | null) => void) | undefined;
  effectiveFocusId: string | null;
  setShowingOlder: Dispatch<SetStateAction<boolean>>;
  latestReplyStampRef: RefObject<string | null | undefined>;
  loadedRepliesRef: RefObject<boolean>;
  setReplies: Dispatch<SetStateAction<Message[]>>;
  setLoading: Dispatch<SetStateAction<boolean>>;
  setLoadError: Dispatch<SetStateAction<string | null>>;
  setPendingTaskIds: Dispatch<SetStateAction<string[]>>;
  newestForRef: RefObject<string | null>;
};
export function useThreadReplies({
  spaceId,
  rootMessage,
  onThreadSeen,
  effectiveFocusId,
  setShowingOlder,
  latestReplyStampRef,
  loadedRepliesRef,
  setReplies,
  setLoading,
  setLoadError,
  setPendingTaskIds,
  newestForRef,
}: UseThreadRepliesOptions) {
  const fetchSeqRef = useRef(0);
  const fetchReplies = useCallback(async () => {
    const seq = ++fetchSeqRef.current;
    try {
      let list = await api.messages(spaceId, rootMessage.message_id);
      if (fetchSeqRef.current !== seq) return;
      let older = false;
      if (
        effectiveFocusId &&
        newestForRef.current !== effectiveFocusId &&
        !list.some((m) => m.message_id === effectiveFocusId)
      ) {
        try {
          const around = await searchApi.messagesPage(spaceId, {
            around: effectiveFocusId,
            threadRootId: rootMessage.message_id,
            limit: 60,
          });
          if (fetchSeqRef.current !== seq) return;
          list = around.messages;
          older = around.newer !== null;
        } catch {}
      }
      const filtered = list.filter((m) => m.message_id !== rootMessage.message_id);
      setReplies(filtered);
      setShowingOlder(older);
      setLoadError(null);
      setLoading(false);
      const latest = filtered[filtered.length - 1]?.created_at ?? rootMessage.last_reply_at;
      loadedRepliesRef.current = true;
      latestReplyStampRef.current = latest;
      if (typeof document === "undefined" || document.visibilityState === "visible") {
        onThreadSeen?.(rootMessage.message_id, latest);
      }

      const answeredTasks = new Set(
        filtered.filter((m) => m.kind === "agent" && m.task_id).map((m) => m.task_id!),
      );
      if (answeredTasks.size > 0) {
        setPendingTaskIds((prev) => {
          const next = prev.filter((id) => !answeredTasks.has(id));
          return next.length === prev.length ? prev : next;
        });
      }
    } catch (err) {
      if (fetchSeqRef.current !== seq) return;
      setLoading(false);
      if (err instanceof ApiError && (err.status === 404 || err.status === 403)) {
        setLoadError("This thread isn't available.");
      } else {
        setLoadError((err as Error).message || "Could not load replies.");
      }
    }
  }, [spaceId, rootMessage.message_id, rootMessage.last_reply_at, effectiveFocusId, onThreadSeen]);
  return fetchReplies;
}
