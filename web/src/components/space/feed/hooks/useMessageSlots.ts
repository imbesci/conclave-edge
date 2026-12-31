import type { Message } from "@/lib/api";
import { type RefObject, type ForwardedRef, useState, useCallback, useRef, useImperativeHandle } from "react";
import type { MessageFeedHandle } from "../feed-types";
import { useFeedVirtualizer } from "./useFeedVirtualizer";

type UseMessageSlotsOptions = {
  feedRef: RefObject<HTMLDivElement | null>;
  ref: ForwardedRef<MessageFeedHandle>;
  callbacksRef: RefObject<{
    onNearTop: (() => void) | undefined;
    onNearBottom: (() => void) | undefined;
    onFollowChange: ((following: boolean) => void) | undefined;
  }>;
  messagesRef: RefObject<Message[]>;
  virtualized: boolean;
  listTopInFeed: () => number;
  scrollMargin: number;
  feedVirtualizer: ReturnType<typeof useFeedVirtualizer>;
  setScrollTopProgrammatic: (nextTop: number, suppressMs?: number) => void;
  captureAnchor: () => void;
};

export function useMessageSlots({
  feedRef,
  ref,
  callbacksRef,
  messagesRef,
  virtualized,
  listTopInFeed,
  scrollMargin,
  feedVirtualizer,
  setScrollTopProgrammatic,
  captureAnchor,
}: UseMessageSlotsOptions) {
  const { virtualizer, bottomRafRef, cancelPendingBottomScroll, pendingFocusRef, atBottomRef } =
    feedVirtualizer;

  const [layoutTick, setLayoutTick] = useState(0);
  const scrollToMessage = useCallback(
    (messageId: string, opts?: { align?: "center" | "top" }) => {
      cancelPendingBottomScroll();
      atBottomRef.current = false;
      pendingFocusRef.current = { id: messageId, attempts: 0, align: opts?.align ?? "center" };
      setLayoutTick((t) => t + 1);
    },
    [cancelPendingBottomScroll],
  );
  const scrollToBottom = useCallback(
    (force = false) => {
      const feedEl = feedRef.current;
      if (!feedEl) return;
      const dist = feedEl.scrollHeight - feedEl.scrollTop - feedEl.clientHeight;
      if (force || atBottomRef.current || dist < 160) {
        cancelPendingBottomScroll();
        atBottomRef.current = true;
        callbacksRef.current.onFollowChange?.(true);
        pendingFocusRef.current = null;
        bottomRafRef.current = requestAnimationFrame(() => {
          bottomRafRef.current = null;
          if (atBottomRef.current && feedRef.current)
            setScrollTopProgrammatic(feedRef.current.scrollHeight, 120);
        });
      }
    },
    [feedRef, setScrollTopProgrammatic, cancelPendingBottomScroll],
  );
  const nodeMapRef = useRef<Map<string, HTMLDivElement>>(new Map());
  const getMessageTops = useCallback(
    (messageIds: readonly string[]): Map<string, number> => {
      const out = new Map<string, number>();
      const feedEl = feedRef.current;
      if (!feedEl || !messageIds.length) return out;
      const feedRect = feedEl.getBoundingClientRect();
      for (const id of messageIds) {
        const node = nodeMapRef.current.get(id);
        if (node?.isConnected) out.set(id, node.getBoundingClientRect().top - feedRect.top);
      }
      if (virtualized && out.size < messageIds.length) {
        const want = new Set(messageIds);
        const cache = virtualizer.measurementsCache;
        const base = listTopInFeed() - feedEl.scrollTop - scrollMargin;
        const msgs = messagesRef.current;
        for (let i = 0; i < msgs.length; i++) {
          const id = msgs[i]!.message_id;
          if (want.has(id) && !out.has(id) && cache[i]) out.set(id, base + cache[i]!.start);
        }
      }
      return out;
    },
    [feedRef, listTopInFeed, virtualized, virtualizer, scrollMargin],
  );
  useImperativeHandle(ref, () => ({ captureAnchor, scrollToMessage, scrollToBottom, getMessageTops }), [
    captureAnchor,
    scrollToMessage,
    scrollToBottom,
    getMessageTops,
  ]);
  const slotObserverRef = useRef<ResizeObserver | null>(null);
  const registerSlot = useCallback(
    (messageId: string) => (el: HTMLDivElement | null) => {
      const prev = nodeMapRef.current.get(messageId);
      if (prev && prev !== el) slotObserverRef.current?.unobserve(prev);
      if (el) {
        nodeMapRef.current.set(messageId, el);
        slotObserverRef.current?.observe(el);
      } else {
        nodeMapRef.current.delete(messageId);
      }
      if (virtualized) virtualizer.measureElement(el);
    },
    [virtualized, virtualizer],
  );
  return { layoutTick, setLayoutTick, nodeMapRef, slotObserverRef, registerSlot };
}
