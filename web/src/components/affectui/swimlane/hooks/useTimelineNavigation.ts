import { type RefObject, useMemo, useRef } from "react";
import { clampValue } from "../logic/clamp-value";
import { useStagePointer } from "./useStagePointer";
import { useTimelinePan } from "./useTimelinePan";
import { useTimelineRefs } from "./useTimelineRefs";
import { useTimelineScroll } from "./useTimelineScroll";

type UseTimelineNavigationOptions = {
  fitToWidth: boolean;
  autoFollowPlayhead: boolean;
  isExpanded: boolean;
  currentTime: number;
  viewportRef: RefObject<HTMLDivElement | null>;
  viewportWidth: number;
  maxScrollLeft: number;
  canPanTimeline: boolean;
  playheadX: number;
};
export function useTimelineNavigation({
  fitToWidth,
  autoFollowPlayhead,
  isExpanded,
  currentTime,
  viewportRef,
  viewportWidth,
  maxScrollLeft,
  canPanTimeline,
  playheadX,
}: UseTimelineNavigationOptions) {
  const targetFollowScroll = useMemo(() => {
    if (fitToWidth || !autoFollowPlayhead) return 0;
    const focalX = viewportWidth * 0.68;
    return clampValue(playheadX - focalX, 0, maxScrollLeft);
  }, [fitToWidth, autoFollowPlayhead, viewportWidth, playheadX, maxScrollLeft]);
  const maxScrollLeftRef = useRef(maxScrollLeft);
  maxScrollLeftRef.current = maxScrollLeft;
  const targetFollowScrollRef = useRef(targetFollowScroll);
  targetFollowScrollRef.current = targetFollowScroll;
  const lastAxisSyncedRef = useRef<number | null>(null);
  const timelineRefs = useTimelineRefs(fitToWidth, isExpanded, lastAxisSyncedRef);
  const { axisScrollRef, userPanned, setUserPanned, isPanning } = timelineRefs;
  const {
    scrollLeft,
    setScrollLeft,
    dragScrollTargetRef,
    handleViewportScroll,
    handleAxisScroll,
    jumpToPlayhead,
  } = useTimelineScroll({
    fitToWidth,
    autoFollowPlayhead,
    isExpanded,
    currentTime,
    viewportRef,
    targetFollowScroll,
    lastAxisSyncedRef,
    timelineRefs,
  });
  const timelinePan = useTimelinePan({
    fitToWidth,
    autoFollowPlayhead,
    viewportRef,
    maxScrollLeftRef,
    targetFollowScrollRef,
    timelineRefs,
    setScrollLeft,
    dragScrollTargetRef,
  });

  const {
    verticalScrollRef,
    handleStagePointerDown,
    handleStagePointerMove,
    handleStagePointerEnd,
    handleStageClickCapture,
  } = useStagePointer({
    viewportRef,
    canPanTimeline,
    timelineRefs,
    timelinePan,
  });
  return {
    axisScrollRef,
    userPanned,
    setUserPanned,
    isPanning,
    scrollLeft,
    handleViewportScroll,
    handleAxisScroll,
    jumpToPlayhead,
    verticalScrollRef,
    handleStagePointerDown,
    handleStagePointerMove,
    handleStagePointerEnd,
    handleStageClickCapture,
  };
}
