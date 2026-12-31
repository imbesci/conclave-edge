import type { StreamDraft, Message } from "@/lib/api";
import { getRunSnapshot, isRunOver, isRunUnavailable, subscribeRunState } from "@/lib/runs/run-store";
import { startVisibleInterval } from "@/lib/interface/visibility-poll";
import { type RefObject, type Dispatch, type SetStateAction, useEffect } from "react";
import { toast } from "sonner";

type UseThreadRefreshOptions = {
  streams: StreamDraft[];
  effectiveFocusId: string | null;
  scrollRef: RefObject<HTMLDivElement | null>;
  scrollToBottom: () => void;
  replies: Message[];
  pendingTaskIds: string[];
  setPendingTaskIds: Dispatch<SetStateAction<string[]>>;
  fetchReplies: () => Promise<void>;
  setFocusedReplyId: Dispatch<SetStateAction<string | null>>;
  focusScrolledRef: RefObject<string | null>;
  hasActiveRun: boolean;
};
export function useThreadRefresh({
  streams,
  effectiveFocusId,
  scrollRef,
  scrollToBottom,
  replies,
  pendingTaskIds,
  setPendingTaskIds,
  fetchReplies,
  setFocusedReplyId,
  focusScrolledRef,
  hasActiveRun,
}: UseThreadRefreshOptions) {
  useEffect(() => {
    const intervalMs = hasActiveRun ? 1500 : 8000;
    return startVisibleInterval(() => {
      void fetchReplies();
    }, intervalMs);
  }, [fetchReplies, hasActiveRun]);
  const streamingIds = streams.map((s) => s.task_id).join(" ");
  useEffect(() => {
    if (pendingTaskIds.length === 0) return;
    const settled = new Set<string>();
    const check = (tid: string) => {
      const status = getRunSnapshot(tid)?.status;
      if (settled.has(tid) || !(isRunOver(status) || isRunUnavailable(tid))) return;
      settled.add(tid);
      setPendingTaskIds((prev) => prev.filter((id) => id !== tid));
      void fetchReplies();
      if (status === "failed") toast.error("Agent run in thread failed");
    };
    const live = new Set(streamingIds.split(" "));
    const stops = pendingTaskIds.map((tid) =>
      subscribeRunState(tid, { active: true, streaming: live.has(tid) }, () => check(tid)),
    );
    pendingTaskIds.forEach(check);
    return () => stops.forEach((stop) => stop());
  }, [pendingTaskIds, streamingIds, fetchReplies]);
  useEffect(() => {
    if (effectiveFocusId && focusScrolledRef.current !== effectiveFocusId) {
      const target =
        scrollRef.current?.querySelector<HTMLElement>(
          `[data-message-id="${CSS.escape(effectiveFocusId)}"]`,
        ) ?? document.getElementById(`thread-msg-${effectiveFocusId}`);
      if (target) {
        focusScrolledRef.current = effectiveFocusId;
        setFocusedReplyId(effectiveFocusId);
        target.scrollIntoView({ block: "center" });
        const timer = window.setTimeout(() => setFocusedReplyId(null), 3500);
        return () => window.clearTimeout(timer);
      }
      return;
    }
    scrollToBottom();
  }, [replies.length, streams.length, scrollToBottom, effectiveFocusId]);
}
