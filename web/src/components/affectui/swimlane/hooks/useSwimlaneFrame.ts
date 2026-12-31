import { useReducedMotion } from "motion/react";
import { useId } from "react";
import type { AgentSwimlaneCardProps } from "../agent-swimlane-card-props";
import { useSwimlaneTimeline } from "./useSwimlaneTimeline";

export function useSwimlaneFrame({
  status = "running",
  lanes,
  tasks,
  currentTime: currentTimeProp,
  totalDuration: totalDurationProp,
  startedAt,
  live = false,
  playbackRate = 1,
  loop = false,
  loopStart = 0,
  menuItems,
  onMenuClick,
  showMenu: showMenuProp,
  collapsible = true,
  defaultExpanded = true,
  expanded: expandedProp,
  onExpandedChange,
  laneHeight = 44,
  showFooter = true,
  labels: labelsProp,
  hoveredLaneId: hoveredLaneIdProp,
  onLaneHover,
}: AgentSwimlaneCardProps) {
  const uid = useId();
  const bodyId = `${uid}-body`;
  const tooltipId = `${uid}-lane-tooltip`;
  const clipId = `${uid}-connector-clip`;
  const reducedMotion = Boolean(useReducedMotion());
  const swimlaneTimeline = useSwimlaneTimeline({
    status,
    lanes,
    tasks,
    currentTimeProp,
    totalDurationProp,
    startedAt,
    live,
    playbackRate,
    loop,
    loopStart,
    menuItems,
    onMenuClick,
    showMenuProp,
    collapsible,
    defaultExpanded,
    expandedProp,
    onExpandedChange,
    laneHeight,
    showFooter,
    labelsProp,
    hoveredLaneIdProp,
    onLaneHover,
  });
  return { uid, bodyId, tooltipId, clipId, reducedMotion, swimlaneTimeline };
}
