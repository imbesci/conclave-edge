import { useMemo, useCallback } from "react";
import type { AgentSwimlaneCardProps } from "../agent-swimlane-card-props";
import { clampValue } from "../logic/clamp-value";
import { LEFT_ORIGIN_PAD, RIGHT_END_PAD } from "../swimlane-constants";
import { useAxisScrub } from "./useAxisScrub";
import { useSwimlaneTimeline } from "./useSwimlaneTimeline";
import { useTimelineNavigation } from "./useTimelineNavigation";

export function useSwimlaneMovement(
  {
    pixelsPerSecond = 22,
    fitToWidth = false,
    autoFollowPlayhead = true,
    interactiveTimeline = true,
    scrubbable = false,
    onSeek,
  }: AgentSwimlaneCardProps,
  swimlaneTimeline: ReturnType<typeof useSwimlaneTimeline>,
) {
  const { totalDuration, isExpanded, currentTime, laneHover } = swimlaneTimeline;
  const { viewportRef, viewportWidth } = laneHover;
  const safePps =
    typeof pixelsPerSecond === "number" && Number.isFinite(pixelsPerSecond) && pixelsPerSecond > 0
      ? pixelsPerSecond
      : 22;
  const effectivePps = useMemo(() => {
    if (!fitToWidth) return Math.max(4, safePps);
    const usable = Math.max(120, viewportWidth - LEFT_ORIGIN_PAD - 24);
    return usable / Math.max(totalDuration, 1);
  }, [fitToWidth, safePps, viewportWidth, totalDuration]);
  const timeToX = useCallback((t: number) => LEFT_ORIGIN_PAD + t * effectivePps, [effectivePps]);
  const canvasWidth = useMemo(() => {
    const contentEnd = timeToX(totalDuration) + (fitToWidth ? 24 : RIGHT_END_PAD);
    return Math.max(viewportWidth, Math.ceil(contentEnd));
  }, [timeToX, totalDuration, fitToWidth, viewportWidth]);
  const maxScrollLeft = Math.max(0, canvasWidth - viewportWidth);
  const canPanTimeline = interactiveTimeline && !fitToWidth && maxScrollLeft > 0;
  const playheadX = timeToX(clampValue(currentTime, 0, totalDuration));
  const timelineNavigation = useTimelineNavigation({
    fitToWidth,
    autoFollowPlayhead,
    isExpanded,
    currentTime,
    viewportRef,
    viewportWidth,
    maxScrollLeft,
    canPanTimeline,
    playheadX,
  });
  const { axisScrollRef, setUserPanned, scrollLeft } = timelineNavigation;
  const isScrubActive = Boolean(scrubbable && onSeek);
  const axisScrub = useAxisScrub({
    onSeek,
    totalDuration,
    currentTime,
    viewportRef,
    effectivePps,
    axisScrollRef,
    setUserPanned,
    isScrubActive,
  });
  const fadeLeft = !fitToWidth && scrollLeft > 2;
  const fadeRight = !fitToWidth && maxScrollLeft - scrollLeft > 2;
  return {
    effectivePps,
    timeToX,
    canvasWidth,
    canPanTimeline,
    playheadX,
    timelineNavigation,
    isScrubActive,
    axisScrub,
    fadeLeft,
    fadeRight,
  };
}
