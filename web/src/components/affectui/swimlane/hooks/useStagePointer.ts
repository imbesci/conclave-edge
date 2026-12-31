import { type RefObject, useRef, type PointerEvent, type MouseEvent } from "react";
import { useTimelinePan } from "./useTimelinePan";
import { useTimelineRefs } from "./useTimelineRefs";

type UseStagePointerOptions = {
  viewportRef: RefObject<HTMLDivElement | null>;
  canPanTimeline: boolean;
  timelineRefs: ReturnType<typeof useTimelineRefs>;
  timelinePan: ReturnType<typeof useTimelinePan>;
};
function useStageDrag(
  viewportRef: RefObject<HTMLDivElement | null>,
  canPanTimeline: boolean,
  timelineRefs: ReturnType<typeof useTimelineRefs>,
  timelinePan: ReturnType<typeof useTimelinePan>,
) {
  const {
    windowDragCleanupRef,
    detachWindowDragListeners,
    suppressClickTimerRef,
    userPanned,
    setIsPanning,
    dragRef,
  } = timelineRefs;
  const { suppressPillClickRef, finishPanDrag, applyPanMove } = timelinePan;

  const verticalScrollRef = useRef<HTMLDivElement>(null);
  const handleStagePointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (dragRef.current) finishPanDrag();
    suppressPillClickRef.current = false;
    if (suppressClickTimerRef.current !== null) {
      window.clearTimeout(suppressClickTimerRef.current);
      suppressClickTimerRef.current = null;
    }
    if (!canPanTimeline) return;
    if (e.button !== 0 || e.pointerType === "touch") return;
    if (e.target === verticalScrollRef.current) return;
    const target = e.target instanceof Element ? e.target : null;
    if (target?.closest("[data-lane-rail],[data-scrub-axis],[data-jump-live]")) {
      return;
    }
    const vp = viewportRef.current;
    if (!vp) return;

    const fromPill = Boolean(target?.closest("[data-task-pill]"));
    const captureEl = e.currentTarget;
    let captured = false;

    if (!fromPill && typeof captureEl.setPointerCapture === "function") {
      try {
        captureEl.setPointerCapture(e.pointerId);
        captured = true;
      } catch {}
    }

    dragRef.current = {
      pointerId: e.pointerId,
      originClientX: e.clientX,
      startClientX: e.clientX,
      startScrollLeft: vp.scrollLeft,
      moved: false,
      fromPill,
      captured,
      wasPanned: userPanned,
      captureEl,
    };

    if (!fromPill) {
      setIsPanning(true);
    }

    if (!captured) {
      detachWindowDragListeners();
      const onWinMove = (ev: globalThis.PointerEvent) => {
        applyPanMove(ev.clientX, ev.buttons, ev.pointerId);
      };
      const onWinEnd = (ev: globalThis.PointerEvent) => {
        finishPanDrag(ev.pointerId);
      };
      window.addEventListener("pointermove", onWinMove);
      window.addEventListener("pointerup", onWinEnd);
      window.addEventListener("pointercancel", onWinEnd);
      windowDragCleanupRef.current = () => {
        window.removeEventListener("pointermove", onWinMove);
        window.removeEventListener("pointerup", onWinEnd);
        window.removeEventListener("pointercancel", onWinEnd);
      };
    }
  };
  const handleStagePointerMove = (e: PointerEvent<HTMLDivElement>) => {
    applyPanMove(e.clientX, e.buttons, e.pointerId);
  };
  return {
    suppressClickTimerRef,
    suppressPillClickRef,
    finishPanDrag,
    verticalScrollRef,
    handleStagePointerDown,
    handleStagePointerMove,
  };
}

export function useStagePointer({
  viewportRef,
  canPanTimeline,
  timelineRefs,
  timelinePan,
}: UseStagePointerOptions) {
  const {
    suppressClickTimerRef,
    suppressPillClickRef,
    finishPanDrag,
    verticalScrollRef,
    handleStagePointerDown,
    handleStagePointerMove,
  } = useStageDrag(viewportRef, canPanTimeline, timelineRefs, timelinePan);
  const handleStagePointerEnd = (e: PointerEvent<HTMLDivElement>) => {
    finishPanDrag(e.pointerId);
  };
  const handleStageClickCapture = (e: MouseEvent<HTMLDivElement>) => {
    if (!suppressPillClickRef.current) return;
    suppressPillClickRef.current = false;
    if (suppressClickTimerRef.current !== null) {
      window.clearTimeout(suppressClickTimerRef.current);
      suppressClickTimerRef.current = null;
    }
    const target = e.target instanceof Element ? e.target : null;
    if (target?.closest("[data-task-pill]")) {
      e.preventDefault();
      e.stopPropagation();
    }
  };
  return {
    verticalScrollRef,
    handleStagePointerDown,
    handleStagePointerMove,
    handleStagePointerEnd,
    handleStageClickCapture,
  };
}
