import { type RefObject, useRef, useCallback } from "react";
import { useFeedVirtualizer } from "./useFeedVirtualizer";

type UseScrollAnchorOptions = {
  feedRef: RefObject<HTMLDivElement | null>;
  feedVirtualizer: ReturnType<typeof useFeedVirtualizer>;
};

export function useScrollAnchor({ feedRef, feedVirtualizer }: UseScrollAnchorOptions) {
  const { cancelPendingBottomScroll, anchorRef, pendingPrependRef, atBottomRef, findVisibleAnchor } =
    feedVirtualizer;

  const suppressUntilRef = useRef(0);
  const programmaticRef = useRef(false);
  const programmaticTargetRef = useRef(0);
  const progTimerRef = useRef<number | undefined>(undefined);
  const setScrollTopProgrammatic = useCallback(
    (nextTop: number, suppressMs = 200) => {
      const feedEl = feedRef.current;
      if (!feedEl) return;
      const clamped = Math.min(Math.max(0, feedEl.scrollHeight - feedEl.clientHeight), Math.max(0, nextTop));
      programmaticRef.current = true;
      programmaticTargetRef.current = clamped;
      window.clearTimeout(progTimerRef.current);
      suppressUntilRef.current = Math.max(suppressUntilRef.current, performance.now() + suppressMs);
      feedEl.scrollTop = clamped;
      programmaticTargetRef.current = feedEl.scrollTop;
      progTimerRef.current = window.setTimeout(() => {
        programmaticRef.current = false;
      }, 16);
    },
    [feedRef],
  );
  const captureAnchor = useCallback(() => {
    cancelPendingBottomScroll();
    const feedEl = feedRef.current;
    if (!feedEl) return;
    const anchor = findVisibleAnchor();
    if (anchor) anchorRef.current = anchor;
    pendingPrependRef.current = {
      id: anchor?.id ?? "",
      offsetFromTop: anchor?.offsetFromTop ?? 0,
      prevScrollHeight: feedEl.scrollHeight,
      prevScrollTop: feedEl.scrollTop,
      attempts: 0,
    };
    atBottomRef.current = false;
  }, [feedRef, findVisibleAnchor, cancelPendingBottomScroll]);
  return {
    suppressUntilRef,
    programmaticRef,
    programmaticTargetRef,
    progTimerRef,
    setScrollTopProgrammatic,
    captureAnchor,
  };
}
