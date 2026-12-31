import { type RefObject, useRef, useEffect, useState, useLayoutEffect, useCallback } from "react";
import { useTimelineRefs } from "./useTimelineRefs";

type UseTimelineScrollOptions = {
  fitToWidth: boolean;
  autoFollowPlayhead: boolean;
  isExpanded: boolean;
  currentTime: number;
  viewportRef: RefObject<HTMLDivElement | null>;
  targetFollowScroll: number;
  lastAxisSyncedRef: RefObject<number | null>;
  timelineRefs: ReturnType<typeof useTimelineRefs>;
};
type UseLinkedScrollOptions = {
  fitToWidth: boolean;
  autoFollowPlayhead: boolean;
  isExpanded: boolean;
  currentTime: number;
  viewportRef: RefObject<HTMLDivElement | null>;
  targetFollowScroll: number;
  lastAxisSyncedRef: RefObject<number | null>;
  timelineRefs: ReturnType<typeof useTimelineRefs>;
};

function useLinkedScroll({
  fitToWidth,
  autoFollowPlayhead,
  isExpanded,
  currentTime,
  viewportRef,
  targetFollowScroll,
  lastAxisSyncedRef,
  timelineRefs,
}: UseLinkedScrollOptions) {
  const { axisScrollRef, syncAxisScrollLeft, userPanned, setUserPanned, dragRef } = timelineRefs;

  const prevTimeForLoopRef = useRef<number>(currentTime);
  useEffect(() => {
    if (currentTime < prevTimeForLoopRef.current - 1) {
      setUserPanned(false);
    }
    prevTimeForLoopRef.current = currentTime;
  }, [currentTime]);
  const [scrollLeft, setScrollLeft] = useState<number>(0);
  const programmaticScrollRef = useRef<boolean>(false);
  useLayoutEffect(() => {
    if (!isExpanded) return;
    const vp = viewportRef.current;
    if (!vp) return;
    if (fitToWidth) {
      programmaticScrollRef.current = true;
      vp.scrollLeft = 0;
      syncAxisScrollLeft(0);
      setScrollLeft(0);
      programmaticScrollRef.current = false;
      return;
    }
    if (autoFollowPlayhead && !userPanned && !dragRef.current?.moved) {
      programmaticScrollRef.current = true;
      vp.scrollLeft = targetFollowScroll;
      syncAxisScrollLeft(targetFollowScroll);
      setScrollLeft(targetFollowScroll);
      programmaticScrollRef.current = false;
    }
  }, [isExpanded, fitToWidth, autoFollowPlayhead, userPanned, targetFollowScroll, syncAxisScrollLeft]);
  const dragScrollTargetRef = useRef<number | null>(null);
  const handleViewportScroll = () => {
    const vp = viewportRef.current;
    if (!vp) return;
    const sl = vp.scrollLeft;
    syncAxisScrollLeft(sl);
    setScrollLeft(sl);
    if (programmaticScrollRef.current || dragRef.current?.moved) return;
    if (dragScrollTargetRef.current !== null) {
      const matchesDrag = Math.abs(sl - dragScrollTargetRef.current) <= 2;
      dragScrollTargetRef.current = null;
      if (matchesDrag) return;
    }
    if (autoFollowPlayhead && !fitToWidth) {
      if (Math.abs(sl - targetFollowScroll) <= 24) {
        setUserPanned(false);
      } else {
        setUserPanned(true);
      }
    }
  };
  const handleAxisScroll = () => {
    const axis = axisScrollRef.current;
    const vp = viewportRef.current;
    if (!axis || !vp) return;
    if (programmaticScrollRef.current || dragRef.current?.moved) return;
    const sl = axis.scrollLeft;
    if (lastAxisSyncedRef.current !== null) {
      const echoed = Math.abs(sl - lastAxisSyncedRef.current) <= 1;
      lastAxisSyncedRef.current = null;
      if (echoed) return;
    }
    const axisMax = axis.scrollWidth - axis.clientWidth;
    const expectedAxis = axisMax > 0 ? Math.min(vp.scrollLeft, axisMax) : vp.scrollLeft;
    if (Math.abs(sl - expectedAxis) <= 0.5) return;
    vp.scrollLeft = sl;
    setScrollLeft(sl);
    if (autoFollowPlayhead && !fitToWidth) {
      if (Math.abs(sl - targetFollowScroll) <= 24) {
        setUserPanned(false);
      } else {
        setUserPanned(true);
      }
    }
  };
  return {
    syncAxisScrollLeft,
    setUserPanned,
    scrollLeft,
    setScrollLeft,
    programmaticScrollRef,
    dragScrollTargetRef,
    handleViewportScroll,
    handleAxisScroll,
  };
}

export function useTimelineScroll({
  fitToWidth,
  autoFollowPlayhead,
  isExpanded,
  currentTime,
  viewportRef,
  targetFollowScroll,
  lastAxisSyncedRef,
  timelineRefs,
}: UseTimelineScrollOptions) {
  const {
    syncAxisScrollLeft,
    setUserPanned,
    scrollLeft,
    setScrollLeft,
    programmaticScrollRef,
    dragScrollTargetRef,
    handleViewportScroll,
    handleAxisScroll,
  } = useLinkedScroll({
    fitToWidth,
    autoFollowPlayhead,
    isExpanded,
    currentTime,
    viewportRef,
    targetFollowScroll,
    lastAxisSyncedRef,
    timelineRefs,
  });
  const jumpToPlayhead = useCallback(() => {
    setUserPanned(false);
    dragScrollTargetRef.current = null;
    const vp = viewportRef.current;
    if (!vp) return;
    programmaticScrollRef.current = true;
    vp.scrollLeft = targetFollowScroll;
    syncAxisScrollLeft(targetFollowScroll);
    setScrollLeft(targetFollowScroll);
    programmaticScrollRef.current = false;
  }, [targetFollowScroll, syncAxisScrollLeft]);
  return {
    scrollLeft,
    setScrollLeft,
    dragScrollTargetRef,
    handleViewportScroll,
    handleAxisScroll,
    jumpToPlayhead,
  };
}
