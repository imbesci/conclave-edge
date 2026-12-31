import type { Message } from "@/lib/api";
import { type RefObject, type ForwardedRef, useRef, useCallback, useState, useLayoutEffect } from "react";
import { useFeedScrollTracking } from "./useFeedScrollTracking";
import { useFeedResizeAnchor } from "./useFeedResizeAnchor";
import { useMessageSlots } from "./useMessageSlots";
import { useScrollAnchor } from "./useScrollAnchor";
import { useFeedVirtualizer } from "./useFeedVirtualizer";
import type { MessageFeedHandle } from "../feed-types";

export const VIRTUAL_THRESHOLD = 140;
type UseFeedLayoutOptions = {
  spaceId: string;
  feedRef: RefObject<HTMLDivElement | null>;
  messages: Message[];
  ref: ForwardedRef<MessageFeedHandle>;
  callbacksRef: RefObject<{
    onNearTop: (() => void) | undefined;
    onNearBottom: (() => void) | undefined;
    onFollowChange: ((following: boolean) => void) | undefined;
  }>;
};

type UseFeedAnchoringOptions = {
  options: UseFeedLayoutOptions;
  virtualized: boolean;
  listTopInFeed: () => number;
  scrollMargin: number;
  feedVirtualizer: ReturnType<typeof useFeedVirtualizer>;
  scrollAnchor: ReturnType<typeof useScrollAnchor>;
  messageSlots: ReturnType<typeof useMessageSlots>;
};

function useFeedAnchoring({
  options,
  virtualized,
  listTopInFeed,
  scrollMargin,
  feedVirtualizer,
  scrollAnchor,
  messageSlots,
}: UseFeedAnchoringOptions) {
  const { feedRef, messages } = options;
  const { virtualizer, anchorRef, pendingPrependRef, pendingFocusRef, focusRafRef } = feedVirtualizer;
  const { suppressUntilRef, programmaticRef, programmaticTargetRef, progTimerRef, setScrollTopProgrammatic } =
    scrollAnchor;
  const { layoutTick, setLayoutTick, nodeMapRef } = messageSlots;
  useLayoutEffect(() => {
    const feedEl = feedRef.current;
    if (!feedEl) return;

    const prep = pendingPrependRef.current;
    if (prep) {
      const anchorEl = prep.id ? nodeMapRef.current.get(prep.id) : null;
      if (anchorEl?.isConnected) {
        const drift =
          anchorEl.getBoundingClientRect().top - feedEl.getBoundingClientRect().top - prep.offsetFromTop;
        if (Math.abs(drift) > 0.5) setScrollTopProgrammatic(feedEl.scrollTop + drift, 260);
        anchorRef.current = { id: prep.id, offsetFromTop: prep.offsetFromTop };
        pendingPrependRef.current = null;
      } else if (prep.attempts < 2) {
        setScrollTopProgrammatic(
          Math.max(0, prep.prevScrollTop + (feedEl.scrollHeight - prep.prevScrollHeight)),
          260,
        );
        prep.attempts += 1;
        if (virtualized) setLayoutTick((t) => t + 1);
        else pendingPrependRef.current = null;
      } else {
        pendingPrependRef.current = null;
      }
      return;
    }

    const focus = pendingFocusRef.current;
    if (focus) {
      const targetEl = nodeMapRef.current.get(focus.id);
      if (targetEl?.isConnected) {
        const feedRect = feedEl.getBoundingClientRect();
        const elRect = targetEl.getBoundingClientRect();
        const elTopInFeed = elRect.top - feedRect.top + feedEl.scrollTop;
        const desiredTop =
          focus.align === "top"
            ? Math.max(0, elTopInFeed - 28)
            : Math.max(0, elTopInFeed - Math.max(40, (feedEl.clientHeight - elRect.height) / 2));
        setScrollTopProgrammatic(desiredTop, 350);
        anchorRef.current = {
          id: focus.id,
          offsetFromTop: targetEl.getBoundingClientRect().top - feedRect.top,
        };
        pendingFocusRef.current = null;
      } else if (focus.attempts < 4 && virtualized) {
        const idx = messages.findIndex((m) => m.message_id === focus.id);
        if (idx >= 0) {
          programmaticRef.current = true;
          suppressUntilRef.current = Math.max(suppressUntilRef.current, performance.now() + 350);
          virtualizer.scrollToIndex(idx, { align: focus.align === "top" ? "start" : "center" });
          programmaticTargetRef.current = feedEl.scrollTop;
          window.clearTimeout(progTimerRef.current);
          progTimerRef.current = window.setTimeout(() => {
            programmaticRef.current = false;
          }, 16);
          focus.attempts += 1;
          if (focusRafRef.current !== null) cancelAnimationFrame(focusRafRef.current);
          focusRafRef.current = requestAnimationFrame(() => {
            focusRafRef.current = null;
            setLayoutTick((t) => t + 1);
          });
        } else {
          pendingFocusRef.current = null;
        }
      } else {
        pendingFocusRef.current = null;
      }
    }
  }, [
    messages,
    layoutTick,
    virtualized,
    virtualizer,
    scrollMargin,
    feedRef,
    listTopInFeed,
    setScrollTopProgrammatic,
  ]);
}

export function useFeedLayout(options: UseFeedLayoutOptions) {
  const { spaceId, feedRef, messages, ref, callbacksRef } = options;
  const messagesRef = useRef(messages);
  messagesRef.current = messages;
  const virtualized = messages.length > VIRTUAL_THRESHOLD;
  const stackRef = useRef<HTMLDivElement>(null);
  const listTopInFeed = useCallback(() => {
    const feedEl = feedRef.current;
    const stackEl = stackRef.current;
    if (!feedEl || !stackEl) return 0;
    return stackEl.getBoundingClientRect().top - feedEl.getBoundingClientRect().top + feedEl.scrollTop;
  }, [feedRef]);
  const [scrollMargin, setScrollMargin] = useState(0);
  const feedVirtualizer = useFeedVirtualizer({
    spaceId,
    feedRef,
    messages,
    messagesRef,
    virtualized,
    stackRef,
    listTopInFeed,
    scrollMargin,
    setScrollMargin,
  });
  const { virtualizer } = feedVirtualizer;
  const scrollAnchor = useScrollAnchor({
    feedRef,
    feedVirtualizer,
  });
  const { setScrollTopProgrammatic, captureAnchor } = scrollAnchor;
  const messageSlots = useMessageSlots({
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
  });
  const { nodeMapRef, slotObserverRef, registerSlot } = messageSlots;
  useFeedResizeAnchor({
    feedRef,
    feedVirtualizer,
    setScrollTopProgrammatic,
    nodeMapRef,
    slotObserverRef,
  });
  useFeedScrollTracking({
    feedRef,
    callbacksRef,
    stackRef,
    feedVirtualizer,
    scrollAnchor,
    setScrollTopProgrammatic,
  });
  useFeedAnchoring({
    options,
    virtualized,
    listTopInFeed,
    scrollMargin,
    feedVirtualizer,
    scrollAnchor,
    messageSlots,
  });
  const virtualItems = virtualized ? virtualizer.getVirtualItems() : [];
  const topSpacer =
    virtualized && virtualItems.length > 0 ? Math.max(0, virtualItems[0]!.start - scrollMargin) : 0;
  const bottomSpacer =
    virtualized && virtualItems.length > 0
      ? Math.max(0, virtualizer.getTotalSize() - (virtualItems[virtualItems.length - 1]!.end - scrollMargin))
      : 0;
  const renderIndices = virtualized ? virtualItems.map((vi) => vi.index) : messages.map((_, i) => i);
  return { virtualized, stackRef, registerSlot, topSpacer, bottomSpacer, renderIndices };
}
