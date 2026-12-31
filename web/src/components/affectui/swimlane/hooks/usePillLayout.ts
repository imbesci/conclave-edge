import { useMemo } from "react";
import { computeConnectors } from "../logic/compute-connectors";
import { useSwimlaneTimeline } from "./useSwimlaneTimeline";
import { resolveTaskEffectiveStatus } from "../logic/resolve-status";
import { clampValue } from "../logic/clamp-value";
import { computeTaskFillRatio } from "../logic/compute-task-fill-ratio";
import { LEFT_ORIGIN_PAD, MIN_TASK_WIDTH, PILL_HEIGHT } from "../swimlane-constants";
import type {
  SwimlaneTask,
  SwimlaneHandoff,
  NormalizedSwimlaneTask,
  PackedLaneLayout,
  SwimlaneCardStatus,
} from "../swimlane-types";

export const PILL_GAP = 3;
export const MIN_SQUEEZED_WIDTH = 6;
export function computeSwimlaneMetrics(
  tasks: SwimlaneTask[],
  handoffs: SwimlaneHandoff[],
  currentTime: number,
): {
  stepsCompleted: number;
  stepsTotal: number;
  handoffsCompleted: number;
  handoffsTotal: number;
} {
  const now = Number.isFinite(currentTime) ? Math.max(0, currentTime) : 0;
  const taskMap = new Map(tasks.map((t) => [t.id, t]));
  let stepsCompleted = 0;
  for (const task of tasks) {
    if (resolveTaskEffectiveStatus(task, now) === "done") stepsCompleted += 1;
  }

  let handoffsTotal = 0;
  let handoffsCompleted = 0;
  for (const h of handoffs) {
    const from = taskMap.get(h.fromTaskId);
    const target = taskMap.get(h.toTaskId);
    if (!from || !target) continue;
    handoffsTotal += 1;

    if (h.status === "done") {
      handoffsCompleted += 1;
      continue;
    }
    if (h.status === "pending") continue;
    const targetStatus = resolveTaskEffectiveStatus(target, now);
    if (targetStatus === "pending") continue;
    if (targetStatus === "active" || targetStatus === "done" || targetStatus === "error") {
      handoffsCompleted += 1;
    }
  }

  return {
    stepsCompleted,
    stepsTotal: tasks.length,
    handoffsCompleted,
    handoffsTotal,
  };
}
export function computePillRightLimits(
  tasks: NormalizedSwimlaneTask[],
  taskSubTrack: Map<string, number>,
  timeToX: (t: number) => number,
): Map<string, number> {
  const limits = new Map<string, number>();
  const byTrack = new Map<string, NormalizedSwimlaneTask[]>();
  for (const task of tasks) {
    const key = `${task.laneId}\u0000${taskSubTrack.get(task.id) ?? 0}`;
    const list = byTrack.get(key);
    if (list) list.push(task);
    else byTrack.set(key, [task]);
  }
  for (const list of byTrack.values()) {
    list.sort((a, b) => a.start - b.start || a.end - b.end);
    for (let i = 0; i < list.length - 1; i++) {
      limits.set(list[i]!.id, timeToX(list[i + 1]!.start) - PILL_GAP);
    }
  }
  return limits;
}

export function resolvePillWidth(left: number, naturalRight: number, rightLimit?: number): number {
  const width = Math.max(MIN_TASK_WIDTH, naturalRight - left);
  if (rightLimit === undefined) return width;
  return Math.max(MIN_SQUEEZED_WIDTH, Math.min(width, rightLimit - left));
}
export function chooseAutoTickInterval(pixelsPerSecond: number): number {
  const minTickPx = 88;
  const candidates = [1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 1800, 3600];
  for (const c of candidates) {
    if (c * pixelsPerSecond >= minTickPx) return c;
  }
  return Math.max(3600, Math.ceil(minTickPx / Math.max(pixelsPerSecond, 0.001)));
}
type UsePillLayoutOptions = {
  status: SwimlaneCardStatus;
  handoffs: SwimlaneHandoff[];
  progressProp: number | undefined;
  tickIntervalProp: number | undefined;
  swimlaneTimeline: ReturnType<typeof useSwimlaneTimeline>;
  viewportWidth: number;
  effectivePps: number;
  timeToX: (t: number) => number;
  canvasWidth: number;
  scrollLeft: number;
  packed: PackedLaneLayout;
};
export function usePillLayout({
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
}: UsePillLayoutOptions) {
  const { totalDuration, currentTime, normalizedTasks } = swimlaneTimeline;

  const pillBoxes = useMemo(() => {
    const limits = computePillRightLimits(normalizedTasks, packed.taskSubTrack, timeToX);
    const boxes = new Map<string, { left: number; width: number }>();
    for (const task of normalizedTasks) {
      const left = timeToX(task.start);
      boxes.set(task.id, { left, width: resolvePillWidth(left, timeToX(task.end), limits.get(task.id)) });
    }
    return boxes;
  }, [normalizedTasks, packed.taskSubTrack, timeToX]);
  const connectors = useMemo(
    () =>
      computeConnectors({
        handoffs,
        tasks: normalizedTasks,
        taskCenterY: packed.taskCenterY,
        timeToX,
        pillHeight: PILL_HEIGHT,
        taskRightX: new Map([...pillBoxes].map(([id, box]) => [id, box.left + box.width])),
      }),
    [handoffs, normalizedTasks, packed.taskCenterY, timeToX, pillBoxes],
  );
  const tickInterval = useMemo(
    () =>
      typeof tickIntervalProp === "number" && Number.isFinite(tickIntervalProp) && tickIntervalProp > 0
        ? tickIntervalProp
        : chooseAutoTickInterval(effectivePps),
    [tickIntervalProp, effectivePps],
  );
  const visibleTicks = useMemo(() => {
    const out: number[] = [];
    const safeInterval = Math.max(0.5, tickInterval);
    const minSec = Math.max(0, (scrollLeft - LEFT_ORIGIN_PAD) / effectivePps - safeInterval);
    const maxSec = Math.min(
      totalDuration + safeInterval,
      (scrollLeft + viewportWidth - LEFT_ORIGIN_PAD) / effectivePps + safeInterval,
    );
    const firstTick = Math.max(0, Math.floor(minSec / safeInterval) * safeInterval);
    const maxCount = 60;
    for (let t = firstTick, n = 0; t <= maxSec && n < maxCount; t += safeInterval, n += 1) {
      if (timeToX(t) <= canvasWidth - 10) out.push(t);
    }
    return out;
  }, [tickInterval, scrollLeft, viewportWidth, effectivePps, totalDuration, timeToX, canvasWidth]);
  const derivedMetrics = useMemo(
    () => computeSwimlaneMetrics(normalizedTasks, handoffs, currentTime),
    [normalizedTasks, handoffs, currentTime],
  );
  const resolvedProgress = useMemo(() => {
    if (typeof progressProp === "number" && Number.isFinite(progressProp)) {
      return clampValue(progressProp, 0, 100);
    }
    if (status === "done") return 100;
    if (totalDuration > 0 && currentTime > 0) {
      return clampValue((currentTime / totalDuration) * 100, 0, 100);
    }
    if (normalizedTasks.length > 0) {
      const sum = normalizedTasks.reduce((acc, t) => acc + computeTaskFillRatio(t, currentTime), 0);
      return clampValue((sum / normalizedTasks.length) * 100, 0, 100);
    }
    return 0;
  }, [progressProp, status, totalDuration, currentTime, normalizedTasks]);
  return { pillBoxes, connectors, visibleTicks, derivedMetrics, resolvedProgress };
}
