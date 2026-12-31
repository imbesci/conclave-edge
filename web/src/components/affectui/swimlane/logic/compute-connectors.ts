import { routeStartHandoff } from "./route-start-handoff";
import { PILL_HEIGHT, MIN_TASK_WIDTH } from "../swimlane-constants";
import { buildRoundedOrthoPath } from "./build-rounded-ortho-path";
import { clampValue } from "./clamp-value";
import type { NormalizedSwimlaneTask, ComputedConnector, SwimlaneHandoff } from "../swimlane-types";

export type RouteConnectorOptions = {
  taskCenterY: Map<string, number>;
  timeToX: (t: number) => number;
  halfPill: number;
  rightOf: (t: NormalizedSwimlaneTask) => number;
  out: ComputedConnector[];
  h: SwimlaneHandoff;
  idx: number;
  from: NormalizedSwimlaneTask | undefined;
  to: NormalizedSwimlaneTask | undefined;
};
function routeConnector({
  taskCenterY,
  timeToX,
  halfPill,
  rightOf,
  out,
  h,
  idx,
  from,
  to,
}: RouteConnectorOptions) {
  const routeStartHandoffResult = routeStartHandoff({
    taskCenterY,
    timeToX,
    halfPill,
    rightOf,
    out,
    h,
    idx,
    from,
    to,
  });
  if (routeStartHandoffResult.done) return routeStartHandoffResult.outcome;
  const { fromY, toY, toStartX, key, anchorX } = routeStartHandoffResult;
  const anchorY = fromY;

  if (h.targetAnchor === "edge") {
    const lo = toStartX + 12;
    const hi = Math.max(lo, rightOf(to!) - 12);
    const entryX = clampValue(anchorX + 12, lo, hi);
    const entryY = toY < fromY ? toY + halfPill : toY - halfPill;
    if (entryX >= anchorX + 4) {
      const path = buildRoundedOrthoPath(
        [
          { x: anchorX, y: anchorY },
          { x: entryX, y: anchorY },
          { x: entryX, y: entryY },
        ],
        8,
      );
      out.push({ key, path, anchorX, anchorY, statusOverride: h.status });
      return undefined;
    }
    if (rightOf(to!) >= anchorX - 2) {
      const outX = anchorX + 8;
      const midY = entryY + (toY < fromY ? 6 : -6);
      const path = buildRoundedOrthoPath(
        [
          { x: anchorX, y: anchorY },
          { x: outX, y: anchorY },
          { x: outX, y: midY },
          { x: entryX, y: midY },
          { x: entryX, y: entryY },
        ],
        5,
      );
      out.push({ key, path, anchorX, anchorY, statusOverride: h.status });
      return undefined;
    }
  }

  if (toStartX < anchorX + 6) {
    const midY = (anchorY + toY) / 2;
    const outX = anchorX + 10;
    const entryX = toStartX - 10;
    const path = buildRoundedOrthoPath(
      [
        { x: anchorX, y: anchorY },
        { x: outX, y: anchorY },
        { x: outX, y: midY },
        { x: entryX, y: midY },
        { x: entryX, y: toY },
        { x: toStartX, y: toY },
      ],
      6,
    );
    out.push({ key, path, anchorX, anchorY, statusOverride: h.status });
    return undefined;
  }
  return { toY, toStartX, key, anchorX, anchorY };
}

export function computeConnectors({
  handoffs,
  tasks,
  taskCenterY,
  timeToX,
  pillHeight = PILL_HEIGHT,
  taskRightX,
}: {
  handoffs: SwimlaneHandoff[];
  tasks: NormalizedSwimlaneTask[];
  taskCenterY: Map<string, number>;
  timeToX: (t: number) => number;
  pillHeight?: number;
  taskRightX?: Map<string, number>;
}): ComputedConnector[] {
  const taskMap = new Map(tasks.map((t) => [t.id, t]));
  const halfPill = pillHeight / 2;
  const rightOf = (t: NormalizedSwimlaneTask) =>
    taskRightX?.get(t.id) ?? Math.max(timeToX(t.start) + MIN_TASK_WIDTH, timeToX(t.end));

  const incomingEndHandoffs = new Map<string, SwimlaneHandoff[]>();
  for (const h of handoffs) {
    const from = taskMap.get(h.fromTaskId);
    const to = taskMap.get(h.toTaskId);
    if (!from || !to) continue;
    const fromY = taskCenterY.get(from.id);
    const toY = taskCenterY.get(to.id);
    if (fromY === undefined || toY === undefined) continue;
    const sameRow = Math.abs(fromY - toY) < 1;
    const isMidTask =
      h.sourceAnchor === "bottom" ||
      h.sourceAnchor === "top" ||
      ((h.sourceAnchor ?? "auto") === "auto" && !sameRow && to.start < from.end && to.start > from.start);
    if (!isMidTask && !sameRow && to.start >= from.end - 0.05) {
      const list = incomingEndHandoffs.get(to.id) ?? [];
      list.push(h);
      incomingEndHandoffs.set(to.id, list);
    }
  }

  const out: ComputedConnector[] = [];

  handoffs.forEach((h, idx) => {
    const from = taskMap.get(h.fromTaskId);
    const to = taskMap.get(h.toTaskId);
    const routeConnectorResult = routeConnector({
      taskCenterY,
      timeToX,
      halfPill,
      rightOf,
      out,
      h,
      idx,
      from,
      to,
    });
    if (!routeConnectorResult) return;
    const { toY, toStartX, key, anchorX, anchorY } = routeConnectorResult;

    const siblings = incomingEndHandoffs.get(to!.id) ?? [h];
    let trunkX: number;
    if (siblings.length > 1) {
      const maxFromEnd = Math.max(...siblings.map((s) => rightOf(taskMap.get(s.fromTaskId)!)));
      const gap = toStartX - maxFromEnd;
      trunkX =
        gap > 16
          ? toStartX - Math.min(20, gap * 0.45)
          : clampValue(maxFromEnd + gap * 0.5, anchorX + 4, toStartX - 4);
    } else {
      const gap = toStartX - anchorX;
      trunkX = anchorX + gap * 0.48;
    }

    const path = buildRoundedOrthoPath(
      [
        { x: anchorX, y: anchorY },
        { x: trunkX, y: anchorY },
        { x: trunkX, y: toY },
        { x: toStartX, y: toY },
      ],
      8,
    );

    out.push({ key, path, anchorX, anchorY, statusOverride: h.status });
  });

  return out;
}
