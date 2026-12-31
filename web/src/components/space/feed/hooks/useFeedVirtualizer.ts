import type { Message } from "@/lib/api";
import { useVirtualizer } from "@tanstack/react-virtual";
import {
  type RefObject,
  type Dispatch,
  type SetStateAction,
  useLayoutEffect,
  useCallback,
  useRef,
  useEffect,
} from "react";
import { ROW_GAP_PX } from "../feed-types";

const EST_HEIGHT: Record<Message["kind"], number> = {
  event: 42,
  task: 220,
  approval: 136,
  question: 300,
  agent: 190,
  chat: 88,
};
type UseFeedVirtualizerOptions = {
  spaceId: string;
  feedRef: RefObject<HTMLDivElement | null>;
  messages: Message[];
  messagesRef: RefObject<Message[]>;
  virtualized: boolean;
  stackRef: RefObject<HTMLDivElement | null>;
  listTopInFeed: () => number;
  scrollMargin: number;
  setScrollMargin: Dispatch<SetStateAction<number>>;
};

type UseScrollAnchoringOptions = {
  spaceId: string;
  feedRef: RefObject<HTMLDivElement | null>;
  messages: Message[];
  messagesRef: RefObject<Message[]>;
  virtualized: boolean;
  stackRef: RefObject<HTMLDivElement | null>;
  scrollMargin: number;
};

function useScrollAnchoring({
  spaceId,
  feedRef,
  messages,
  messagesRef,
  virtualized,
  stackRef,
  scrollMargin,
}: UseScrollAnchoringOptions) {
  const estimateSize = useCallback(
    (i: number) => (EST_HEIGHT[messagesRef.current[i]?.kind ?? "chat"] ?? 88) + ROW_GAP_PX,
    [],
  );
  const getItemKey = useCallback((i: number) => messagesRef.current[i]?.message_id ?? i, []);
  const virtualizer = useVirtualizer({
    enabled: virtualized,
    count: virtualized ? messages.length : 0,
    getScrollElement: () => feedRef.current,
    estimateSize,
    getItemKey,
    overscan: 8,
    scrollMargin,
    initialRect: { width: 800, height: 800 },
  });
  virtualizer.shouldAdjustScrollPositionOnItemSizeChange = () => false;
  const bottomRafRef = useRef<number | null>(null);
  const cancelPendingBottomScroll = useCallback(() => {
    if (bottomRafRef.current !== null) {
      cancelAnimationFrame(bottomRafRef.current);
      bottomRafRef.current = null;
    }
  }, []);
  const heightMapRef = useRef<Map<string, number>>(new Map());
  const anchorRef = useRef<{ id: string; offsetFromTop: number } | null>(null);
  const pendingPrependRef = useRef<{
    id: string;
    offsetFromTop: number;
    prevScrollHeight: number;
    prevScrollTop: number;
    attempts: number;
  } | null>(null);
  const pendingFocusRef = useRef<{ id: string; attempts: number; align: "center" | "top" } | null>(null);
  const atBottomRef = useRef(true);
  const focusRafRef = useRef<number | null>(null);
  useEffect(() => {
    cancelPendingBottomScroll();
    heightMapRef.current.clear();
    anchorRef.current = null;
    pendingPrependRef.current = null;
    if (focusRafRef.current !== null) {
      cancelAnimationFrame(focusRafRef.current);
      focusRafRef.current = null;
    }
    pendingFocusRef.current = null;
    atBottomRef.current = true;
    return () => {
      cancelPendingBottomScroll();
      if (focusRafRef.current !== null) {
        cancelAnimationFrame(focusRafRef.current);
        focusRafRef.current = null;
      }
    };
  }, [spaceId, cancelPendingBottomScroll]);
  const findVisibleAnchor = useCallback((): { id: string; offsetFromTop: number } | null => {
    const feedEl = feedRef.current;
    const stackEl = stackRef.current;
    if (!feedEl || !stackEl) return null;
    const feedRect = feedEl.getBoundingClientRect();
    for (const el of stackEl.querySelectorAll<HTMLElement>("[data-message-id]")) {
      const rect = el.getBoundingClientRect();
      if (rect.bottom > feedRect.top + 1 && el.dataset.messageId) {
        return { id: el.dataset.messageId, offsetFromTop: rect.top - feedRect.top };
      }
    }
    return null;
  }, [feedRef]);
  return {
    virtualizer,
    bottomRafRef,
    cancelPendingBottomScroll,
    heightMapRef,
    anchorRef,
    pendingPrependRef,
    pendingFocusRef,
    atBottomRef,
    focusRafRef,
    findVisibleAnchor,
  };
}

export function useFeedVirtualizer({
  spaceId,
  feedRef,
  messages,
  messagesRef,
  virtualized,
  stackRef,
  listTopInFeed,
  scrollMargin,
  setScrollMargin,
}: UseFeedVirtualizerOptions) {
  useLayoutEffect(() => {
    if (!virtualized) return;
    const update = () => {
      const next = Math.max(0, Math.round(listTopInFeed()));
      setScrollMargin((prev) => (Math.abs(prev - next) > 1 ? next : prev));
    };
    update();
    const parent = stackRef.current?.parentElement;
    if (!parent || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(update);
    ro.observe(parent);
    return () => ro.disconnect();
  }, [virtualized, messages.length, listTopInFeed]);
  const {
    virtualizer,
    bottomRafRef,
    cancelPendingBottomScroll,
    heightMapRef,
    anchorRef,
    pendingPrependRef,
    pendingFocusRef,
    atBottomRef,
    focusRafRef,
    findVisibleAnchor,
  } = useScrollAnchoring({ spaceId, feedRef, messages, messagesRef, virtualized, stackRef, scrollMargin });
  return {
    virtualizer,
    bottomRafRef,
    cancelPendingBottomScroll,
    heightMapRef,
    anchorRef,
    pendingPrependRef,
    pendingFocusRef,
    atBottomRef,
    focusRafRef,
    findVisibleAnchor,
  };
}
