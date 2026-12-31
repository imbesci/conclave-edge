import type { Message, ThreadModelPref } from "@/lib/api";
import { hasMatchingCanonicalMessage } from "@/lib/rooms/pending-sends/matching-message";
import {
  mountThreadOwner,
  pruneThreadPendingReplies,
  updateThreadPendingReply,
  removeThreadPendingReply,
  failThreadPendingReply,
} from "@/lib/rooms/pending-sends/thread-replies";
import { type PendingThreadReply } from "@/lib/rooms/pending-sends/pending-types";
import { reviewApi } from "@/lib/review/review-api";
import { type RefObject, useEffect } from "react";
import { useThreadMessages } from "./useThreadMessages";

type UseReplyDispatchOptions = {
  me: string;
  rootMessage: Message;
  modelPref: ThreadModelPref;
  onReplied: () => void;
  showingOlderRef: RefObject<boolean>;
  mountedRef: RefObject<boolean>;
  scrollToBottom: () => void;
  threadMessages: ReturnType<typeof useThreadMessages>;
};
export function useReplyDispatch({
  me,
  rootMessage,
  modelPref,
  onReplied,
  showingOlderRef,
  mountedRef,
  scrollToBottom,
  threadMessages,
}: UseReplyDispatchOptions) {
  const { replies, setReplies, setPendingTaskIds, showNewest } = threadMessages;

  useEffect(() => mountThreadOwner(me, rootMessage.message_id), [me, rootMessage.message_id]);
  useEffect(() => {
    pruneThreadPendingReplies(me, rootMessage.message_id, (p) => {
      if (p.status !== "sent") return false;
      return hasMatchingCanonicalMessage(p, replies);
    });
  }, [me, rootMessage.message_id, replies]);
  const dispatchReply = async (entry: PendingThreadReply) => {
    updateThreadPendingReply(entry.me, entry.rootMessageId, entry.clientId, {
      status: "sending",
      error: undefined,
    });
    try {
      const res = await reviewApi.sendMessage(entry.spaceId, {
        text: entry.text,
        to: entry.to,
        role: entry.asAgent ? entry.role : null,
        thread_root_id: entry.rootMessageId,
        model_id: modelPref.modelId,
        thinking_level: modelPref.thinkingLevel,
        check_answer: entry.asAgent ? entry.checkAnswer : false,
      });
      if (res.to === "people" && res.message) {
        const created = res.message;
        updateThreadPendingReply(entry.me, entry.rootMessageId, entry.clientId, {
          status: "sent",
          resolvedMessageId: created.message_id,
        });
        if (mountedRef.current) {
          if (showingOlderRef.current) {
            await showNewest();
          } else {
            setReplies((prev) =>
              prev.some((r) => r.message_id === created.message_id) ? prev : [...prev, created],
            );
            scrollToBottom();
          }
        }
        removeThreadPendingReply(entry.me, entry.rootMessageId, entry.clientId);
      } else if (res.to === "agent" && res.run?.task_id) {
        const tid = res.run.task_id;
        if (mountedRef.current) {
          updateThreadPendingReply(entry.me, entry.rootMessageId, entry.clientId, {
            status: "sent",
            resolvedTaskId: tid,
          });
          setPendingTaskIds((prev) => (prev.includes(tid) ? prev : [...prev, tid]));
          await showNewest();
        } else {
          removeThreadPendingReply(entry.me, entry.rootMessageId, entry.clientId);
        }
      } else {
        removeThreadPendingReply(entry.me, entry.rootMessageId, entry.clientId);
        if (mountedRef.current) await showNewest();
      }
      onReplied();
    } catch (err) {
      const msg = (err as Error).message || "Could not send reply";
      failThreadPendingReply(entry, msg);
    }
  };
  return dispatchReply;
}
