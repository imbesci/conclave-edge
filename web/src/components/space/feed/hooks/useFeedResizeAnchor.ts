import { type RefObject, useEffect } from "react";
import { useFeedVirtualizer } from "./useFeedVirtualizer";

type UseFeedResizeAnchorOptions = {
  feedRef: RefObject<HTMLDivElement | null>;
  feedVirtualizer: ReturnType<typeof useFeedVirtualizer>;
  setScrollTopProgrammatic: (nextTop: number, suppressMs?: number) => void;
  nodeMapRef: RefObject<Map<string, HTMLDivElement>>;
  slotObserverRef: RefObject<ResizeObserver | null>;
};

export function useFeedResizeAnchor({
  feedRef,
  feedVirtualizer,
  setScrollTopProgrammatic,
  nodeMapRef,
  slotObserverRef,
}: UseFeedResizeAnchorOptions) {
  const { heightMapRef, anchorRef, pendingPrependRef, pendingFocusRef, atBottomRef } = feedVirtualizer;

  useEffect(() => {
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver((entries) => {
      const feedEl = feedRef.current;
      let changed = false;
      for (const entry of entries) {
        const el = entry.target as HTMLElement;
        const mid = el.dataset.messageId;
        if (!mid) continue;
        const nextH = Math.round(entry.borderBoxSize?.[0]?.blockSize ?? el.getBoundingClientRect().height);
        if (nextH > 0 && heightMapRef.current.get(mid) !== nextH) {
          heightMapRef.current.set(mid, nextH);
          changed = true;
        }
      }
      if (!changed || !feedEl || pendingPrependRef.current || pendingFocusRef.current) return;
      if (atBottomRef.current) {
        setScrollTopProgrammatic(feedEl.scrollHeight - feedEl.clientHeight, 100);
      } else if (anchorRef.current) {
        const anchorEl = nodeMapRef.current.get(anchorRef.current.id);
        if (anchorEl?.isConnected) {
          const drift =
            anchorEl.getBoundingClientRect().top -
            feedEl.getBoundingClientRect().top -
            anchorRef.current.offsetFromTop;
          if (Math.abs(drift) > 0.5) setScrollTopProgrammatic(feedEl.scrollTop + drift, 150);
        }
      }
    });
    slotObserverRef.current = ro;
    for (const node of nodeMapRef.current.values()) ro.observe(node);
    return () => {
      ro.disconnect();
      slotObserverRef.current = null;
    };
  }, [feedRef, setScrollTopProgrammatic]);
}
