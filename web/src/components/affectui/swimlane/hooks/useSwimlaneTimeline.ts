import { useState, useCallback, useMemo, useRef, useLayoutEffect } from "react";
import { useLaneHover } from "./useLaneHover";
import { useCardSettings } from "./useCardSettings";
import type {
  SwimlaneTask,
  NormalizedSwimlaneTask,
  SwimlaneAgent,
  SwimlaneCardStatus,
  SwimlaneLabels,
  SwimlaneMenuItem,
} from "../swimlane-types";
import { useLiveTime } from "./useLiveTime";

export function normalizeSwimlaneTasks(
  tasks: SwimlaneTask[],
  fallbackHorizon: number,
): NormalizedSwimlaneTask[] {
  const safeHorizon = Number.isFinite(fallbackHorizon) && fallbackHorizon > 0 ? fallbackHorizon : 25;
  return tasks.map((t) => {
    const start = Number.isFinite(t.start) ? Math.max(0, t.start) : 0;
    const openEnded = t.end === Infinity;
    let end: number;
    if (openEnded) {
      end = Math.max(start + 1, safeHorizon);
    } else if (Number.isFinite(t.end)) {
      end = Math.max(start, t.end);
    } else {
      end = start + 1;
    }
    return { ...t, start, end, openEnded };
  });
}
type UseSwimlaneTimelineOptions = {
  status: SwimlaneCardStatus;
  lanes: SwimlaneAgent[];
  tasks: SwimlaneTask[];
  currentTimeProp: number | undefined;
  totalDurationProp: number | undefined;
  startedAt: string | number | undefined;
  live: boolean;
  playbackRate: number;
  loop: boolean;
  loopStart: number;
  menuItems: SwimlaneMenuItem[] | undefined;
  onMenuClick: (() => void) | undefined;
  showMenuProp: boolean | undefined;
  collapsible: boolean;
  defaultExpanded: boolean;
  expandedProp: boolean | undefined;
  onExpandedChange: ((expanded: boolean) => void) | undefined;
  laneHeight: number;
  showFooter: boolean;
  labelsProp: Partial<SwimlaneLabels> | undefined;
  hoveredLaneIdProp: string | null | undefined;
  onLaneHover: ((lane: SwimlaneAgent | null) => void) | undefined;
};

export function useSwimlaneTimeline({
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
}: UseSwimlaneTimelineOptions) {
  const cardSettings = useCardSettings({
    tasks,
    totalDurationProp,
    playbackRate,
    loopStart,
    laneHeight,
    labelsProp,
  });
  const { labels, safeLaneHeight, totalDuration } = cardSettings;
  const [expandedState, setExpandedState] = useState(defaultExpanded);
  const isExpanded = collapsible ? (expandedProp ?? expandedState) : true;
  const toggleExpanded = useCallback(() => {
    if (!collapsible) return;
    const next = !isExpanded;
    if (expandedProp === undefined) setExpandedState(next);
    onExpandedChange?.(next);
  }, [collapsible, isExpanded, expandedProp, onExpandedChange]);
  const liveTime = useLiveTime({
    status,
    currentTimeProp,
    startedAt,
    live,
    loop,
    cardSettings,
    isExpanded,
  });
  const currentTime =
    typeof currentTimeProp === "number" && Number.isFinite(currentTimeProp)
      ? Math.max(0, currentTimeProp)
      : status === "done"
        ? Math.max(liveTime, totalDuration)
        : liveTime;
  const normalizedTasks = useMemo(
    () => normalizeSwimlaneTasks(tasks, Math.max(totalDuration, currentTime)),
    [tasks, totalDuration, currentTime],
  );
  const [hoveredLaneState, setHoveredLaneState] = useState<string | null>(null);
  const hoveredLaneId = hoveredLaneIdProp !== undefined ? hoveredLaneIdProp : hoveredLaneState;
  const onLaneHoverRef = useRef(onLaneHover);
  useLayoutEffect(() => {
    onLaneHoverRef.current = onLaneHover;
  });
  const [isMorphing, setIsMorphing] = useState(false);
  const laneHover = useLaneHover({
    lanes,
    tasks,
    menuItems,
    onMenuClick,
    showMenuProp,
    showFooter,
    hoveredLaneIdProp,
    onLaneHover,
    isExpanded,
    setHoveredLaneState,
    onLaneHoverRef,
    setIsMorphing,
  });
  return {
    labels,
    safeLaneHeight,
    totalDuration,
    isExpanded,
    toggleExpanded,
    currentTime,
    normalizedTasks,
    hoveredLaneId,
    isMorphing,
    laneHover,
  };
}
