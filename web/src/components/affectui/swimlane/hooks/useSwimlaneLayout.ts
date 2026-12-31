import { useMemo, useCallback } from "react";
import { packLaneSubTracks } from "../logic/pack-lane-sub-tracks";
import { resolveTaskEffectiveStatus } from "../logic/resolve-status";
import type {
  SwimlaneAgent,
  SwimlaneCardStatus,
  SwimlaneCardVariant,
  SwimlaneDefaultMetricId,
  SwimlaneHandoff,
  SwimlaneMetric,
  SwimlanePriorityConfig,
  SwimlaneTask,
} from "../swimlane-types";
import { useCardPresentation } from "./useCardPresentation";
import { usePillLayout } from "./usePillLayout";
import { useSwimlaneTimeline } from "./useSwimlaneTimeline";

export function resolveActiveLaneId(
  lanes: SwimlaneAgent[],
  tasks: SwimlaneTask[],
  currentTime: number,
  explicitActiveLaneId?: string,
): string | undefined {
  const laneIds = new Set(lanes.map((l) => l.id));
  if (explicitActiveLaneId && laneIds.has(explicitActiveLaneId)) {
    return explicitActiveLaneId;
  }
  const explicitActive = lanes.find((l) => l.status === "active");
  if (explicitActive) return explicitActive.id;

  const validTasks = tasks.filter((t) => laneIds.has(t.laneId));
  const now = Number.isFinite(currentTime) ? Math.max(0, currentTime) : 0;

  const activeTasks = validTasks
    .filter((t) => resolveTaskEffectiveStatus(t, now) === "active")
    .sort((a, b) => (Number.isFinite(b.start) ? b.start : 0) - (Number.isFinite(a.start) ? a.start : 0));
  if (activeTasks.length > 0) return activeTasks[0]!.laneId;

  const doneTasks = validTasks
    .filter((t) => resolveTaskEffectiveStatus(t, now) === "done")
    .sort((a, b) => (Number.isFinite(b.end) ? b.end : 0) - (Number.isFinite(a.end) ? a.end : 0));
  if (doneTasks.length > 0) return doneTasks[0]!.laneId;

  return lanes[0]?.id;
}
type UseSwimlaneLayoutOptions = {
  status: SwimlaneCardStatus;
  lanes: SwimlaneAgent[];
  handoffs: SwimlaneHandoff[];
  progressProp: number | undefined;
  activeLaneIdProp: string | undefined;
  maxCompactAvatars: number;
  tickIntervalProp: number | undefined;
  priority: SwimlanePriorityConfig | undefined;
  runtimeSecondsProp: number | undefined;
  formatRuntime: (seconds: number) => string;
  handoffsMetric: string | { completed: number; total: number } | undefined;
  stepsMetric: string | { completed: number; total: number } | undefined;
  metrics: SwimlaneMetric[] | undefined;
  hiddenMetrics: readonly SwimlaneDefaultMetricId[] | undefined;
  variant: SwimlaneCardVariant;
  reducedMotion: boolean;
  swimlaneTimeline: ReturnType<typeof useSwimlaneTimeline>;
  viewportWidth: number;
  effectivePps: number;
  timeToX: (t: number) => number;
  canvasWidth: number;
  scrollLeft: number;
};

export function useSwimlaneLayout({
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
}: UseSwimlaneLayoutOptions) {
  const { labels, safeLaneHeight, currentTime, normalizedTasks } = swimlaneTimeline;

  const packed = useMemo(
    () => packLaneSubTracks(lanes, normalizedTasks, safeLaneHeight, effectivePps),
    [lanes, normalizedTasks, safeLaneHeight, effectivePps],
  );
  const laneIndexMap = useMemo(() => new Map(lanes.map((l, i) => [l.id, i])), [lanes]);
  const pillLayout = usePillLayout({
    status,
    handoffs,
    progressProp,
    tickIntervalProp,
    swimlaneTimeline,
    viewportWidth,
    effectivePps,
    timeToX,
    canvasWidth,
    scrollLeft,
    packed,
  });
  const { visibleTicks, derivedMetrics, resolvedProgress } = pillLayout;
  const activeLaneId = useMemo(
    () => resolveActiveLaneId(lanes, normalizedTasks, currentTime, activeLaneIdProp),
    [lanes, normalizedTasks, currentTime, activeLaneIdProp],
  );
  const activeLaneIndex = Math.max(
    0,
    lanes.findIndex((l) => l.id === activeLaneId),
  );
  const activeLane = lanes[activeLaneIndex] ?? lanes[0];
  const resolvedRuntimeSec =
    typeof runtimeSecondsProp === "number" && Number.isFinite(runtimeSecondsProp)
      ? Math.max(0, Math.floor(runtimeSecondsProp))
      : Math.max(0, Math.floor(currentTime));
  const runtimeLabel = formatRuntime(resolvedRuntimeSec);
  const isLaneActive = useCallback(
    (lane: SwimlaneAgent): boolean => {
      if (lane.status) return lane.status === "active";
      if (status !== "running") return false;
      return normalizedTasks.some(
        (t) => t.laneId === lane.id && resolveTaskEffectiveStatus(t, currentTime) === "active",
      );
    },
    [status, normalizedTasks, currentTime],
  );
  const cardPresentation = useCardPresentation({
    status,
    lanes,
    maxCompactAvatars,
    priority,
    handoffsMetric,
    stepsMetric,
    metrics,
    hiddenMetrics,
    variant,
    reducedMotion,
    labels,
    derivedMetrics,
    runtimeLabel,
  });
  return {
    packed,
    laneIndexMap,
    pillLayout,
    visibleTicks,
    resolvedProgress,
    activeLaneId,
    activeLaneIndex,
    activeLane,
    runtimeLabel,
    isLaneActive,
    cardPresentation,
  };
}
