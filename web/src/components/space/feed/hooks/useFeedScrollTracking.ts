import { type RefObject, useRef, useEffect } from "react";
import { useFeedVirtualizer } from "./useFeedVirtualizer";
import { useScrollAnchor } from "./useScrollAnchor";

type UseFeedScrollTrackingOptions = {
  feedRef: RefObject<HTMLDivElement | null>;
  callbacksRef: RefObject<{
    onNearTop: (() => void) | undefined;
    onNearBottom: (() => void) | undefined;
    onFollowChange: ((following: boolean) => void) | undefined;
  }>;
  stackRef: RefObject<HTMLDivElement | null>;
  feedVirtualizer: ReturnType<typeof useFeedVirtualizer>;
  scrollAnchor: ReturnType<typeof useScrollAnchor>;
  setScrollTopProgrammatic: (nextTop: number, suppressMs?: number) => void;
};

export function useFeedScrollTracking({
  feedRef,
  callbacksRef,
  stackRef,
  feedVirtualizer,
  scrollAnchor,
  setScrollTopProgrammatic,
}: UseFeedScrollTrackingOptions) {
  const {
    cancelPendingBottomScroll,
    anchorRef,
    pendingPrependRef,
    pendingFocusRef,
    atBottomRef,
    findVisibleAnchor,
  } = feedVirtualizer;
  const { suppressUntilRef, programmaticRef, programmaticTargetRef } = scrollAnchor;

  const lastTopRef = useRef(0);
  useEffect(() => {
    const feedEl = feedRef.current;
    if (!feedEl) return;
    const handleScroll = () => {
      const distFromBottom = feedEl.scrollHeight - feedEl.scrollTop - feedEl.clientHeight;
      const isOurScroll =
        programmaticRef.current && Math.abs(feedEl.scrollTop - programmaticTargetRef.current) <= 4;
      if (!isOurScroll) {
        programmaticRef.current = false;
        pendingPrependRef.current = null;
        cancelPendingBottomScroll();
        atBottomRef.current =
          feedEl.scrollTop < lastTopRef.current
            ? distFromBottom < 4
            : atBottomRef.current || distFromBottom < 80;
        const visible = findVisibleAnchor();
        if (visible) anchorRef.current = visible;
        callbacksRef.current.onFollowChange?.(atBottomRef.current);
      }
      lastTopRef.current = feedEl.scrollTop;
      if (performance.now() >= suppressUntilRef.current && !programmaticRef.current) {
        if (feedEl.scrollTop < 240) callbacksRef.current.onNearTop?.();
        if (distFromBottom < 240) callbacksRef.current.onNearBottom?.();
      }
    };
    feedEl.addEventListener("scroll", handleScroll, { passive: true });
    return () => feedEl.removeEventListener("scroll", handleScroll);
  }, [feedRef, findVisibleAnchor, cancelPendingBottomScroll]);
  useEffect(() => {
    const feedEl = feedRef.current;
    const inner = stackRef.current?.parentElement;
    if (!feedEl || !inner || typeof ResizeObserver === "undefined") return;
    const follow = new ResizeObserver(() => {
      if (atBottomRef.current && !pendingPrependRef.current && !pendingFocusRef.current) {
        setScrollTopProgrammatic(feedEl.scrollHeight, 100);
      }
    });
    follow.observe(inner);
    follow.observe(feedEl);
    const onClick = (e: MouseEvent) => {
      if (!(e.target as Element).closest?.("[aria-expanded]")) return;
      cancelPendingBottomScroll();
      atBottomRef.current = false;
      anchorRef.current = findVisibleAnchor();
      window.setTimeout(() => {
        atBottomRef.current = feedEl.scrollHeight - feedEl.scrollTop - feedEl.clientHeight < 80;
        callbacksRef.current.onFollowChange?.(atBottomRef.current);
      }, 60);
    };
    feedEl.addEventListener("click", onClick, true);
    return () => {
      follow.disconnect();
      feedEl.removeEventListener("click", onClick, true);
    };
  }, [feedRef, setScrollTopProgrammatic, findVisibleAnchor, cancelPendingBottomScroll]);
}
