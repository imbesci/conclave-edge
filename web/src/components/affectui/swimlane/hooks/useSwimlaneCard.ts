import { useState } from "react";
import { useSwimlaneMovement } from "./useSwimlaneMovement";
import { useSwimlaneFrame } from "./useSwimlaneFrame";
import type { AgentSwimlaneCardProps } from "../agent-swimlane-card-props";
import { formatSwimlaneRuntime } from "../logic/swimlane-formats";
import { AXIS_HEIGHT, MORPH_SPRING } from "../swimlane-constants";
import type { SwimlaneHandoff } from "../swimlane-types";
import { useSwimlaneLayout } from "./useSwimlaneLayout";

const EMPTY_HANDOFFS: SwimlaneHandoff[] = [];
type UseSwimlanePresentationOptions = {
  props: AgentSwimlaneCardProps;
  swimlaneFrame: ReturnType<typeof useSwimlaneFrame>;
  viewportWidth: number;
  swimlaneMovement: ReturnType<typeof useSwimlaneMovement>;
  scrollLeft: number;
};
export function useSwimlanePresentation({
  props,
  swimlaneFrame,
  viewportWidth,
  swimlaneMovement,
  scrollLeft,
}: UseSwimlanePresentationOptions) {
  const { reducedMotion, swimlaneTimeline } = swimlaneFrame;
  const { effectivePps, timeToX, canvasWidth } = swimlaneMovement;
  const {
    status = "running",
    lanes,
    handoffs = EMPTY_HANDOFFS,
    progress: progressProp,
    activeLaneId: activeLaneIdProp,
    maxCompactAvatars = 4,
    maxVisibleLanes,
    tickInterval: tickIntervalProp,
    priority,
    runtimeSeconds: runtimeSecondsProp,
    formatRuntime = formatSwimlaneRuntime,
    handoffsMetric,
    stepsMetric,
    metrics,
    hiddenMetrics,
    variant = "elevated",
  } = props;
  const { isExpanded, hoveredLaneId, isMorphing } = swimlaneTimeline;
  const swimlaneLayout = useSwimlaneLayout({
    status,
    lanes,
    handoffs,
    progressProp,
    activeLaneIdProp,
    maxCompactAvatars,
    tickIntervalProp,
    priority,
    runtimeSecondsProp,
    formatRuntime,
    handoffsMetric,
    stepsMetric,
    metrics,
    hiddenMetrics,
    variant,
    reducedMotion,
    swimlaneTimeline,
    viewportWidth,
    effectivePps,
    timeToX,
    canvasWidth,
    scrollLeft,
  });
  const { packed, laneIndexMap, activeLaneId } = swimlaneLayout;
  const sharedTransition = reducedMotion ? { duration: 0 } : isMorphing ? MORPH_SPRING : { duration: 0 };
  const layoutDep = `${isExpanded ? "e" : "c"}-${activeLaneId ?? ""}`;
  const hoveredLane = hoveredLaneId ? lanes.find((l) => l.id === hoveredLaneId) : null;
  const hoveredLaneIdx = hoveredLane ? (laneIndexMap.get(hoveredLane.id) ?? -1) : -1;
  const lanesBodyHeight = packed.totalLanesHeight + 8;
  const lanesScrollMaxHeight =
    maxVisibleLanes && lanes.length > maxVisibleLanes
      ? packed.laneHeights.slice(0, maxVisibleLanes).reduce((a, b) => a + b, 0) + 8
      : undefined;
  const [verticalScrollTop, setVerticalScrollTop] = useState<number>(0);
  const tooltipTop =
    hoveredLaneIdx >= 0 ? AXIS_HEIGHT + (packed.laneIconCenters[hoveredLaneIdx] ?? 0) - verticalScrollTop : 0;
  const tooltipVisible =
    Boolean(hoveredLane && hoveredLaneIdx >= 0) &&
    (!lanesScrollMaxHeight ||
      (tooltipTop >= AXIS_HEIGHT - 6 && tooltipTop <= AXIS_HEIGHT + lanesScrollMaxHeight + 6));
  const [menuOpen, setMenuOpen] = useState(false);
  return {
    swimlaneLayout,
    sharedTransition,
    layoutDep,
    hoveredLane,
    lanesBodyHeight,
    lanesScrollMaxHeight,
    setVerticalScrollTop,
    tooltipTop,
    tooltipVisible,
    menuOpen,
    setMenuOpen,
  };
}
export function useSwimlaneCard(props: AgentSwimlaneCardProps) {
  const swimlaneFrame = useSwimlaneFrame(props);
  const { swimlaneTimeline } = swimlaneFrame;
  const { laneHover } = swimlaneTimeline;
  const { viewportWidth } = laneHover;
  const swimlaneMovement = useSwimlaneMovement(props, swimlaneTimeline);
  const { timelineNavigation } = swimlaneMovement;
  const { scrollLeft } = timelineNavigation;
  const swimlanePresentation = useSwimlanePresentation({
    props,
    swimlaneFrame,
    viewportWidth,
    swimlaneMovement,
    scrollLeft,
  });
  return { swimlaneFrame, swimlaneMovement, swimlanePresentation };
}
