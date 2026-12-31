import { type RefObject, type Dispatch, type SetStateAction, useRef, useCallback } from "react";
import { useTimelineRefs } from "./useTimelineRefs";
import { clampValue } from "../logic/clamp-value";

export const DRAG_PAN_THRESHOLD = 4;
type UseTimelinePanOptions = {
  fitToWidth: boolean;
  autoFollowPlayhead: boolean;
  viewportRef: RefObject<HTMLDivElement | null>;
  maxScrollLeftRef: RefObject<number>;
  targetFollowScrollRef: RefObject<number>;
  timelineRefs: ReturnType<typeof useTimelineRefs>;
  setScrollLeft: Dispatch<SetStateAction<number>>;
  dragScrollTargetRef: RefObject<number | null>;
};
type UseAxisPanOptions = {
  fitToWidth: boolean;
  autoFollowPlayhead: boolean;
  viewportRef: RefObject<HTMLDivElement | null>;
  targetFollowScrollRef: RefObject<number>;
  timelineRefs: ReturnType<typeof useTimelineRefs>;
};

function useAxisPan({
  fitToWidth,
  autoFollowPlayhead,
  viewportRef,
  targetFollowScrollRef,
  timelineRefs,
}: UseAxisPanOptions) {
  const {
    syncAxisScrollLeft,
    detachWindowDragListeners,
    suppressClickTimerRef,
    setUserPanned,
    setIsPanning,
    dragRef,
  } = timelineRefs;

  const suppressPillClickRef = useRef(false);
  const finishPanDrag = useCallback(
    (pointerId?: number) => {
      const drag = dragRef.current;
      if (!drag) return;
      if (pointerId !== undefined && drag.pointerId !== pointerId) return;

      dragRef.current = null;
      detachWindowDragListeners();
      setIsPanning(false);

      if (drag.captured) {
        try {
          if (drag.captureEl.hasPointerCapture?.(drag.pointerId)) {
            drag.captureEl.releasePointerCapture(drag.pointerId);
          }
        } catch {}
      }

      if (drag.moved && drag.fromPill) {
        suppressPillClickRef.current = true;
        if (suppressClickTimerRef.current !== null) {
          window.clearTimeout(suppressClickTimerRef.current);
        }
        suppressClickTimerRef.current = window.setTimeout(() => {
          suppressPillClickRef.current = false;
          suppressClickTimerRef.current = null;
        }, 0);
      }

      const vp = viewportRef.current;
      if (
        vp &&
        drag.moved &&
        drag.wasPanned &&
        autoFollowPlayhead &&
        !fitToWidth &&
        Math.abs(vp.scrollLeft - targetFollowScrollRef.current) <= 24
      ) {
        setUserPanned(false);
      }
    },
    [detachWindowDragListeners, autoFollowPlayhead, fitToWidth],
  );
  return {
    syncAxisScrollLeft,
    detachWindowDragListeners,
    setUserPanned,
    setIsPanning,
    dragRef,
    suppressPillClickRef,
    finishPanDrag,
  };
}

export function useTimelinePan({
  fitToWidth,
  autoFollowPlayhead,
  viewportRef,
  maxScrollLeftRef,
  targetFollowScrollRef,
  timelineRefs,
  setScrollLeft,
  dragScrollTargetRef,
}: UseTimelinePanOptions) {
  const {
    syncAxisScrollLeft,
    detachWindowDragListeners,
    setUserPanned,
    setIsPanning,
    dragRef,
    suppressPillClickRef,
    finishPanDrag,
  } = useAxisPan({ fitToWidth, autoFollowPlayhead, viewportRef, targetFollowScrollRef, timelineRefs });
  const applyPanMove = useCallback(
    (clientX: number, buttons: number, pointerId: number) => {
      const drag = dragRef.current;
      if (!drag || drag.pointerId !== pointerId) return;
      if ((buttons & 1) === 0) {
        finishPanDrag(pointerId);
        return;
      }
      const vp = viewportRef.current;
      if (!vp) return;

      let dx = clientX - drag.startClientX;
      const threshold = drag.fromPill ? DRAG_PAN_THRESHOLD : 1;
      if (!drag.moved) {
        if (Math.abs(dx) < threshold) return;
        drag.moved = true;
        drag.startScrollLeft = vp.scrollLeft;
        drag.startClientX += Math.sign(dx) * threshold;
        dx = clientX - drag.startClientX;
        if (drag.fromPill) suppressPillClickRef.current = true;
        setIsPanning(true);
        if (!drag.captured && typeof drag.captureEl.setPointerCapture === "function") {
          try {
            drag.captureEl.setPointerCapture(drag.pointerId);
            drag.captured = true;
            detachWindowDragListeners();
          } catch {}
        }
      }

      const nextSl = clampValue(drag.startScrollLeft - dx, 0, maxScrollLeftRef.current);
      dragScrollTargetRef.current = nextSl;
      vp.scrollLeft = nextSl;
      syncAxisScrollLeft(nextSl);
      setScrollLeft(nextSl);
      const totalDx = clientX - drag.originClientX;
      if ((drag.fromPill || Math.abs(totalDx) > 3) && autoFollowPlayhead) {
        setUserPanned(true);
      }
    },
    [finishPanDrag, detachWindowDragListeners, syncAxisScrollLeft, autoFollowPlayhead],
  );
  return { suppressPillClickRef, finishPanDrag, applyPanMove };
}
