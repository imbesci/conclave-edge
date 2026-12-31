import { buildRoundedOrthoPath } from "./build-rounded-ortho-path";
import { clampValue } from "./clamp-value";
import type { NormalizedSwimlaneTask, ComputedConnector, SwimlaneHandoff } from "../swimlane-types";

type RouteStartHandoffOptions = {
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

type RouteBetweenRowsOptions = {
  out: ComputedConnector[];
  h: SwimlaneHandoff;
  toY: number;
  toStartX: number;
  key: string;
  anchorY: number;
  anchorX: number;
};

function routeBetweenRows({ out, h, toY, toStartX, key, anchorY, anchorX }: RouteBetweenRowsOptions) {
  if (toStartX >= anchorX + 4) {
    const path = buildRoundedOrthoPath(
      [
        { x: anchorX, y: anchorY },
        { x: anchorX, y: toY },
        { x: toStartX, y: toY },
      ],
      8,
    );
    out.push({ key, path, anchorX, anchorY, statusOverride: h.status });
    return {
      done: true as const,
      outcome: undefined satisfies StartHandoffRoute | undefined,
    };
  }

  const midY = (anchorY + toY) / 2;
  const entryX = toStartX - 10;
  const path = buildRoundedOrthoPath(
    [
      { x: anchorX, y: anchorY },
      { x: anchorX, y: midY },
      { x: entryX, y: midY },
      { x: entryX, y: toY },
      { x: toStartX, y: toY },
    ],
    6,
  );
  out.push({ key, path, anchorX, anchorY, statusOverride: h.status });
  return {
    done: true as const,
    outcome: undefined satisfies StartHandoffRoute | undefined,
  };
}

type RouteWithinRowOptions = {
  halfPill: number;
  out: ComputedConnector[];
  h: SwimlaneHandoff;
  fromY: number;
  toY: number;
  fromEndX: number;
  toStartX: number;
  sameRow: boolean;
  key: string;
};

function routeWithinRow({
  halfPill,
  out,
  h,
  fromY,
  toY,
  fromEndX,
  toStartX,
  sameRow,
  key,
}: RouteWithinRowOptions) {
  if (sameRow) {
    const anchorX = fromEndX;
    const anchorY = fromY;
    if (toStartX >= anchorX + 2) {
      out.push({
        key,
        path: `M ${anchorX.toFixed(2)} ${anchorY.toFixed(2)} L ${toStartX.toFixed(2)} ${toY.toFixed(2)}`,
        anchorX,
        anchorY,
        statusOverride: h.status,
      });
    } else {
      const clearY = anchorY - halfPill - 8;
      const entryX = toStartX - 10;
      const path = buildRoundedOrthoPath(
        [
          { x: anchorX, y: anchorY },
          { x: anchorX + 8, y: anchorY },
          { x: anchorX + 8, y: clearY },
          { x: entryX, y: clearY },
          { x: entryX, y: toY },
          { x: toStartX, y: toY },
        ],
        6,
      );
      out.push({ key, path, anchorX, anchorY, statusOverride: h.status });
    }
    return {
      done: true as const,
      outcome: undefined satisfies StartHandoffRoute | undefined,
    };
  }

  const anchorX = fromEndX;
  return { done: false as const, fromY, toY, toStartX, key, anchorX };
}

export function routeStartHandoff({
  taskCenterY,
  timeToX,
  halfPill,
  rightOf,
  out,
  h,
  idx,
  from,
  to,
}: RouteStartHandoffOptions) {
  if (!from || !to)
    return {
      done: true as const,
      outcome: undefined satisfies StartHandoffRoute | undefined,
    };
  const fromY = taskCenterY.get(from.id);
  const toY = taskCenterY.get(to.id);
  if (fromY === undefined || toY === undefined)
    return {
      done: true as const,
      outcome: undefined satisfies StartHandoffRoute | undefined,
    };

  const fromStartX = timeToX(from.start);
  const fromEndX = rightOf(from);
  const toStartX = timeToX(to.start);
  const sameRow = Math.abs(fromY - toY) < 1;
  const key = h.id ?? `${h.fromTaskId}->${h.toTaskId}-${idx}`;

  const mode = h.sourceAnchor ?? "auto";
  const isParallelSpawn =
    mode === "bottom" ||
    mode === "top" ||
    (mode === "auto" && !sameRow && to.start < from.end && to.start > from.start);

  if (isParallelSpawn && !sameRow) {
    const anchorOnBottom = mode === "bottom" || (mode !== "top" && toY > fromY);
    const anchorY = anchorOnBottom ? fromY + halfPill : fromY - halfPill;
    const desiredX = h.atTime != null && Number.isFinite(h.atTime) ? timeToX(h.atTime) : toStartX - 18;
    const anchorX = clampValue(
      Math.min(desiredX, toStartX - 14),
      fromStartX + 14,
      Math.max(fromStartX + 14, fromEndX - 12),
    );

    const oppositeSide = (anchorOnBottom && toY < fromY) || (!anchorOnBottom && toY > fromY);
    if (oppositeSide) {
      const clearY = anchorOnBottom ? anchorY + 10 : anchorY - 10;
      const detourX = Math.min(fromStartX - 12, toStartX - 12);
      const path = buildRoundedOrthoPath(
        [
          { x: anchorX, y: anchorY },
          { x: anchorX, y: clearY },
          { x: detourX, y: clearY },
          { x: detourX, y: toY },
          { x: toStartX, y: toY },
        ],
        7,
      );
      out.push({ key, path, anchorX, anchorY, statusOverride: h.status });
      return {
        done: true as const,
        outcome: undefined satisfies StartHandoffRoute | undefined,
      };
    }

    return routeBetweenRows({ out, h, toY, toStartX, key, anchorY, anchorX });
  }

  return routeWithinRow({ halfPill, out, h, fromY, toY, fromEndX, toStartX, sameRow, key });
}

export type StartHandoffRoute = {
  toY: number;
  toStartX: number;
  key: string;
  anchorX: number;
  anchorY: number;
};
