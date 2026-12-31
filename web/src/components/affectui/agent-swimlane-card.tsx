import * as Popover from "@radix-ui/react-popover";
import {
  BarChart3,
  BookOpen,
  Database,
  FileCode2,
  FileSpreadsheet,
  FileText,
  Folder,
  Globe,
  Landmark,
  Layers,
  MessageSquare,
  MoreHorizontal,
  Sparkles,
  Terminal,
} from "lucide-react";
import { AnimatePresence, LayoutGroup, motion, useReducedMotion } from "motion/react";
import {
  type JSX,
  type Dispatch,
  type RefObject,
  type SetStateAction,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type MouseEvent,
  type PointerEvent,
  type ReactNode,
} from "react";
import { cn } from "@/lib/utils";
import "./agent-swimlane-card.css";

export type SwimlaneTone = "blue" | "purple" | "emerald" | "amber" | "rose" | "cyan" | "indigo" | "slate";

export type AgentGlyphPreset =
  "plus" | "bridge" | "funnel" | "diamond" | "corners" | "grid" | "bars" | "spark";

export type SwimlaneAgentStatus = "idle" | "active" | "done" | "error";

export type SwimlaneAgent = {
  id: string;
  name: string;
  role?: string;
  parentId?: string;
  tone?: SwimlaneTone;
  glyph?: AgentGlyphPreset | readonly boolean[] | ReactNode;
  status?: SwimlaneAgentStatus;
};

export type SwimlaneTaskStatus = "pending" | "active" | "done" | "error" | "paused";

export type SwimlaneTask = {
  id: string;
  laneId: string;
  label: string;
  start: number;
  end: number;
  status?: SwimlaneTaskStatus;
  progress?: number;
  tone?: SwimlaneTone;
  icon?: ReactNode;
  source?: string;
  meta?: string;
};

export type SwimlaneHandoffAnchor = "auto" | "end" | "bottom" | "top";
export type SwimlaneHandoffTargetAnchor = "start" | "edge";

export type SwimlaneHandoff = {
  id?: string;
  fromTaskId: string;
  toTaskId: string;
  sourceAnchor?: SwimlaneHandoffAnchor;
  atTime?: number;
  targetAnchor?: SwimlaneHandoffTargetAnchor;
  status?: "pending" | "active" | "done" | "error";
};

export type SwimlanePriorityLevel = "urgent" | "high" | "medium" | "low" | "none";

export type SwimlanePriorityConfig =
  | SwimlanePriorityLevel
  | {
      label: string;
      level?: 0 | 1 | 2 | 3 | 4;
      tone?: SwimlaneTone;
    };

export type SwimlaneMetric = {
  id: string;
  label: string;
  value: ReactNode;
  icon?: ReactNode;
  tone?: SwimlaneTone;
  isRuntime?: boolean;
};

export type SwimlaneDefaultMetricId = "priority" | "handoffs" | "runtime" | "steps";

export type SwimlaneMenuItem = {
  id: string;
  label: string;
  icon?: ReactNode;
  danger?: boolean;
  disabled?: boolean;
  onSelect: () => void;
};

export type SwimlaneLabels = {
  priority: string;
  runtime: string;
  handoffs: string;
  steps: string;
  optionsButton: string;
  timelineScrubber: string;
  jumpToLive: string;
  lanesGroup: string;
  participantsGroup: (count: number) => string;
  progressLabel: (title: string) => string;
  statusSuffix: Record<SwimlaneTaskStatus, string>;
};

export type SwimlaneCardVariant = "elevated" | "flat" | "subtle";
export type SwimlaneCardStatus = "idle" | "running" | "paused" | "done" | "error";
export type SwimlaneProgressVariant = "spectrum" | "accent" | "tone";

export type AgentSwimlaneCardProps = {
  title: string;
  subtitle?: string;
  icon?: ReactNode;
  iconTone?: SwimlaneTone;
  status?: SwimlaneCardStatus;
  lanes: SwimlaneAgent[];
  tasks: SwimlaneTask[];
  handoffs?: SwimlaneHandoff[];
  currentTime?: number;
  totalDuration?: number;
  startedAt?: number | string;
  live?: boolean;
  playbackRate?: number;
  loop?: boolean;
  loopStart?: number;
  progress?: number;
  progressVariant?: SwimlaneProgressVariant;
  showProgress?: boolean;
  showPercentage?: boolean;
  showStatusBadge?: boolean;
  menuItems?: SwimlaneMenuItem[];
  onMenuClick?: () => void;
  showMenu?: boolean;
  headerActions?: ReactNode;
  collapsible?: boolean;
  defaultExpanded?: boolean;
  expanded?: boolean;
  onExpandedChange?: (expanded: boolean) => void;
  activeLaneId?: string;
  maxCompactAvatars?: number;
  maxVisibleLanes?: number;
  pixelsPerSecond?: number;
  fitToWidth?: boolean;
  tickInterval?: number;
  formatTick?: (seconds: number) => string;
  showPlayhead?: boolean;
  autoFollowPlayhead?: boolean;
  interactiveTimeline?: boolean;
  scrubbable?: boolean;
  onSeek?: (seconds: number) => void;
  laneHeight?: number;
  priority?: SwimlanePriorityConfig;
  runtimeSeconds?: number;
  formatRuntime?: (seconds: number) => string;
  handoffsMetric?: { completed: number; total: number } | string;
  stepsMetric?: { completed: number; total: number } | string;
  metrics?: SwimlaneMetric[];
  hiddenMetrics?: readonly SwimlaneDefaultMetricId[];
  showFooter?: boolean;
  footer?: ReactNode;
  renderSource?: (source: string, state: { muted: boolean }) => ReactNode;
  labels?: Partial<SwimlaneLabels>;
  variant?: SwimlaneCardVariant;
  theme?: "auto" | "light" | "dark";
  hoveredLaneId?: string | null;
  onTaskClick?: (task: SwimlaneTask) => void;
  onTaskHover?: (task: SwimlaneTask | null) => void;
  onLaneClick?: (lane: SwimlaneAgent) => void;
  onLaneHover?: (lane: SwimlaneAgent | null) => void;
  className?: string;
};

const EMPTY_HANDOFFS: SwimlaneHandoff[] = [];

export const MIN_TASK_WIDTH = 28;
const AXIS_HEIGHT = 26;
const PILL_HEIGHT = 32;
const LEFT_ORIGIN_PAD = 26;
const RIGHT_END_PAD = 64;
const SUBTRACK_STEP = 38;
const PILL_GAP = 3;
const MIN_SQUEEZED_WIDTH = 6;
const LABEL_CHAR_WIDTH = 7.2;
const MIN_LABEL_ROOM = 34;
const OPEN_FILL_MAX = 0.999;
const DRAG_PAN_THRESHOLD = 4;
export const SWIMLANE_CHROME_WIDTH = 2 * 18 + 36;
export const SWIMLANE_FIT_INSET = LEFT_ORIGIN_PAD + 24;

const DEFAULT_LABELS: SwimlaneLabels = {
  priority: "Priority",
  runtime: "Runtime",
  handoffs: "Handoffs",
  steps: "Steps",
  optionsButton: "Workflow options",
  timelineScrubber: "Timeline playhead",
  jumpToLive: "Live",
  lanesGroup: "Swimlanes",
  participantsGroup: (count) => `${count} participating lanes`,
  progressLabel: (title) => `${title} progress`,
  statusSuffix: {
    pending: "pending",
    active: "in progress",
    done: "completed",
    error: "failed",
    paused: "paused",
  },
};

const DEFAULT_TONE_ORDER: SwimlaneTone[] = [
  "blue",
  "purple",
  "emerald",
  "amber",
  "cyan",
  "rose",
  "indigo",
  "slate",
];

const DEFAULT_GLYPH_ORDER: AgentGlyphPreset[] = [
  "plus",
  "bridge",
  "funnel",
  "diamond",
  "corners",
  "spark",
  "bars",
  "grid",
];

export const AGENT_GLYPH_MATRICES: Record<AgentGlyphPreset, readonly boolean[]> = {
  plus: [false, true, false, true, true, true, false, true, false],
  bridge: [true, true, true, false, true, false, true, false, true],
  funnel: [true, true, true, true, true, true, false, true, false],
  diamond: [false, true, false, true, false, true, false, true, false],
  corners: [true, false, true, false, true, false, true, false, true],
  grid: [true, true, true, true, true, true, true, true, true],
  bars: [true, false, true, true, true, true, true, false, true],
  spark: [false, true, true, true, true, false, true, false, true],
};

function isAgentGlyphPreset(value: unknown): value is AgentGlyphPreset {
  return typeof value === "string" && Object.hasOwn(AGENT_GLYPH_MATRICES, value);
}

const PRIORITY_DEFAULTS: Record<
  SwimlanePriorityLevel,
  { label: string; level: 0 | 1 | 2 | 3 | 4; tone: SwimlaneTone }
> = {
  urgent: { label: "Urgent", level: 4, tone: "rose" },
  high: { label: "High", level: 3, tone: "amber" },
  medium: { label: "Medium", level: 2, tone: "amber" },
  low: { label: "Low", level: 1, tone: "blue" },
  none: { label: "None", level: 0, tone: "slate" },
};

const MORPH_SPRING = {
  type: "spring" as const,
  stiffness: 350,
  damping: 33,
  mass: 0.88,
};

function clampValue(val: number, min: number, max: number): number {
  if (!Number.isFinite(val)) return min;
  return Math.min(max, Math.max(min, val));
}

function parseTimestampMs(val?: number | string): number | null {
  if (typeof val === "number" && Number.isFinite(val)) return val;
  if (typeof val === "string") {
    const parsed = Date.parse(val);
    if (Number.isFinite(parsed)) return parsed;
  }
  return null;
}

export function formatSwimlaneTick(seconds: number): string {
  const s = Number.isFinite(seconds) ? Math.max(0, Math.round(seconds)) : 0;
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${m}:${String(rem).padStart(2, "0")}`;
}

export function formatSwimlaneRuntime(seconds: number): string {
  const s = Number.isFinite(seconds) ? Math.max(0, Math.floor(seconds)) : 0;
  if (s < 60) return `${s} s`;
  const m = Math.floor(s / 60);
  const rem = s % 60;
  if (m < 60) return `${m}m ${String(rem).padStart(2, "0")}s`;
  const h = Math.floor(m / 60);
  return `${h}h ${String(m % 60).padStart(2, "0")}m`;
}

export function resolveLaneTone(lane: SwimlaneAgent, index: number): SwimlaneTone {
  return lane.tone ?? DEFAULT_TONE_ORDER[index % DEFAULT_TONE_ORDER.length]!;
}

export type NormalizedSwimlaneTask = Omit<SwimlaneTask, "start" | "end"> & {
  start: number;
  end: number;
  openEnded: boolean;
};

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

export function computeTaskFillRatio(
  task: Pick<SwimlaneTask, "start" | "end" | "status" | "progress"> & { openEnded?: boolean },
  currentTime: number,
): number {
  if (typeof task.progress === "number" && Number.isFinite(task.progress)) {
    return clampValue(task.progress, 0, 1);
  }
  if (task.status === "done") return 1;
  if (task.status === "pending") return 0;
  const start = Number.isFinite(task.start) ? Math.max(0, task.start) : 0;
  const now = Number.isFinite(currentTime) ? Math.max(0, currentTime) : 0;
  if (task.end === Infinity) {
    return now <= start ? 0 : 0.65;
  }
  if (task.openEnded) {
    if (now <= start) return 0;
    const horizon = Number.isFinite(task.end) ? Math.max(start, task.end) : start;
    if (horizon <= start) return 0.65;
    return clampValue((now - start) / (horizon - start), 0, OPEN_FILL_MAX);
  }
  const end = Number.isFinite(task.end) ? Math.max(start, task.end) : start;
  const dur = end - start;
  if (dur <= 0) return now >= start ? 1 : 0;
  return clampValue((now - start) / dur, 0, 1);
}

export function resolveTaskEffectiveStatus(
  task: Pick<SwimlaneTask, "start" | "end" | "status" | "progress"> & { openEnded?: boolean },
  currentTime: number,
): SwimlaneTaskStatus {
  if (task.status) return task.status;
  const fill = computeTaskFillRatio(task, currentTime);
  if (fill <= 0) return "pending";
  if (fill >= 1) return "done";
  return "active";
}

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

export type PackedLaneLayout = {
  taskSubTrack: Map<string, number>;
  laneTrackCount: Map<string, number>;
  laneTops: number[];
  laneHeights: number[];
  laneIconCenters: number[];
  taskCenterY: Map<string, number>;
  totalLanesHeight: number;
};

export function packLaneSubTracks(
  lanes: SwimlaneAgent[],
  tasks: NormalizedSwimlaneTask[],
  baseLaneHeight: number,
  _effectivePps?: number,
): PackedLaneLayout {
  const taskSubTrack = new Map<string, number>();
  const laneTrackCount = new Map<string, number>();
  const laneTops: number[] = [];
  const laneHeights: number[] = [];
  const laneIconCenters: number[] = [];
  const taskCenterY = new Map<string, number>();

  let yCursor = 0;
  for (const lane of lanes) {
    const laneTasks = tasks
      .filter((t) => t.laneId === lane.id)
      .sort((a, b) => a.start - b.start || a.end - b.end);

    const trackEnds: number[] = [];
    for (const task of laneTasks) {
      let placed = -1;
      for (let i = 0; i < trackEnds.length; i++) {
        if (task.start >= trackEnds[i]! - 0.05) {
          placed = i;
          trackEnds[i] = task.end;
          break;
        }
      }
      if (placed === -1) {
        placed = trackEnds.length;
        trackEnds.push(task.end);
      }
      taskSubTrack.set(task.id, placed);
    }

    const count = Math.max(1, trackEnds.length);
    laneTrackCount.set(lane.id, count);
    const height = count === 1 ? baseLaneHeight : baseLaneHeight + (count - 1) * SUBTRACK_STEP;

    laneTops.push(yCursor);
    laneHeights.push(height);
    laneIconCenters.push(yCursor + height / 2);

    for (const task of laneTasks) {
      const subIdx = taskSubTrack.get(task.id) ?? 0;
      const center =
        count === 1 ? yCursor + height / 2 : yCursor + baseLaneHeight / 2 + subIdx * SUBTRACK_STEP;
      taskCenterY.set(task.id, center);
    }

    yCursor += height;
  }

  return {
    taskSubTrack,
    laneTrackCount,
    laneTops,
    laneHeights,
    laneIconCenters,
    taskCenterY,
    totalLanesHeight: Math.max(baseLaneHeight, yCursor),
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

function chooseAutoTickInterval(pixelsPerSecond: number): number {
  const minTickPx = 88;
  const candidates = [1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 1800, 3600];
  for (const c of candidates) {
    if (c * pixelsPerSecond >= minTickPx) return c;
  }
  return Math.max(3600, Math.ceil(minTickPx / Math.max(pixelsPerSecond, 0.001)));
}

export type ComputedConnector = {
  key: string;
  path: string;
  anchorX: number;
  anchorY: number;
  statusOverride?: "pending" | "active" | "done" | "error";
};

function buildRoundedOrthoPath(points: Array<{ x: number; y: number }>, maxRadius = 8): string {
  if (points.length < 2) return "";
  const pts: Array<{ x: number; y: number }> = [points[0]!];
  for (let i = 1; i < points.length; i++) {
    const prev = pts[pts.length - 1]!;
    const cur = points[i]!;
    if (Math.hypot(cur.x - prev.x, cur.y - prev.y) > 0.5) pts.push(cur);
  }
  if (pts.length < 2) return "";

  let d = `M ${pts[0]!.x.toFixed(2)} ${pts[0]!.y.toFixed(2)}`;
  for (let i = 1; i < pts.length - 1; i++) {
    const prev = pts[i - 1]!;
    const cur = pts[i]!;
    const next = pts[i + 1]!;
    const v1x = cur.x - prev.x;
    const v1y = cur.y - prev.y;
    const v2x = next.x - cur.x;
    const v2y = next.y - cur.y;
    const len1 = Math.hypot(v1x, v1y);
    const len2 = Math.hypot(v2x, v2y);
    const r = Math.min(maxRadius, len1 * 0.48, len2 * 0.48);
    if (r < 0.5) {
      d += ` L ${cur.x.toFixed(2)} ${cur.y.toFixed(2)}`;
      continue;
    }
    const p1x = cur.x - (v1x / len1) * r;
    const p1y = cur.y - (v1y / len1) * r;
    const p2x = cur.x + (v2x / len2) * r;
    const p2y = cur.y + (v2y / len2) * r;
    d += ` L ${p1x.toFixed(2)} ${p1y.toFixed(2)} Q ${cur.x.toFixed(2)} ${cur.y.toFixed(2)} ${p2x.toFixed(2)} ${p2y.toFixed(2)}`;
  }
  const last = pts[pts.length - 1]!;
  d += ` L ${last.x.toFixed(2)} ${last.y.toFixed(2)}`;
  return d;
}

type RouteConnectorOptions = {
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

function routeStartHandoff({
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
      outcome: undefined satisfies
        { toY: number; toStartX: number; key: string; anchorX: number; anchorY: number } | undefined,
    };
  const fromY = taskCenterY.get(from.id);
  const toY = taskCenterY.get(to.id);
  if (fromY === undefined || toY === undefined)
    return {
      done: true as const,
      outcome: undefined satisfies
        { toY: number; toStartX: number; key: string; anchorX: number; anchorY: number } | undefined,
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
        outcome: undefined satisfies
          { toY: number; toStartX: number; key: string; anchorX: number; anchorY: number } | undefined,
      };
    }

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
        outcome: undefined satisfies
          { toY: number; toStartX: number; key: string; anchorX: number; anchorY: number } | undefined,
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
      outcome: undefined satisfies
        { toY: number; toStartX: number; key: string; anchorX: number; anchorY: number } | undefined,
    };
  }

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
      outcome: undefined satisfies
        { toY: number; toStartX: number; key: string; anchorX: number; anchorY: number } | undefined,
    };
  }

  const anchorX = fromEndX;
  return { done: false as const, fromY, toY, toStartX, key, anchorX };
}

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

const GLYPH_DELAYS = [0.0, 0.14, 0.28, 0.12, 0.24, 0.38, 0.24, 0.36, 0.5];

export function AgentMatrixGlyph({
  pattern = "plus",
  color,
  size = 15,
  active = false,
  className,
}: {
  pattern?: AgentGlyphPreset | readonly boolean[];
  color?: string;
  size?: number;
  active?: boolean;
  className?: string;
}) {
  const cells =
    typeof pattern === "string" ? (AGENT_GLYPH_MATRICES[pattern] ?? AGENT_GLYPH_MATRICES.plus) : pattern;

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 15 15"
      fill="none"
      aria-hidden="true"
      className={cn("shrink-0", className)}
      style={color ? { color } : undefined}
    >
      {cells.slice(0, 9).map((on, idx) => {
        if (!on) return null;
        const col = idx % 3;
        const row = Math.floor(idx / 3);
        const x = 0.75 + col * 5.0;
        const y = 0.75 + row * 5.0;
        return (
          <rect
            key={idx}
            x={x}
            y={y}
            width="3.4"
            height="3.4"
            rx="0.95"
            fill="currentColor"
            className={active ? "ui-asc-glyph-cell" : undefined}
            style={active ? { animationDelay: `${GLYPH_DELAYS[idx]}s` } : undefined}
          />
        );
      })}
    </svg>
  );
}

export function SwimlaneHexEmblem({ size = 16, className }: { size?: number; className?: string }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 20 20"
      fill="none"
      aria-hidden="true"
      className={cn("shrink-0", className)}
    >
      <path
        fillRule="evenodd"
        clipRule="evenodd"
        d="M9.15 2.08a1.7 1.7 0 0 1 1.7 0l5.45 3.15c.53.3.85.86.85 1.47v6.3c0 .61-.32 1.17-.85 1.47l-5.45 3.15a1.7 1.7 0 0 1-1.7 0L3.7 14.47a1.7 1.7 0 0 1-.85-1.47V6.7c0-.61.32-1.17.85-1.47l5.45-3.15ZM10 7.45a2.55 2.55 0 1 0 0 5.1 2.55 2.55 0 0 0 0-5.1Z"
        fill="currentColor"
      />
    </svg>
  );
}

export function PriorityBarsIcon({
  level = 4,
  color,
  size = 15,
  className,
}: {
  level?: 0 | 1 | 2 | 3 | 4;
  color?: string;
  size?: number;
  className?: string;
}) {
  const heights = [4.2, 6.8, 9.6, 12.6];
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 16 16"
      fill="none"
      aria-hidden="true"
      className={cn("shrink-0", className)}
      style={color ? { color } : undefined}
    >
      {heights.map((h, i) => (
        <rect
          key={i}
          x={1.5 + i * 3.55}
          y={14.5 - h}
          width="2.35"
          height={h}
          rx="0.9"
          fill="currentColor"
          opacity={i < level ? 1 : 0.22}
        />
      ))}
    </svg>
  );
}

export function RuntimeClockIcon({ size = 16, className }: { size?: number; className?: string }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={cn("shrink-0", className)}
      style={{ color: "var(--asc-clock-ink)" }}
    >
      <circle cx="8" cy="8" r="6.25" />
      <path d="M8 4.75V8.2L10.35 9.6" />
    </svg>
  );
}

export function HandoffsIcon({ size = 15, className }: { size?: number; className?: string }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.45"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={cn("shrink-0", className)}
    >
      <path d="M3 5.5h9.5" />
      <path d="M9.75 3L12.5 5.5 9.75 8" />
      <path d="M13 10.5H3.5" />
      <path d="M6.25 8L3.5 10.5 6.25 13" />
    </svg>
  );
}

export function StepsChecklistIcon({ size = 15, className }: { size?: number; className?: string }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.45"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={cn("shrink-0", className)}
    >
      <path d="M2.25 5.25l1.35 1.35 2.4-2.6" />
      <path d="M8.25 5.25h5.5" />
      <path d="M2.25 10.75l1.35 1.35 2.4-2.6" />
      <path d="M8.25 10.75h5.5" />
    </svg>
  );
}

function DefaultTaskSourceGlyph({ source, muted }: { source: string; muted: boolean }) {
  const key = source.trim().toLowerCase();

  if (key === "github") {
    return (
      <svg
        width="15"
        height="15"
        viewBox="0 0 24 24"
        fill="currentColor"
        aria-hidden="true"
        className="shrink-0"
        style={{
          color: muted ? "var(--asc-pill-pending-ink)" : "var(--asc-brand-ink)",
          opacity: muted ? 0.65 : 1,
        }}
      >
        <path d="M12 .5C5.65.5.5 5.65.5 12c0 5.08 3.29 9.39 7.86 10.91.58.11.79-.25.79-.56 0-.28-.01-1.02-.02-2-3.2.69-3.88-1.54-3.88-1.54-.52-1.33-1.28-1.68-1.28-1.68-1.05-.72.08-.7.08-.7 1.16.08 1.77 1.19 1.77 1.19 1.03 1.76 2.7 1.25 3.36.96.1-.75.4-1.26.73-1.55-2.55-.29-5.24-1.28-5.24-5.68 0-1.25.45-2.28 1.18-3.08-.12-.29-.51-1.46.11-3.05 0 0 .97-.31 3.17 1.18a10.9 10.9 0 0 1 5.76 0c2.2-1.49 3.17-1.18 3.17-1.18.62 1.59.23 2.76.11 3.05.74.8 1.18 1.83 1.18 3.08 0 4.41-2.69 5.39-5.26 5.67.41.36.78 1.07.78 2.15 0 1.55-.01 2.8-.01 3.18 0 .31.21.68.8.56A11.51 11.51 0 0 0 23.5 12C23.5 5.65 18.35.5 12 .5Z" />
      </svg>
    );
  }

  if (key === "figma") {
    return (
      <svg
        width="14"
        height="14"
        viewBox="0 0 38 57"
        fill="none"
        aria-hidden="true"
        className="shrink-0"
        style={muted ? { filter: "grayscale(1)", opacity: 0.48 } : undefined}
      >
        <path d="M19 28.5A9.5 9.5 0 1 1 28.5 19 9.5 9.5 0 0 1 19 28.5Z" fill="#1ABCFE" />
        <path d="M9.5 47.5A9.5 9.5 0 0 1 19 38v9.5a9.5 9.5 0 0 1-9.5 0Z" fill="#0ACF83" />
        <path d="M19 0v19h9.5a9.5 9.5 0 1 0 0-19H19Z" fill="#FF7262" />
        <path d="M0 9.5A9.5 9.5 0 0 0 9.5 19H19V0H9.5A9.5 9.5 0 0 0 0 9.5Z" fill="#F24E1E" />
        <path d="M0 28.5A9.5 9.5 0 0 0 9.5 38H19V19H9.5A9.5 9.5 0 0 0 0 28.5Z" fill="#A259FF" />
      </svg>
    );
  }

  if (key === "vercel") {
    return (
      <svg
        width="12"
        height="12"
        viewBox="0 0 16 16"
        fill="currentColor"
        aria-hidden="true"
        className="shrink-0"
        style={{
          color: muted ? "var(--asc-pill-pending-ink)" : "var(--asc-brand-ink)",
          opacity: muted ? 0.7 : 1,
        }}
      >
        <path d="M8 2.1L14.6 13.5H1.4L8 2.1Z" />
      </svg>
    );
  }

  const iconProps = { size: 13.5, strokeWidth: 1.9, "aria-hidden": true as const, className: "shrink-0" };
  let node: ReactNode;
  if (
    key === "snowflake" ||
    key === "postgresql" ||
    key === "postgres" ||
    key === "sql" ||
    key === "databricks"
  ) {
    node = <Database {...iconProps} />;
  } else if (key === "excel" || key === "google-sheets" || key === "csv") {
    node = <FileSpreadsheet {...iconProps} />;
  } else if (key === "pdf" || key === "word" || key === "google-docs") {
    node = <FileText {...iconProps} />;
  } else if (key === "python" || key === "code") {
    node = <FileCode2 {...iconProps} />;
  } else if (key === "slack" || key === "teams") {
    node = <MessageSquare {...iconProps} />;
  } else if (key === "sharepoint" || key === "folder" || key === "google-drive") {
    node = <Folder {...iconProps} />;
  } else if (key === "sec") {
    node = <Landmark {...iconProps} />;
  } else if (key === "bloomberg") {
    node = <BarChart3 {...iconProps} />;
  } else if (key === "notion" || key === "confluence" || key === "wikipedia") {
    node = <BookOpen {...iconProps} />;
  } else if (key === "linear" || key === "jira") {
    node = <Layers {...iconProps} />;
  } else if (key === "sandbox" || key === "terminal") {
    node = <Terminal {...iconProps} />;
  } else if (key === "ai" || key === "agent") {
    node = <Sparkles {...iconProps} />;
  } else {
    node = <Globe {...iconProps} />;
  }

  return (
    <span className="inline-flex shrink-0 items-center" style={muted ? { opacity: 0.55 } : undefined}>
      {node}
    </span>
  );
}

export function SwimlaneProgressBar({
  value,
  variant = "spectrum",
  tone = "blue",
  label = "Progress",
  className,
}: {
  value: number;
  variant?: SwimlaneProgressVariant;
  tone?: SwimlaneTone;
  label?: string;
  className?: string;
}) {
  const pct = clampValue(value, 0, 100);
  const rightInset = Math.max(0, 100 - pct);

  const background =
    variant === "spectrum"
      ? "linear-gradient(90deg, #e5483d 0%, #f58220 34%, #eab308 66%, #34c759 100%)"
      : variant === "tone"
        ? "var(--asc-tone-tile-ink)"
        : "var(--brand-accent, #2563eb)";

  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuenow={Math.round(pct)}
      aria-valuemin={0}
      aria-valuemax={100}
      data-testid="swimlane-progress-bar"
      data-tone={tone}
      className={cn(
        "ui-asc-progress-track relative h-[6.5px] w-[76px] shrink-0 overflow-hidden rounded-full",
        className,
      )}
      style={{ backgroundColor: "var(--asc-track)" }}
    >
      <div
        className="absolute inset-0 rounded-full"
        style={{
          background,
          clipPath: `inset(0 ${rightInset}% 0 0 round 9999px)`,
        }}
      />
    </div>
  );
}

type UseCardSettingsOptions = {
  tasks: SwimlaneTask[];
  totalDurationProp: number | undefined;
  playbackRate: number;
  loopStart: number;
  laneHeight: number;
  labelsProp: Partial<SwimlaneLabels> | undefined;
};

function useCardSettings({
  tasks,
  totalDurationProp,
  playbackRate,
  loopStart,
  laneHeight,
  labelsProp,
}: UseCardSettingsOptions) {
  const labels = useMemo<SwimlaneLabels>(
    () => ({
      ...DEFAULT_LABELS,
      ...labelsProp,
      statusSuffix: {
        ...DEFAULT_LABELS.statusSuffix,
        ...labelsProp?.statusSuffix,
      },
    }),
    [labelsProp],
  );
  const safeRate =
    typeof playbackRate === "number" && Number.isFinite(playbackRate) && playbackRate > 0 ? playbackRate : 1;
  const safeLoopStart =
    typeof loopStart === "number" && Number.isFinite(loopStart) && loopStart >= 0 ? loopStart : 0;
  const safeLaneHeight =
    typeof laneHeight === "number" && Number.isFinite(laneHeight) && laneHeight >= 32 ? laneHeight : 44;
  const totalDuration = useMemo(() => {
    if (
      typeof totalDurationProp === "number" &&
      Number.isFinite(totalDurationProp) &&
      totalDurationProp > 0
    ) {
      return totalDurationProp;
    }
    let maxEnd = 0;
    for (const t of tasks) {
      if (Number.isFinite(t.end) && t.end > maxEnd) maxEnd = t.end;
      else if (Number.isFinite(t.start) && t.start + 1 > maxEnd) maxEnd = t.start + 1;
    }
    return maxEnd > 0 ? maxEnd : 25;
  }, [totalDurationProp, tasks]);
  return { labels, safeRate, safeLoopStart, safeLaneHeight, totalDuration };
}

type UseLiveTimeOptions = {
  status: SwimlaneCardStatus;
  currentTimeProp: number | undefined;
  startedAt: string | number | undefined;
  live: boolean;
  loop: boolean;
  cardSettings: ReturnType<typeof useCardSettings>;
  isExpanded: boolean;
};

function useLiveTime({
  status,
  currentTimeProp,
  startedAt,
  live,
  loop,
  cardSettings,
  isExpanded,
}: UseLiveTimeOptions) {
  const { safeRate, safeLoopStart, totalDuration } = cardSettings;

  const parsedStartMs = parseTimestampMs(startedAt);
  const [liveTime, setLiveTime] = useState<number>(() => {
    if (typeof currentTimeProp === "number" && Number.isFinite(currentTimeProp)) {
      return Math.max(0, currentTimeProp);
    }
    if (status === "done") return totalDuration;
    if (parsedStartMs !== null) {
      return clampValue(((Date.now() - parsedStartMs) / 1000) * safeRate, 0, totalDuration);
    }
    return 0;
  });
  useEffect(() => {
    if (typeof currentTimeProp === "number" && Number.isFinite(currentTimeProp)) {
      setLiveTime(Math.max(0, currentTimeProp));
      return;
    }
    if (status === "done") {
      setLiveTime(totalDuration);
      return;
    }
    if (parsedStartMs !== null) {
      const elapsed = ((Date.now() - parsedStartMs) / 1000) * safeRate;
      const span = Math.max(0.001, totalDuration - safeLoopStart);
      const next =
        loop && elapsed >= totalDuration
          ? safeLoopStart + ((elapsed - safeLoopStart) % span)
          : clampValue(elapsed, 0, totalDuration);
      setLiveTime(next);
    }
  }, [currentTimeProp, status, totalDuration, parsedStartMs, safeRate, loop, safeLoopStart]);
  const liveAnchorRef = useRef<{ wallMs: number; baseSec: number }>({
    wallMs: Date.now(),
    baseSec: liveTime,
  });
  useEffect(() => {
    if (!live || status !== "running" || currentTimeProp !== undefined) return;
    const nowWall = Date.now();
    liveAnchorRef.current =
      parsedStartMs !== null ? { wallMs: parsedStartMs, baseSec: 0 } : { wallMs: nowWall, baseSec: liveTime };

    if (!isExpanded) {
      const id = window.setInterval(() => {
        const anchor = liveAnchorRef.current;
        const raw = anchor.baseSec + ((Date.now() - anchor.wallMs) / 1000) * safeRate;
        if (raw >= totalDuration) {
          if (loop) {
            const span = Math.max(0.001, totalDuration - safeLoopStart);
            setLiveTime(safeLoopStart + ((raw - safeLoopStart) % span));
          } else {
            setLiveTime(totalDuration);
            window.clearInterval(id);
          }
        } else {
          setLiveTime(Math.max(0, raw));
        }
      }, 250);
      return () => window.clearInterval(id);
    }

    let rafId = 0;
    const step = () => {
      const anchor = liveAnchorRef.current;
      const raw = anchor.baseSec + ((Date.now() - anchor.wallMs) / 1000) * safeRate;
      if (raw >= totalDuration) {
        if (loop) {
          const span = Math.max(0.001, totalDuration - safeLoopStart);
          setLiveTime(safeLoopStart + ((raw - safeLoopStart) % span));
          rafId = window.requestAnimationFrame(step);
        } else {
          setLiveTime(totalDuration);
        }
        return;
      }
      setLiveTime(Math.max(0, raw));
      rafId = window.requestAnimationFrame(step);
    };

    rafId = window.requestAnimationFrame(step);
    return () => window.cancelAnimationFrame(rafId);
  }, [
    live,
    status,
    currentTimeProp,
    parsedStartMs,
    safeRate,
    totalDuration,
    loop,
    safeLoopStart,
    isExpanded,
  ]);
  return liveTime;
}

type UseLaneHoverOptions = {
  lanes: SwimlaneAgent[];
  tasks: SwimlaneTask[];
  menuItems: SwimlaneMenuItem[] | undefined;
  onMenuClick: (() => void) | undefined;
  showMenuProp: boolean | undefined;
  showFooter: boolean;
  hoveredLaneIdProp: string | null | undefined;
  onLaneHover: ((lane: SwimlaneAgent | null) => void) | undefined;
  isExpanded: boolean;
  setHoveredLaneState: Dispatch<SetStateAction<string | null>>;
  onLaneHoverRef: RefObject<((lane: SwimlaneAgent | null) => void) | undefined>;
  setIsMorphing: Dispatch<SetStateAction<boolean>>;
};

function useLaneHover({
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
}: UseLaneHoverOptions): {
  handleLaneEnter: (lane: SwimlaneAgent) => void;
  handleLaneLeave: () => void;
  measuredBodyHeight: number | "auto";
  bodyMeasureRef: RefObject<HTMLDivElement | null>;
  shouldShowMenu: boolean;
  menuContentRef: RefObject<HTMLDivElement | null>;
  focusMenuItemAt: (index: number) => void;
  handleMenuKeyDown: (e: KeyboardEvent<HTMLDivElement>) => void;
  viewportRef: RefObject<HTMLDivElement | null>;
  viewportWidth: number;
} {
  const prevExpandedRef = useRef(isExpanded);
  useLayoutEffect(() => {
    if (prevExpandedRef.current !== isExpanded) {
      prevExpandedRef.current = isExpanded;
      setIsMorphing(true);
      if (!isExpanded && hoveredLaneIdProp === undefined) {
        setHoveredLaneState((prev) => {
          if (prev !== null) onLaneHoverRef.current?.(null);
          return null;
        });
      }
      const timer = window.setTimeout(() => setIsMorphing(false), 440);
      return () => window.clearTimeout(timer);
    }
    return undefined;
  }, [isExpanded, hoveredLaneIdProp]);
  const handleLaneEnter = (lane: SwimlaneAgent) => {
    if (hoveredLaneIdProp === undefined) setHoveredLaneState(lane.id);
    onLaneHover?.(lane);
  };
  const handleLaneLeave = () => {
    if (hoveredLaneIdProp === undefined) setHoveredLaneState(null);
    onLaneHover?.(null);
  };
  const [measuredBodyHeight, setMeasuredBodyHeight] = useState<number | "auto">("auto");
  const bodyMeasureRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = bodyMeasureRef.current;
    if (!el) return;
    const syncHeight = () => {
      const h = el.getBoundingClientRect().height;
      if (h > 0) setMeasuredBodyHeight(Math.round(h));
    };
    syncHeight();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(syncHeight);
    ro.observe(el);
    return () => ro.disconnect();
  }, [isExpanded, lanes.length, tasks.length, showFooter]);
  const hasMenuAction = Boolean((menuItems && menuItems.length > 0) || onMenuClick);
  const shouldShowMenu = showMenuProp ?? hasMenuAction;
  const menuContentRef = useRef<HTMLDivElement>(null);
  const focusMenuItemAt = (index: number) => {
    const buttons = Array.from(
      menuContentRef.current?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]:not(:disabled)') ?? [],
    );
    if (buttons.length === 0) return;
    const wrapped = ((index % buttons.length) + buttons.length) % buttons.length;
    buttons[wrapped]?.focus();
  };
  const handleMenuKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const buttons = Array.from(
      menuContentRef.current?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]:not(:disabled)') ?? [],
    );
    if (buttons.length === 0) return;
    const currentIdx = buttons.findIndex((b) => b === document.activeElement);
    if (e.key === "ArrowDown") {
      e.preventDefault();
      focusMenuItemAt(currentIdx + 1);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      focusMenuItemAt(currentIdx <= 0 ? buttons.length - 1 : currentIdx - 1);
    } else if (e.key === "Home") {
      e.preventDefault();
      focusMenuItemAt(0);
    } else if (e.key === "End") {
      e.preventDefault();
      focusMenuItemAt(buttons.length - 1);
    }
  };
  const viewportRef = useRef<HTMLDivElement>(null);
  const [viewportWidth, setViewportWidth] = useState<number>(344);
  useLayoutEffect(() => {
    const el = viewportRef.current;
    if (!el) return;
    const measure = () => {
      const w = el.getBoundingClientRect().width;
      if (w > 40) setViewportWidth(w);
    };
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [isExpanded]);
  return {
    handleLaneEnter,
    handleLaneLeave,
    measuredBodyHeight,
    bodyMeasureRef,
    shouldShowMenu,
    menuContentRef,
    focusMenuItemAt,
    handleMenuKeyDown,
    viewportRef,
    viewportWidth,
  };
}

function useTimelineRefs(
  fitToWidth: boolean,
  isExpanded: boolean,
  lastAxisSyncedRef: RefObject<number | null>,
) {
  const axisScrollRef = useRef<HTMLDivElement>(null);
  const syncAxisScrollLeft = useCallback((sl: number) => {
    const axis = axisScrollRef.current;
    if (!axis) return;
    const axisMax = axis.scrollWidth - axis.clientWidth;
    const target = axisMax > 0 ? clampValue(sl, 0, axisMax) : sl;
    if (Math.abs(axis.scrollLeft - target) > 0.5) {
      lastAxisSyncedRef.current = target;
      axis.scrollLeft = target;
    }
  }, []);
  const windowDragCleanupRef = useRef<(() => void) | null>(null);
  const detachWindowDragListeners = useCallback(() => {
    windowDragCleanupRef.current?.();
    windowDragCleanupRef.current = null;
  }, []);
  const suppressClickTimerRef = useRef<number | null>(null);
  useEffect(() => {
    return () => {
      detachWindowDragListeners();
      if (suppressClickTimerRef.current !== null) {
        window.clearTimeout(suppressClickTimerRef.current);
        suppressClickTimerRef.current = null;
      }
    };
  }, [detachWindowDragListeners]);
  const [userPanned, setUserPanned] = useState<boolean>(false);
  const [isPanning, setIsPanning] = useState(false);
  const dragRef = useRef<{
    pointerId: number;
    originClientX: number;
    startClientX: number;
    startScrollLeft: number;
    moved: boolean;
    fromPill: boolean;
    captured: boolean;
    wasPanned: boolean;
    captureEl: HTMLDivElement;
  } | null>(null);
  useEffect(() => {
    if (fitToWidth || !isExpanded) {
      setUserPanned(false);
      detachWindowDragListeners();
      dragRef.current = null;
      setIsPanning(false);
    }
  }, [fitToWidth, isExpanded, detachWindowDragListeners]);
  return {
    axisScrollRef,
    syncAxisScrollLeft,
    windowDragCleanupRef,
    detachWindowDragListeners,
    suppressClickTimerRef,
    userPanned,
    setUserPanned,
    isPanning,
    setIsPanning,
    dragRef,
  };
}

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

function useTimelineScroll({
  fitToWidth,
  autoFollowPlayhead,
  isExpanded,
  currentTime,
  viewportRef,
  targetFollowScroll,
  lastAxisSyncedRef,
  timelineRefs,
}: UseTimelineScrollOptions) {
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

type UseTimelinePanOptions = {
  fitToWidth: boolean;
  autoFollowPlayhead: boolean;
  viewportRef: RefObject<HTMLDivElement | null>;
  maxScrollLeftRef: RefObject<number>;
  targetFollowScrollRef: RefObject<number>;
  timelineRefs: ReturnType<typeof useTimelineRefs>;
  setScrollLeft: Dispatch<SetStateAction<number>>;
  dragScrollTargetRef: RefObject<number | null>;
};

function useTimelinePan({
  fitToWidth,
  autoFollowPlayhead,
  viewportRef,
  maxScrollLeftRef,
  targetFollowScrollRef,
  timelineRefs,
  setScrollLeft,
  dragScrollTargetRef,
}: UseTimelinePanOptions) {
  const {
    syncAxisScrollLeft,
    detachWindowDragListeners,
    suppressClickTimerRef,
    setUserPanned,
    setIsPanning,
    dragRef,
  } = timelineRefs;

  const suppressPillClickRef = useRef(false);
  const finishPanDrag = useCallback(
    (pointerId?: number) => {
      const drag = dragRef.current;
      if (!drag) return;
      if (pointerId !== undefined && drag.pointerId !== pointerId) return;

      dragRef.current = null;
      detachWindowDragListeners();
      setIsPanning(false);

      if (drag.captured) {
        try {
          if (drag.captureEl.hasPointerCapture?.(drag.pointerId)) {
            drag.captureEl.releasePointerCapture(drag.pointerId);
          }
        } catch {}
      }

      if (drag.moved && drag.fromPill) {
        suppressPillClickRef.current = true;
        if (suppressClickTimerRef.current !== null) {
          window.clearTimeout(suppressClickTimerRef.current);
        }
        suppressClickTimerRef.current = window.setTimeout(() => {
          suppressPillClickRef.current = false;
          suppressClickTimerRef.current = null;
        }, 0);
      }

      const vp = viewportRef.current;
      if (
        vp &&
        drag.moved &&
        drag.wasPanned &&
        autoFollowPlayhead &&
        !fitToWidth &&
        Math.abs(vp.scrollLeft - targetFollowScrollRef.current) <= 24
      ) {
        setUserPanned(false);
      }
    },
    [detachWindowDragListeners, autoFollowPlayhead, fitToWidth],
  );
  const applyPanMove = useCallback(
    (clientX: number, buttons: number, pointerId: number) => {
      const drag = dragRef.current;
      if (!drag || drag.pointerId !== pointerId) return;
      if ((buttons & 1) === 0) {
        finishPanDrag(pointerId);
        return;
      }
      const vp = viewportRef.current;
      if (!vp) return;

      let dx = clientX - drag.startClientX;
      const threshold = drag.fromPill ? DRAG_PAN_THRESHOLD : 1;
      if (!drag.moved) {
        if (Math.abs(dx) < threshold) return;
        drag.moved = true;
        drag.startScrollLeft = vp.scrollLeft;
        drag.startClientX += Math.sign(dx) * threshold;
        dx = clientX - drag.startClientX;
        if (drag.fromPill) suppressPillClickRef.current = true;
        setIsPanning(true);
        if (!drag.captured && typeof drag.captureEl.setPointerCapture === "function") {
          try {
            drag.captureEl.setPointerCapture(drag.pointerId);
            drag.captured = true;
            detachWindowDragListeners();
          } catch {}
        }
      }

      const nextSl = clampValue(drag.startScrollLeft - dx, 0, maxScrollLeftRef.current);
      dragScrollTargetRef.current = nextSl;
      vp.scrollLeft = nextSl;
      syncAxisScrollLeft(nextSl);
      setScrollLeft(nextSl);
      const totalDx = clientX - drag.originClientX;
      if ((drag.fromPill || Math.abs(totalDx) > 3) && autoFollowPlayhead) {
        setUserPanned(true);
      }
    },
    [finishPanDrag, detachWindowDragListeners, syncAxisScrollLeft, autoFollowPlayhead],
  );
  return { suppressPillClickRef, finishPanDrag, applyPanMove };
}

type UseStagePointerOptions = {
  viewportRef: RefObject<HTMLDivElement | null>;
  canPanTimeline: boolean;
  timelineRefs: ReturnType<typeof useTimelineRefs>;
  timelinePan: ReturnType<typeof useTimelinePan>;
};

function useStagePointer({ viewportRef, canPanTimeline, timelineRefs, timelinePan }: UseStagePointerOptions) {
  const {
    windowDragCleanupRef,
    detachWindowDragListeners,
    suppressClickTimerRef,
    userPanned,
    setIsPanning,
    dragRef,
  } = timelineRefs;
  const { suppressPillClickRef, finishPanDrag, applyPanMove } = timelinePan;

  const verticalScrollRef = useRef<HTMLDivElement>(null);
  const handleStagePointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (dragRef.current) finishPanDrag();
    suppressPillClickRef.current = false;
    if (suppressClickTimerRef.current !== null) {
      window.clearTimeout(suppressClickTimerRef.current);
      suppressClickTimerRef.current = null;
    }
    if (!canPanTimeline) return;
    if (e.button !== 0 || e.pointerType === "touch") return;
    if (e.target === verticalScrollRef.current) return;
    const target = e.target instanceof Element ? e.target : null;
    if (target?.closest("[data-lane-rail],[data-scrub-axis],[data-jump-live]")) {
      return;
    }
    const vp = viewportRef.current;
    if (!vp) return;

    const fromPill = Boolean(target?.closest("[data-task-pill]"));
    const captureEl = e.currentTarget;
    let captured = false;

    if (!fromPill && typeof captureEl.setPointerCapture === "function") {
      try {
        captureEl.setPointerCapture(e.pointerId);
        captured = true;
      } catch {}
    }

    dragRef.current = {
      pointerId: e.pointerId,
      originClientX: e.clientX,
      startClientX: e.clientX,
      startScrollLeft: vp.scrollLeft,
      moved: false,
      fromPill,
      captured,
      wasPanned: userPanned,
      captureEl,
    };

    if (!fromPill) {
      setIsPanning(true);
    }

    if (!captured) {
      detachWindowDragListeners();
      const onWinMove = (ev: globalThis.PointerEvent) => {
        applyPanMove(ev.clientX, ev.buttons, ev.pointerId);
      };
      const onWinEnd = (ev: globalThis.PointerEvent) => {
        finishPanDrag(ev.pointerId);
      };
      window.addEventListener("pointermove", onWinMove);
      window.addEventListener("pointerup", onWinEnd);
      window.addEventListener("pointercancel", onWinEnd);
      windowDragCleanupRef.current = () => {
        window.removeEventListener("pointermove", onWinMove);
        window.removeEventListener("pointerup", onWinEnd);
        window.removeEventListener("pointercancel", onWinEnd);
      };
    }
  };
  const handleStagePointerMove = (e: PointerEvent<HTMLDivElement>) => {
    applyPanMove(e.clientX, e.buttons, e.pointerId);
  };
  const handleStagePointerEnd = (e: PointerEvent<HTMLDivElement>) => {
    finishPanDrag(e.pointerId);
  };
  const handleStageClickCapture = (e: MouseEvent<HTMLDivElement>) => {
    if (!suppressPillClickRef.current) return;
    suppressPillClickRef.current = false;
    if (suppressClickTimerRef.current !== null) {
      window.clearTimeout(suppressClickTimerRef.current);
      suppressClickTimerRef.current = null;
    }
    const target = e.target instanceof Element ? e.target : null;
    if (target?.closest("[data-task-pill]")) {
      e.preventDefault();
      e.stopPropagation();
    }
  };
  return {
    verticalScrollRef,
    handleStagePointerDown,
    handleStagePointerMove,
    handleStagePointerEnd,
    handleStageClickCapture,
  };
}

type UseAxisScrubOptions = {
  onSeek: ((seconds: number) => void) | undefined;
  totalDuration: number;
  currentTime: number;
  viewportRef: RefObject<HTMLDivElement | null>;
  effectivePps: number;
  axisScrollRef: RefObject<HTMLDivElement | null>;
  setUserPanned: Dispatch<SetStateAction<boolean>>;
  isScrubActive: boolean;
};

function useAxisScrub({
  onSeek,
  totalDuration,
  currentTime,
  viewportRef,
  effectivePps,
  axisScrollRef,
  setUserPanned,
  isScrubActive,
}: UseAxisScrubOptions) {
  const seekFromClientX = useCallback(
    (clientX: number) => {
      if (!isScrubActive || !onSeek) return;
      const el = axisScrollRef.current ?? viewportRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      const canvasX = clientX - rect.left + el.scrollLeft;
      const t = clampValue((canvasX - LEFT_ORIGIN_PAD) / effectivePps, 0, totalDuration);
      setUserPanned(false);
      onSeek(t);
    },
    [isScrubActive, onSeek, effectivePps, totalDuration],
  );
  const scrubPointerIdRef = useRef<number | null>(null);
  const handleAxisPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (!isScrubActive || e.button !== 0) return;
    e.stopPropagation();
    scrubPointerIdRef.current = e.pointerId;
    try {
      e.currentTarget.setPointerCapture?.(e.pointerId);
    } catch {}
    seekFromClientX(e.clientX);
  };
  const handleAxisPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    if (!isScrubActive || scrubPointerIdRef.current !== e.pointerId) return;
    if (e.pointerType === "mouse" && (e.buttons & 1) === 0) {
      scrubPointerIdRef.current = null;
      return;
    }
    seekFromClientX(e.clientX);
  };
  const handleAxisPointerEnd = (e: PointerEvent<HTMLDivElement>) => {
    if (scrubPointerIdRef.current === e.pointerId) {
      scrubPointerIdRef.current = null;
      try {
        if (e.currentTarget.hasPointerCapture?.(e.pointerId)) {
          e.currentTarget.releasePointerCapture(e.pointerId);
        }
      } catch {}
    }
  };
  const handleAxisKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (!isScrubActive || !onSeek) return;
    const step = e.shiftKey ? 5 : 1;
    let next: number | null = null;
    if (e.key === "ArrowRight" || e.key === "ArrowUp") {
      next = clampValue(currentTime + step, 0, totalDuration);
    } else if (e.key === "ArrowLeft" || e.key === "ArrowDown") {
      next = clampValue(currentTime - step, 0, totalDuration);
    } else if (e.key === "Home") {
      next = 0;
    } else if (e.key === "End") {
      next = totalDuration;
    }
    if (next !== null) {
      e.preventDefault();
      setUserPanned(false);
      onSeek(next);
    }
  };
  return { handleAxisPointerDown, handleAxisPointerMove, handleAxisPointerEnd, handleAxisKeyDown };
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

function usePillLayout({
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

type UseCardPresentationOptions = {
  status: SwimlaneCardStatus;
  lanes: SwimlaneAgent[];
  maxCompactAvatars: number;
  priority: SwimlanePriorityConfig | undefined;
  handoffsMetric: string | { completed: number; total: number } | undefined;
  stepsMetric: string | { completed: number; total: number } | undefined;
  metrics: SwimlaneMetric[] | undefined;
  hiddenMetrics: readonly SwimlaneDefaultMetricId[] | undefined;
  variant: SwimlaneCardVariant;
  reducedMotion: boolean;
  labels: SwimlaneLabels;
  derivedMetrics: {
    stepsCompleted: number;
    stepsTotal: number;
    handoffsCompleted: number;
    handoffsTotal: number;
  };
  runtimeLabel: string;
};

type UseCardMetricsOptions = {
  status: SwimlaneCardStatus;
  lanes: SwimlaneAgent[];
  maxCompactAvatars: number;
  priority: SwimlanePriorityConfig | undefined;
  handoffsMetric: string | { completed: number; total: number } | undefined;
  stepsMetric: string | { completed: number; total: number } | undefined;
  metrics: SwimlaneMetric[] | undefined;
  hiddenMetrics: readonly SwimlaneDefaultMetricId[] | undefined;
  variant: SwimlaneCardVariant;
  labels: SwimlaneLabels;
  derivedMetrics: {
    stepsCompleted: number;
    stepsTotal: number;
    handoffsCompleted: number;
    handoffsTotal: number;
  };
  runtimeLabel: string;
};

function useCardMetrics({
  status,
  lanes,
  maxCompactAvatars,
  priority,
  handoffsMetric,
  stepsMetric,
  metrics,
  hiddenMetrics,
  variant,
  labels,
  derivedMetrics,
  runtimeLabel,
}: UseCardMetricsOptions): {
  resolvedFooterMetrics: SwimlaneMetric[];
  compactAvatars: SwimlaneAgent[];
  overflowAvatarCount: number;
  playheadDotColor: "var(--asc-playhead-error)" | "var(--asc-playhead-paused)" | "var(--asc-playhead)";
  surfaceStyle:
    | { backgroundColor: string; boxShadow: string; border?: undefined }
    | { backgroundColor: string; border: string; boxShadow?: undefined };
} {
  const resolvedFooterMetrics = useMemo<SwimlaneMetric[]>(() => {
    if (metrics) return metrics;
    const list: SwimlaneMetric[] = [];
    const hidden = new Set<string>(hiddenMetrics ?? []);

    if (priority !== undefined) {
      const pCfg =
        typeof priority === "string"
          ? PRIORITY_DEFAULTS[priority]
          : {
              label: priority.label,
              level: priority.level ?? 4,
              tone: priority.tone ?? "rose",
            };
      list.push({
        id: "priority",
        label: labels.priority,
        tone: pCfg.tone,
        icon: (
          <span data-tone={pCfg.tone} style={{ color: "var(--asc-tone-tile-ink)" }} className="inline-flex">
            <PriorityBarsIcon level={pCfg.level} size={15} />
          </span>
        ),
        value: pCfg.label,
      });
    }

    const handoffText =
      typeof handoffsMetric === "string"
        ? handoffsMetric
        : handoffsMetric
          ? `${handoffsMetric.completed}/${handoffsMetric.total}`
          : `${derivedMetrics.handoffsCompleted}/${derivedMetrics.handoffsTotal}`;

    list.push({
      id: "handoffs",
      label: labels.handoffs,
      icon: <HandoffsIcon size={15} className="text-[var(--asc-faint)]" />,
      value: <span className="tabular-nums">{handoffText}</span>,
    });

    list.push({
      id: "runtime",
      label: labels.runtime,
      isRuntime: true,
      icon: <RuntimeClockIcon size={16} />,
      value: <span className="tabular-nums">{runtimeLabel}</span>,
    });

    const stepsText =
      typeof stepsMetric === "string"
        ? stepsMetric
        : stepsMetric
          ? `${stepsMetric.completed}/${stepsMetric.total}`
          : `${derivedMetrics.stepsCompleted}/${derivedMetrics.stepsTotal}`;

    list.push({
      id: "steps",
      label: labels.steps,
      icon: <StepsChecklistIcon size={15} className="text-[var(--asc-faint)]" />,
      value: <span className="tabular-nums">{stepsText}</span>,
    });

    return hidden.size ? list.filter((m) => !hidden.has(m.id)) : list;
  }, [metrics, hiddenMetrics, priority, handoffsMetric, stepsMetric, derivedMetrics, runtimeLabel, labels]);
  const safeMaxAvatars = Math.max(1, Math.floor(maxCompactAvatars));
  const compactAvatars = lanes.slice(0, safeMaxAvatars);
  const overflowAvatarCount = Math.max(0, lanes.length - compactAvatars.length);
  const playheadDotColor =
    status === "error"
      ? "var(--asc-playhead-error)"
      : status === "paused"
        ? "var(--asc-playhead-paused)"
        : "var(--asc-playhead)";
  const surfaceStyle =
    variant === "elevated"
      ? {
          backgroundColor: "var(--asc-surface)",
          boxShadow: "var(--asc-shadow)",
        }
      : variant === "flat"
        ? {
            backgroundColor: "var(--asc-surface-flat)",
            border: "1px solid var(--asc-border-strong)",
          }
        : {
            backgroundColor: "var(--asc-surface-subtle)",
            border: "1px solid var(--asc-border)",
          };
  return { resolvedFooterMetrics, compactAvatars, overflowAvatarCount, playheadDotColor, surfaceStyle };
}

function useCardPresentation({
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
}: UseCardPresentationOptions): {
  renderLaneGlyph: (
    lane: SwimlaneAgent,
    index: number,
    options?: { size?: number; animate?: boolean },
  ) => JSX.Element;
  resolvedFooterMetrics: SwimlaneMetric[];
  compactAvatars: SwimlaneAgent[];
  overflowAvatarCount: number;
  playheadDotColor: "var(--asc-playhead-error)" | "var(--asc-playhead-paused)" | "var(--asc-playhead)";
  surfaceStyle:
    | { backgroundColor: string; boxShadow: string; border?: undefined }
    | { backgroundColor: string; border: string; boxShadow?: undefined };
} {
  const renderLaneGlyph = (
    lane: SwimlaneAgent,
    index: number,
    options: { size?: number; animate?: boolean } = {},
  ) => {
    const { size = 16, animate = false } = options;
    const tone = resolveLaneTone(lane, index);

    if (lane.glyph === undefined) {
      const pattern = DEFAULT_GLYPH_ORDER[index % DEFAULT_GLYPH_ORDER.length]!;
      return (
        <span data-tone={tone} style={{ color: "var(--asc-tone-glyph)" }} className="inline-flex">
          <AgentMatrixGlyph pattern={pattern} size={size} active={animate && !reducedMotion} />
        </span>
      );
    }

    if (isAgentGlyphPreset(lane.glyph) || Array.isArray(lane.glyph)) {
      return (
        <span data-tone={tone} style={{ color: "var(--asc-tone-glyph)" }} className="inline-flex">
          <AgentMatrixGlyph
            pattern={lane.glyph as AgentGlyphPreset | readonly boolean[]}
            size={size}
            active={animate && !reducedMotion}
          />
        </span>
      );
    }

    return (
      <span
        data-tone={tone}
        className="inline-flex shrink-0 items-center justify-center leading-none"
        style={{ width: size, height: size, color: "var(--asc-tone-glyph)", fontSize: size * 0.85 }}
      >
        {lane.glyph}
      </span>
    );
  };
  const { resolvedFooterMetrics, compactAvatars, overflowAvatarCount, playheadDotColor, surfaceStyle } =
    useCardMetrics({
      status,
      lanes,
      maxCompactAvatars,
      priority,
      handoffsMetric,
      stepsMetric,
      metrics,
      hiddenMetrics,
      variant,
      labels,
      derivedMetrics,
      runtimeLabel,
    });
  return {
    renderLaneGlyph,
    resolvedFooterMetrics,
    compactAvatars,
    overflowAvatarCount,
    playheadDotColor,
    surfaceStyle,
  };
}

type ExpandToggleProps = {
  title: string;
  subtitle: string | undefined;
  icon: ReactNode;
  iconTone: SwimlaneTone;
  status: SwimlaneCardStatus;
  showStatusBadge: boolean;
  bodyId: string;
  isExpanded: boolean;
  toggleExpanded: () => void;
};

function ExpandToggle({
  title,
  subtitle,
  icon,
  iconTone,
  status,
  showStatusBadge,
  bodyId,
  isExpanded,
  toggleExpanded,
}: ExpandToggleProps) {
  return (
    <button
      type="button"
      aria-expanded={isExpanded}
      aria-controls={bodyId}
      onClick={toggleExpanded}
      data-testid="swimlane-header-toggle"
      className="ui-asc-focus flex min-w-0 flex-1 items-center gap-[11px] rounded-[10px] border-0 bg-transparent p-0 text-left cursor-pointer select-none"
    >
      <span
        aria-hidden="true"
        data-tone={status === "error" ? "rose" : iconTone}
        className="inline-flex h-[32px] w-[32px] shrink-0 items-center justify-center rounded-[9px] transition-colors duration-200"
        style={{
          backgroundColor: "var(--asc-tone-tile-bg)",
          color: "var(--asc-tone-tile-ink)",
        }}
      >
        {icon ?? <SwimlaneHexEmblem size={17} />}
      </span>

      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-1.5">
          <span className="truncate text-[15.5px] font-medium leading-[1.2] tracking-[-0.015em] text-[var(--asc-ink)]">
            {title}
          </span>
          {showStatusBadge && status === "paused" && (
            <span
              data-testid="swimlane-status-badge"
              className="inline-flex shrink-0 items-center rounded-full px-1.5 py-[1px] text-[10.5px] font-medium leading-tight"
              style={{
                backgroundColor: "color-mix(in srgb, var(--asc-playhead-paused) 16%, transparent)",
                color: "var(--asc-playhead-paused)",
              }}
            >
              Paused
            </span>
          )}
          {showStatusBadge && status === "idle" && (
            <span
              data-testid="swimlane-status-badge"
              className="inline-flex shrink-0 items-center rounded-full px-1.5 py-[1px] text-[10.5px] font-medium leading-tight text-[var(--asc-muted)]"
              style={{ backgroundColor: "var(--asc-hover-tile)" }}
            >
              Idle
            </span>
          )}
        </span>
        {subtitle && (
          <span className="mt-0.5 block truncate text-[12px] leading-tight text-[var(--asc-muted)]">
            {subtitle}
          </span>
        )}
      </span>
    </button>
  );
}

type HeaderSummaryProps = {
  title: string;
  subtitle: string | undefined;
  icon: ReactNode;
  iconTone: SwimlaneTone;
  status: SwimlaneCardStatus;
};

function HeaderSummary({ title, subtitle, icon, iconTone, status }: HeaderSummaryProps) {
  return (
    <div data-testid="swimlane-header-toggle" className="flex min-w-0 flex-1 items-center gap-[11px]">
      <span
        aria-hidden="true"
        data-tone={status === "error" ? "rose" : iconTone}
        className="inline-flex h-[32px] w-[32px] shrink-0 items-center justify-center rounded-[9px] transition-colors duration-200"
        style={{
          backgroundColor: "var(--asc-tone-tile-bg)",
          color: "var(--asc-tone-tile-ink)",
        }}
      >
        {icon ?? <SwimlaneHexEmblem size={17} />}
      </span>
      <div className="min-w-0 flex-1">
        <div className="truncate text-[15.5px] font-medium leading-[1.2] tracking-[-0.015em] text-[var(--asc-ink)]">
          {title}
        </div>
        {subtitle && (
          <div className="mt-0.5 truncate text-[12px] leading-tight text-[var(--asc-muted)]">{subtitle}</div>
        )}
      </div>
    </div>
  );
}

type HeaderStatusProps = {
  title: string;
  iconTone: SwimlaneTone;
  progressVariant: SwimlaneProgressVariant;
  showProgress: boolean;
  showPercentage: boolean;
  collapsible: boolean;
  labels: SwimlaneLabels;
  toggleExpanded: () => void;
  resolvedProgress: number;
};

function HeaderStatus({
  title,
  iconTone,
  progressVariant,
  showProgress,
  showPercentage,
  collapsible,
  labels,
  toggleExpanded,
  resolvedProgress,
}: HeaderStatusProps) {
  return (
    <div
      onClick={collapsible ? toggleExpanded : undefined}
      className={cn("flex shrink-0 items-center gap-3 select-none", collapsible && "cursor-pointer")}
    >
      {showProgress && (
        <SwimlaneProgressBar
          value={resolvedProgress}
          variant={progressVariant}
          tone={iconTone}
          label={labels.progressLabel(title)}
        />
      )}
      {showPercentage && (
        <span
          data-testid="swimlane-progress-pct"
          className="min-w-[34px] text-right text-[14px] font-normal tabular-nums text-[var(--asc-muted)]"
        >
          {Math.round(resolvedProgress)}%
        </span>
      )}
    </div>
  );
}

type HeaderActionsMenuProps = {
  menuItems: SwimlaneMenuItem[] | undefined;
  onMenuClick: (() => void) | undefined;
  headerActions: ReactNode;
  theme: "auto" | "light" | "dark";
  labels: SwimlaneLabels;
  laneHover: ReturnType<typeof useLaneHover>;
  menuOpen: boolean;
  setMenuOpen: Dispatch<SetStateAction<boolean>>;
};

function HeaderActionsMenu({
  menuItems,
  onMenuClick,
  headerActions,
  theme,
  labels,
  laneHover,
  menuOpen,
  setMenuOpen,
}: HeaderActionsMenuProps) {
  const { shouldShowMenu, menuContentRef, focusMenuItemAt, handleMenuKeyDown } = laneHover;

  return (
    <div className="relative flex shrink-0 items-center gap-1 select-none">
      {headerActions}
      {shouldShowMenu &&
        (menuItems && menuItems.length > 0 ? (
          <Popover.Root open={menuOpen} onOpenChange={setMenuOpen}>
            <Popover.Trigger asChild>
              <button
                type="button"
                aria-label={labels.optionsButton}
                aria-haspopup="menu"
                data-testid="swimlane-menu-button"
                onClick={(e) => e.stopPropagation()}
                className="ui-asc-focus inline-flex h-[28px] w-[28px] items-center justify-center rounded-[8px] border-0 bg-transparent text-[var(--asc-muted)] transition-colors duration-150 cursor-pointer hover:bg-[var(--asc-hover-tile)] hover:text-[var(--asc-ink)]"
              >
                <MoreHorizontal size={17} strokeWidth={2} />
              </button>
            </Popover.Trigger>
            <Popover.Portal>
              <Popover.Content
                ref={menuContentRef}
                role="menu"
                align="end"
                sideOffset={6}
                data-theme={theme === "auto" ? undefined : theme}
                onOpenAutoFocus={(e) => {
                  e.preventDefault();
                  focusMenuItemAt(0);
                }}
                onEscapeKeyDown={(e) => {
                  e.stopPropagation();
                }}
                onKeyDown={handleMenuKeyDown}
                className="ui-asc-menu-portal z-[120] min-w-[176px] rounded-[12px] p-1 outline-none"
                style={{
                  backgroundColor: "var(--asc-menu-bg)",
                  border: "1px solid var(--asc-menu-border)",
                  boxShadow: "var(--asc-menu-shadow)",
                }}
              >
                {menuItems.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    role="menuitem"
                    disabled={item.disabled}
                    onClick={(e) => {
                      e.stopPropagation();
                      setMenuOpen(false);
                      item.onSelect();
                    }}
                    className={cn(
                      "ui-asc-focus flex w-full items-center gap-2 rounded-[8px] border-0 bg-transparent px-2.5 py-1.5 text-left text-[13px] transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed",
                      item.danger
                        ? "text-red-500 hover:bg-red-500/10 focus-visible:bg-red-500/10"
                        : "text-[var(--asc-menu-ink)] hover:bg-[var(--asc-menu-hover)] focus-visible:bg-[var(--asc-menu-hover)]",
                    )}
                  >
                    {item.icon && (
                      <span className="inline-flex shrink-0 items-center text-[var(--asc-menu-muted)]">
                        {item.icon}
                      </span>
                    )}
                    <span className="truncate">{item.label}</span>
                  </button>
                ))}
              </Popover.Content>
            </Popover.Portal>
          </Popover.Root>
        ) : (
          <button
            type="button"
            aria-label={labels.optionsButton}
            data-testid="swimlane-menu-button"
            disabled={!onMenuClick}
            onClick={(e) => {
              e.stopPropagation();
              onMenuClick?.();
            }}
            className="ui-asc-focus inline-flex h-[28px] w-[28px] items-center justify-center rounded-[8px] border-0 bg-transparent text-[var(--asc-muted)] transition-colors duration-150 cursor-pointer hover:bg-[var(--asc-hover-tile)] hover:text-[var(--asc-ink)] disabled:cursor-default disabled:opacity-60 disabled:hover:bg-transparent"
          >
            <MoreHorizontal size={17} strokeWidth={2} />
          </button>
        ))}
    </div>
  );
}

type TimeAxisTicksProps = {
  formatTick: (seconds: number) => string;
  showPlayhead: boolean;
  timeToX: (t: number) => number;
  canvasWidth: number;
  playheadX: number;
  visibleTicks: number[];
  playheadDotColor: "var(--asc-playhead-error)" | "var(--asc-playhead-paused)" | "var(--asc-playhead)";
};

function TimeAxisTicks({
  formatTick,
  showPlayhead,
  timeToX,
  canvasWidth,
  playheadX,
  visibleTicks,
  playheadDotColor,
}: TimeAxisTicksProps) {
  return (
    <div className="relative h-full" style={{ width: canvasWidth }}>
      {visibleTicks.map((t) => {
        const tx = timeToX(t);
        return (
          <div key={t} className="pointer-events-none absolute top-0 h-full" style={{ left: tx }}>
            <div
              aria-hidden="true"
              className="absolute bottom-0 top-0 w-px"
              style={{ backgroundColor: "var(--asc-gridline)" }}
            />
            <span className="ml-[6px] block text-[11.5px] font-normal leading-none tabular-nums text-[var(--asc-faint)]">
              {formatTick(t)}
            </span>
          </div>
        );
      })}

      {showPlayhead && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute bottom-0 z-[12]"
          style={{
            left: playheadX,
            top: AXIS_HEIGHT - 6,
            transform: "translateX(-50%)",
          }}
        >
          <div
            className="mx-auto h-[6px] w-[6px] rounded-full"
            style={{ backgroundColor: playheadDotColor }}
          />
        </div>
      )}
    </div>
  );
}

type LaneRailProps = {
  lanes: SwimlaneAgent[];
  onLaneClick: ((lane: SwimlaneAgent) => void) | undefined;
  uid: string;
  tooltipId: string;
  reducedMotion: boolean;
  swimlaneTimeline: ReturnType<typeof useSwimlaneTimeline>;
  handleLaneEnter: (lane: SwimlaneAgent) => void;
  handleLaneLeave: () => void;
  packed: PackedLaneLayout;
  isLaneActive: (lane: SwimlaneAgent) => boolean;
  renderLaneGlyph: (
    lane: SwimlaneAgent,
    index: number,
    options?: { size?: number; animate?: boolean },
  ) => JSX.Element;
  sharedTransition:
    { type: "spring"; stiffness: number; damping: number; mass: number } | { duration: number };
  layoutDep: string;
  tooltipVisible: boolean;
};

function LaneRail({
  lanes,
  onLaneClick,
  uid,
  tooltipId,
  reducedMotion,
  swimlaneTimeline,
  handleLaneEnter,
  handleLaneLeave,
  packed,
  isLaneActive,
  renderLaneGlyph,
  sharedTransition,
  layoutDep,
  tooltipVisible,
}: LaneRailProps) {
  const { labels, safeLaneHeight, hoveredLaneId } = swimlaneTimeline;

  return (
    <div
      role="group"
      aria-label={labels.lanesGroup}
      data-lane-rail="true"
      className="relative z-20 flex w-[36px] shrink-0 flex-col items-center select-none"
    >
      {lanes.map((lane, rowIdx) => {
        const hovered = hoveredLaneId === lane.id;
        const active = isLaneActive(lane);
        const rowH = packed.laneHeights[rowIdx] ?? safeLaneHeight;
        return (
          <div key={lane.id} className="flex w-full items-center justify-center" style={{ height: rowH }}>
            <button
              type="button"
              aria-label={lane.role ? `${lane.name} (${lane.role})` : lane.name}
              aria-describedby={hovered && tooltipVisible ? tooltipId : undefined}
              data-testid={`swimlane-lane-btn-${lane.id}`}
              onMouseEnter={() => handleLaneEnter(lane)}
              onMouseLeave={handleLaneLeave}
              onFocus={() => handleLaneEnter(lane)}
              onBlur={handleLaneLeave}
              onClick={() => onLaneClick?.(lane)}
              className={cn(
                "ui-asc-focus relative inline-flex h-[32px] w-[32px] items-center justify-center rounded-[10px] border-0 transition-colors duration-150",
                onLaneClick ? "cursor-pointer" : "cursor-default",
              )}
              style={{
                backgroundColor: hovered ? "var(--asc-hover-tile)" : "transparent",
              }}
            >
              <motion.span
                layoutId={reducedMotion ? undefined : `${uid}-lane-icon-${lane.id}`}
                layoutDependency={layoutDep}
                transition={sharedTransition}
                className="inline-flex items-center justify-center"
              >
                {renderLaneGlyph(lane, rowIdx, { size: 16, animate: active })}
              </motion.span>
            </button>
          </div>
        );
      })}
    </div>
  );
}

type HandoffConnectorsProps = {
  clipId: string;
  canvasWidth: number;
  playheadX: number;
  connectors: ComputedConnector[];
  lanesBodyHeight: number;
};

function HandoffConnectors({
  clipId,
  canvasWidth,
  playheadX,
  connectors,
  lanesBodyHeight,
}: HandoffConnectorsProps) {
  return (
    <svg
      aria-hidden="true"
      width={canvasWidth}
      height={lanesBodyHeight}
      className="pointer-events-none absolute inset-0 z-[5] overflow-visible"
    >
      <defs>
        <clipPath id={clipId}>
          <rect x="0" y="0" width={Math.max(0, playheadX)} height={lanesBodyHeight} />
        </clipPath>
      </defs>

      <g>
        {connectors.map((c) => (
          <path
            key={`base-path-${c.key}`}
            d={c.path}
            fill="none"
            stroke={c.statusOverride === "error" ? "var(--asc-connector-error)" : "var(--asc-connector-base)"}
            strokeWidth="1.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        ))}
      </g>

      <g clipPath={`url(#${clipId})`}>
        {connectors.map((c) => {
          if (c.statusOverride === "pending" || c.statusOverride === "error") {
            return null;
          }
          return (
            <path
              key={`active-path-${c.key}`}
              d={c.path}
              fill="none"
              stroke="var(--asc-connector-active)"
              strokeWidth="1.5"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          );
        })}
      </g>

      <g>
        {connectors.map((c) => {
          if (c.statusOverride !== "done" && c.statusOverride !== "active") {
            return null;
          }
          return (
            <path
              key={`override-path-${c.key}`}
              d={c.path}
              fill="none"
              stroke="var(--asc-connector-active)"
              strokeWidth="1.5"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          );
        })}
      </g>
    </svg>
  );
}

type ActiveConnectorsProps = {
  clipId: string;
  canvasWidth: number;
  playheadX: number;
  connectors: ComputedConnector[];
  lanesBodyHeight: number;
};

function ActiveConnectors({
  clipId,
  canvasWidth,
  playheadX,
  connectors,
  lanesBodyHeight,
}: ActiveConnectorsProps) {
  return (
    <svg
      aria-hidden="true"
      width={canvasWidth}
      height={lanesBodyHeight}
      className="pointer-events-none absolute inset-0 z-[9] overflow-visible"
    >
      <defs>
        <clipPath id={`${clipId}-dots`}>
          <rect x="0" y="0" width={Math.max(0, playheadX)} height={lanesBodyHeight} />
        </clipPath>
      </defs>

      <g>
        {connectors.map((c) => (
          <circle
            key={`base-dot-${c.key}`}
            cx={c.anchorX}
            cy={c.anchorY}
            r="3.25"
            fill="var(--asc-active-surface)"
            stroke={c.statusOverride === "error" ? "var(--asc-connector-error)" : "var(--asc-connector-base)"}
            strokeWidth="1.5"
          />
        ))}
      </g>

      <g clipPath={`url(#${clipId}-dots)`}>
        {connectors.map((c) => {
          if (c.statusOverride === "pending" || c.statusOverride === "error") {
            return null;
          }
          return (
            <circle
              key={`active-dot-${c.key}`}
              cx={c.anchorX}
              cy={c.anchorY}
              r="3.25"
              fill="var(--asc-active-surface)"
              stroke="var(--asc-connector-active)"
              strokeWidth="1.5"
            />
          );
        })}
      </g>

      <g>
        {connectors.map((c) => {
          if (c.statusOverride !== "done" && c.statusOverride !== "active") {
            return null;
          }
          return (
            <circle
              key={`override-dot-${c.key}`}
              cx={c.anchorX}
              cy={c.anchorY}
              r="3.25"
              fill="var(--asc-active-surface)"
              stroke="var(--asc-connector-active)"
              strokeWidth="1.5"
            />
          );
        })}
      </g>
    </svg>
  );
}

type PillContentProps = {
  renderSource: ((source: string, state: { muted: boolean }) => ReactNode) | undefined;
  task: NormalizedSwimlaneTask;
  labelShift: number;
  showLabel: boolean;
  showMark: boolean;
  muted: boolean;
};

function PillContent({ renderSource, task, labelShift, showLabel, showMark, muted }: PillContentProps) {
  return (
    <span
      className={cn(
        "flex h-full w-full items-center gap-[7px] overflow-hidden",
        showLabel ? "pr-[10px]" : "justify-center",
      )}
      style={showLabel ? { paddingLeft: 10 + labelShift } : undefined}
    >
      {!showMark ? null : task.icon ? (
        <span
          aria-hidden="true"
          className="inline-flex shrink-0 items-center"
          style={muted ? { filter: "grayscale(1)", opacity: 0.5 } : undefined}
        >
          {task.icon}
        </span>
      ) : task.source ? (
        renderSource ? (
          <span aria-hidden="true" className="inline-flex shrink-0 items-center">
            {renderSource(task.source, { muted })}
          </span>
        ) : (
          <DefaultTaskSourceGlyph source={task.source} muted={muted} />
        )
      ) : null}
      <span
        className={cn(
          "truncate text-[13px] font-[480] leading-none tracking-[-0.01em]",
          !showLabel && "sr-only",
        )}
      >
        {task.label}
      </span>
    </span>
  );
}

type PillProgressFillProps = {
  fillRatio: number;
  clipRightPct: number;
  renderPillInner: (muted: boolean) => JSX.Element;
};

function PillProgressFill({ fillRatio, clipRightPct, renderPillInner }: PillProgressFillProps) {
  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 rounded-[9px]"
      style={{
        backgroundColor: "var(--asc-tone-pill-bg)",
        border: "1px solid var(--asc-tone-pill-border)",
        color: "var(--asc-tone-pill-ink)",
        clipPath: fillRatio < 1 ? `inset(0 ${clipRightPct.toFixed(3)}% 0 0)` : undefined,
      }}
    >
      {renderPillInner(false)}
    </div>
  );
}

type PlayheadLineProps = { status: SwimlaneCardStatus; playheadX: number };

function PlayheadLine({ status, playheadX }: PlayheadLineProps) {
  return (
    <div
      aria-hidden="true"
      data-testid="swimlane-playhead"
      className="pointer-events-none absolute bottom-0 top-0 z-[12]"
      style={{
        left: playheadX,
        transform: "translateX(-50%)",
      }}
    >
      <div
        className="mx-auto h-full w-[1.25px]"
        style={{
          backgroundColor:
            status === "error"
              ? "color-mix(in srgb, var(--asc-playhead-error) 55%, transparent)"
              : status === "paused"
                ? "color-mix(in srgb, var(--asc-playhead-paused) 55%, transparent)"
                : "var(--asc-playhead-line)",
        }}
      />
    </div>
  );
}

type LaneTooltipProps = {
  tooltipId: string;
  reducedMotion: boolean;
  hoveredLane: SwimlaneAgent | null | undefined;
  tooltipTop: number;
  tooltipVisible: boolean;
};

function LaneTooltip({
  tooltipId,
  reducedMotion,
  hoveredLane,
  tooltipTop,
  tooltipVisible,
}: LaneTooltipProps) {
  return (
    <AnimatePresence>
      {hoveredLane && tooltipVisible && (
        <motion.div
          key={hoveredLane.id}
          id={tooltipId}
          role="tooltip"
          data-testid="swimlane-lane-tooltip"
          initial={
            reducedMotion ? { opacity: 0, y: "-50%" } : { opacity: 0, x: -4, y: "-50%", filter: "blur(3px)" }
          }
          animate={{ opacity: 1, x: 0, y: "-50%", filter: "blur(0px)" }}
          exit={
            reducedMotion ? { opacity: 0, y: "-50%" } : { opacity: 0, x: -3, y: "-50%", filter: "blur(3px)" }
          }
          transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
          className="pointer-events-none absolute left-[44px] z-30 flex max-w-[min(220px,calc(100%-56px))] items-center gap-1.5 rounded-[10px] px-[12px] py-[6px] text-[13.5px] font-medium leading-none tracking-[-0.01em]"
          style={{
            top: tooltipTop,
            backgroundColor: "var(--asc-tooltip-bg)",
            color: "var(--asc-tooltip-ink)",
            border: "1px solid var(--asc-tooltip-border)",
            boxShadow: "var(--asc-tooltip-shadow)",
          }}
        >
          <span className="truncate">{hoveredLane.name}</span>
          {hoveredLane.role && (
            <span
              className="shrink-0 text-[11.5px] font-normal"
              style={{ color: "var(--asc-tooltip-muted)" }}
            >
              · {hoveredLane.role}
            </span>
          )}
        </motion.div>
      )}
    </AnimatePresence>
  );
}

type MetricsFooterProps = {
  footer: ReactNode;
  uid: string;
  reducedMotion: boolean;
  resolvedFooterMetrics: SwimlaneMetric[];
  sharedTransition:
    { type: "spring"; stiffness: number; damping: number; mass: number } | { duration: number };
  layoutDep: string;
};

function MetricsFooter({
  footer,
  uid,
  reducedMotion,
  resolvedFooterMetrics,
  sharedTransition,
  layoutDep,
}: MetricsFooterProps) {
  return (
    <div data-testid="swimlane-footer" className="mt-[14px]">
      {footer ?? (
        <div className="ui-asc-metrics grid grid-cols-2 gap-x-[24px] gap-y-[10px]">
          {resolvedFooterMetrics.map((metric) => (
            <div
              key={metric.id}
              data-testid={`swimlane-metric-${metric.id}`}
              className="ui-asc-metric grid grid-cols-[74px_minmax(0,1fr)] items-center gap-x-[10px]"
            >
              <span className="truncate text-[13.5px] font-normal text-[var(--asc-muted)]">
                {metric.label}
              </span>
              {metric.isRuntime ? (
                <motion.span
                  layoutId={reducedMotion ? undefined : `${uid}-runtime`}
                  layoutDependency={layoutDep}
                  transition={sharedTransition}
                  className="inline-flex min-w-0 items-center gap-[7px] text-[14px] font-[480] text-[var(--asc-ink)]"
                >
                  {metric.icon}
                  <span className="truncate">{metric.value}</span>
                </motion.span>
              ) : (
                <span className="inline-flex min-w-0 items-center gap-[7px] text-[14px] font-[480] text-[var(--asc-ink)]">
                  {metric.icon}
                  <span className="truncate">{metric.value}</span>
                </span>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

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

function useTimelineNavigation({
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

type TimelineAxisProps = {
  formatTick: (seconds: number) => string;
  showPlayhead: boolean;
  swimlaneTimeline: ReturnType<typeof useSwimlaneTimeline>;
  timeToX: (t: number) => number;
  canvasWidth: number;
  canPanTimeline: boolean;
  playheadX: number;
  axisScrollRef: RefObject<HTMLDivElement | null>;
  handleAxisScroll: () => void;
  isScrubActive: boolean;
  axisScrub: ReturnType<typeof useAxisScrub>;
  fadeLeft: boolean;
  fadeRight: boolean;
  visibleTicks: number[];
  playheadDotColor: "var(--asc-playhead-error)" | "var(--asc-playhead-paused)" | "var(--asc-playhead)";
};

function TimelineAxis({
  formatTick,
  showPlayhead,
  swimlaneTimeline,
  timeToX,
  canvasWidth,
  canPanTimeline,
  playheadX,
  axisScrollRef,
  handleAxisScroll,
  isScrubActive,
  axisScrub,
  fadeLeft,
  fadeRight,
  visibleTicks,
  playheadDotColor,
}: TimelineAxisProps) {
  const { labels, totalDuration, currentTime } = swimlaneTimeline;

  const { handleAxisPointerDown, handleAxisPointerMove, handleAxisPointerEnd, handleAxisKeyDown } = axisScrub;

  return (
    <div className="flex items-stretch" style={{ height: AXIS_HEIGHT }}>
      <div className="w-[36px] shrink-0" aria-hidden="true" data-lane-rail="true" />
      <div
        ref={axisScrollRef}
        data-testid="swimlane-axis"
        data-scrub-axis={isScrubActive ? "true" : undefined}
        data-fade-left={fadeLeft ? "true" : "false"}
        data-fade-right={fadeRight ? "true" : "false"}
        role={isScrubActive ? "slider" : undefined}
        tabIndex={isScrubActive ? 0 : undefined}
        aria-label={isScrubActive ? labels.timelineScrubber : undefined}
        aria-valuemin={isScrubActive ? 0 : undefined}
        aria-valuemax={isScrubActive ? totalDuration : undefined}
        aria-valuenow={isScrubActive ? Math.round(currentTime * 10) / 10 : undefined}
        aria-valuetext={isScrubActive ? formatTick(currentTime) : undefined}
        onScroll={handleAxisScroll}
        onPointerDown={isScrubActive ? handleAxisPointerDown : undefined}
        onPointerMove={isScrubActive ? handleAxisPointerMove : undefined}
        onPointerUp={isScrubActive ? handleAxisPointerEnd : undefined}
        onPointerCancel={isScrubActive ? handleAxisPointerEnd : undefined}
        onLostPointerCapture={isScrubActive ? handleAxisPointerEnd : undefined}
        onKeyDown={isScrubActive ? handleAxisKeyDown : undefined}
        className={cn(
          "ui-asc-viewport ui-asc-scroll-x ui-asc-focus relative min-w-0 flex-1 select-none rounded-[6px]",
          isScrubActive ? "cursor-ew-resize" : canPanTimeline && "cursor-grab active:cursor-grabbing",
        )}
        style={{
          height: AXIS_HEIGHT,
          pointerEvents: isScrubActive || canPanTimeline ? "auto" : "none",
        }}
      >
        <TimeAxisTicks
          formatTick={formatTick}
          showPlayhead={showPlayhead}
          timeToX={timeToX}
          canvasWidth={canvasWidth}
          playheadX={playheadX}
          visibleTicks={visibleTicks}
          playheadDotColor={playheadDotColor}
        />
      </div>
    </div>
  );
}

type TimelineStageProps = {
  status: SwimlaneCardStatus;
  lanes: SwimlaneAgent[];
  tasks: SwimlaneTask[];
  fitToWidth: boolean;
  showPlayhead: boolean;
  renderSource: ((source: string, state: { muted: boolean }) => ReactNode) | undefined;
  onTaskClick: ((task: SwimlaneTask) => void) | undefined;
  onTaskHover: ((task: SwimlaneTask | null) => void) | undefined;
  clipId: string;
  swimlaneTimeline: ReturnType<typeof useSwimlaneTimeline>;
  timeToX: (t: number) => number;
  canvasWidth: number;
  canPanTimeline: boolean;
  playheadX: number;
  scrollLeft: number;
  fadeLeft: boolean;
  swimlaneLayout: ReturnType<typeof useSwimlaneLayout>;
  lanesBodyHeight: number;
};

type TimelineTaskPillProps = {
  onTaskClick: ((task: SwimlaneTask) => void) | undefined;
  onTaskHover: ((task: SwimlaneTask | null) => void) | undefined;
  canPanTimeline: boolean;
  task: NormalizedSwimlaneTask;
  fillRatio: number;
  effStatus: SwimlaneTaskStatus;
  tone: SwimlaneTone;
  left: number;
  width: number;
  top: number;
  isInProgress: boolean;
  clipRightPct: number;
  statusWord: string;
  accessibleTaskName: string;
  renderPillInner: (muted: boolean) => JSX.Element;
  interactive: boolean;
  originalTask: SwimlaneTask;
};

function TimelineTaskPill({
  onTaskClick,
  onTaskHover,
  canPanTimeline,
  task,
  fillRatio,
  effStatus,
  tone,
  left,
  width,
  top,
  isInProgress,
  clipRightPct,
  statusWord,
  accessibleTaskName,
  renderPillInner,
  interactive,
  originalTask,
}: TimelineTaskPillProps) {
  return (
    <div
      data-task-pill="true"
      data-testid={`swimlane-task-${task.id}`}
      data-task-status={effStatus}
      data-tone={tone}
      title={task.meta ? `${task.label} — ${task.meta}` : task.label}
      role={interactive ? "button" : undefined}
      tabIndex={interactive ? 0 : undefined}
      aria-label={interactive ? accessibleTaskName : undefined}
      onClick={interactive ? () => onTaskClick?.(originalTask) : undefined}
      onKeyDown={
        interactive
          ? (e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                onTaskClick?.(originalTask);
              }
            }
          : undefined
      }
      onMouseEnter={onTaskHover ? () => onTaskHover(originalTask) : undefined}
      onMouseLeave={onTaskHover ? () => onTaskHover(null) : undefined}
      className={cn(
        "ui-asc-focus absolute z-[6] rounded-[9px]",
        interactive && "ui-asc-pill-btn cursor-pointer transition-[filter] duration-150",
        !interactive && canPanTimeline && "cursor-grab active:cursor-grabbing",
      )}
      style={{ left, top, width, height: PILL_HEIGHT }}
    >
      {!interactive && (
        <span className="sr-only">
          {`, ${statusWord}`}
          {task.meta ? ` — ${task.meta}` : ""}
        </span>
      )}

      <div
        aria-hidden={interactive ? "true" : undefined}
        className="absolute inset-0 rounded-[9px]"
        style={{
          backgroundColor: "var(--asc-pill-pending-bg)",
          border: "1px solid var(--asc-pill-pending-border)",
          color: "var(--asc-pill-pending-ink)",
        }}
      >
        {renderPillInner(true)}
      </div>

      {fillRatio > 0 && (
        <PillProgressFill
          fillRatio={fillRatio}
          clipRightPct={clipRightPct}
          renderPillInner={renderPillInner}
        />
      )}

      {isInProgress && (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute bottom-[2px] top-[2px] z-[8] w-[2.5px] rounded-full"
          style={{
            left: `calc(${(fillRatio * 100).toFixed(3)}% - 1.25px)`,
            backgroundColor:
              effStatus === "paused" ? "var(--asc-playhead-paused)" : "var(--asc-tone-pill-edge)",
          }}
        />
      )}
    </div>
  );
}

function TimelineStage({
  status,
  lanes,
  tasks,
  fitToWidth,
  showPlayhead,
  renderSource,
  onTaskClick,
  onTaskHover,
  clipId,
  swimlaneTimeline,
  timeToX,
  canvasWidth,
  canPanTimeline,
  playheadX,
  scrollLeft,
  fadeLeft,
  swimlaneLayout,
  lanesBodyHeight,
}: TimelineStageProps) {
  const { labels, currentTime, normalizedTasks } = swimlaneTimeline;
  const { packed, laneIndexMap, pillLayout } = swimlaneLayout;

  const { pillBoxes, connectors, visibleTicks } = pillLayout;

  return (
    <div className="relative h-full" style={{ width: canvasWidth }}>
      {visibleTicks.map((t) => (
        <div
          key={`grid-${t}`}
          aria-hidden="true"
          className="pointer-events-none absolute bottom-[4px] top-0 w-px"
          style={{
            left: timeToX(t),
            backgroundColor: "var(--asc-gridline)",
          }}
        />
      ))}

      <HandoffConnectors
        clipId={clipId}
        canvasWidth={canvasWidth}
        playheadX={playheadX}
        connectors={connectors}
        lanesBodyHeight={lanesBodyHeight}
      />

      <ActiveConnectors
        clipId={clipId}
        canvasWidth={canvasWidth}
        playheadX={playheadX}
        connectors={connectors}
        lanesBodyHeight={lanesBodyHeight}
      />

      {normalizedTasks.map((task) => {
        const rowIdx = laneIndexMap.get(task.laneId);
        const centerY = packed.taskCenterY.get(task.id);
        if (rowIdx === undefined || centerY === undefined) return null;
        const lane = lanes[rowIdx]!;
        const fillRatio = computeTaskFillRatio(task, currentTime);
        const effStatus = resolveTaskEffectiveStatus(task, currentTime);
        const isError = effStatus === "error";
        const tone: SwimlaneTone = isError ? "rose" : (task.tone ?? resolveLaneTone(lane, rowIdx));

        const box = pillBoxes.get(task.id);
        const left = box?.left ?? timeToX(task.start);
        const width = box?.width ?? Math.max(MIN_TASK_WIDTH, timeToX(task.end) - left);
        const top = centerY - PILL_HEIGHT / 2;
        const hiddenLeft = fitToWidth ? 0 : scrollLeft + (fadeLeft ? 22 : 0) - left;
        const labelRoom = 30 + (task.icon || task.source ? 21 : 0) + task.label.length * LABEL_CHAR_WIDTH;
        const labelShift = clampValue(hiddenLeft, 0, Math.max(0, width - labelRoom));
        const isInProgress = fillRatio > 0.005 && fillRatio < 0.995;
        const clipRightPct = (1 - fillRatio) * 100;
        const statusWord = labels.statusSuffix[effStatus];
        const accessibleTaskName = task.meta
          ? `${task.label}, ${statusWord} — ${task.meta}`
          : `${task.label}, ${statusWord}`;

        const hasMark = Boolean(task.icon || task.source);
        const showLabel = width - 20 - (hasMark ? 21 : 0) >= MIN_LABEL_ROOM;
        const showMark = hasMark && (showLabel || width >= MIN_TASK_WIDTH);
        const renderPillInner = (muted: boolean) => (
          <PillContent
            renderSource={renderSource}
            task={task}
            labelShift={labelShift}
            showLabel={showLabel}
            showMark={showMark}
            muted={muted}
          />
        );

        const interactive = Boolean(onTaskClick);
        const originalTask = tasks.find((orig) => orig.id === task.id) ?? task;

        return (
          <TimelineTaskPill
            key={task.id}
            onTaskClick={onTaskClick}
            onTaskHover={onTaskHover}
            canPanTimeline={canPanTimeline}
            task={task}
            fillRatio={fillRatio}
            effStatus={effStatus}
            tone={tone}
            left={left}
            width={width}
            top={top}
            isInProgress={isInProgress}
            clipRightPct={clipRightPct}
            statusWord={statusWord}
            accessibleTaskName={accessibleTaskName}
            renderPillInner={renderPillInner}
            interactive={interactive}
            originalTask={originalTask}
          />
        );
      })}

      {showPlayhead && <PlayheadLine status={status} playheadX={playheadX} />}
    </div>
  );
}

function renderJumpToLive(
  reducedMotion: boolean,
  labels: SwimlaneLabels,
  jumpToPlayhead: () => void,
  playheadDotColor: "var(--asc-playhead-error)" | "var(--asc-playhead-paused)" | "var(--asc-playhead)",
) {
  return (
    <motion.button
      type="button"
      data-jump-live="true"
      data-testid="swimlane-jump-live"
      onClick={jumpToPlayhead}
      initial={reducedMotion ? false : { opacity: 0, scale: 0.92 }}
      animate={{ opacity: 1, scale: 1 }}
      exit={{ opacity: 0, scale: 0.94 }}
      transition={{ duration: 0.14 }}
      className="ui-asc-focus absolute right-[6px] top-[2px] z-30 inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium text-[var(--asc-ink)] shadow-sm cursor-pointer select-none"
      style={{
        backgroundColor: "var(--asc-jump-bg)",
        border: "1px solid var(--asc-jump-border)",
      }}
    >
      <span
        aria-hidden="true"
        className="h-[5px] w-[5px] rounded-full"
        style={{ backgroundColor: playheadDotColor }}
      />
      <span>{labels.jumpToLive}</span>
    </motion.button>
  );
}

type RenderCompactRowOptions = {
  status: SwimlaneCardStatus;
  lanes: SwimlaneAgent[];
  uid: string;
  reducedMotion: boolean;
  labels: SwimlaneLabels;
  isMorphing: boolean;
  swimlaneLayout: ReturnType<typeof useSwimlaneLayout>;
  sharedTransition:
    { type: "spring"; stiffness: number; damping: number; mass: number } | { duration: number };
  layoutDep: string;
};

function renderCompactRow({
  status,
  lanes,
  uid,
  reducedMotion,
  labels,
  isMorphing,
  swimlaneLayout,
  sharedTransition,
  layoutDep,
}: RenderCompactRowOptions) {
  const { activeLaneIndex, activeLane, runtimeLabel, cardPresentation } = swimlaneLayout;

  const { renderLaneGlyph, compactAvatars, overflowAvatarCount } = cardPresentation;

  return (
    <motion.div
      key="compact-body"
      data-testid="swimlane-compact-row"
      initial={reducedMotion ? false : { opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={reducedMotion ? { opacity: 0 } : { opacity: 0 }}
      transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
      className="flex items-center justify-between gap-3 pt-[13px]"
    >
      <div className="flex min-w-0 items-center gap-[10px]">
        {activeLane && (
          <AnimatePresence mode="wait" initial={false}>
            <motion.div
              key={activeLane.id}
              initial={
                reducedMotion ? false : isMorphing ? { opacity: 1 } : { opacity: 0, filter: "blur(4px)" }
              }
              animate={{ opacity: 1, filter: "blur(0px)" }}
              exit={
                reducedMotion
                  ? { opacity: 0 }
                  : isMorphing
                    ? { opacity: 0 }
                    : { opacity: 0, filter: "blur(4px)" }
              }
              transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
              className="flex min-w-0 items-center gap-[10px]"
            >
              <span className="inline-flex h-[24px] w-[24px] shrink-0 items-center justify-center">
                <motion.span
                  layoutId={reducedMotion ? undefined : `${uid}-lane-icon-${activeLane.id}`}
                  layoutDependency={layoutDep}
                  transition={sharedTransition}
                  className="inline-flex items-center justify-center"
                >
                  {renderLaneGlyph(activeLane, activeLaneIndex, {
                    size: 16,
                    animate: status === "running",
                  })}
                </motion.span>
              </span>

              <span
                data-testid="swimlane-compact-active-agent"
                className={cn(
                  "truncate text-[14.5px] font-[480] leading-none tracking-[-0.01em]",
                  status === "running" ? "ui-asc-shimmer" : "text-[var(--asc-ink)]",
                )}
              >
                {activeLane.name}
              </span>
            </motion.div>
          </AnimatePresence>
        )}
      </div>

      <div className="flex shrink-0 items-center gap-[12px]">
        <motion.span
          layoutId={reducedMotion ? undefined : `${uid}-runtime`}
          layoutDependency={layoutDep}
          transition={sharedTransition}
          data-testid="swimlane-compact-runtime"
          className="inline-flex items-center gap-[6px] text-[14px] font-[480] tabular-nums text-[var(--asc-muted)]"
        >
          <RuntimeClockIcon size={16} />
          <span>{runtimeLabel}</span>
        </motion.span>

        <div
          role="group"
          aria-label={labels.participantsGroup(lanes.length)}
          className="flex items-center select-none"
        >
          {compactAvatars.map((lane, idx) => {
            const isThisActive = activeLane?.id === lane.id;
            return (
              <div
                key={lane.id}
                className="relative"
                style={{ marginLeft: idx === 0 ? 0 : -6, zIndex: idx + 1 }}
              >
                <div
                  className="inline-flex h-[28px] w-[28px] items-center justify-center rounded-full transition-transform duration-150 hover:-translate-y-[1.5px]"
                  style={{
                    backgroundColor: "var(--asc-avatar-bg)",
                    border: "1.25px solid var(--asc-avatar-border)",
                  }}
                >
                  <span className="sr-only">{lane.name}</span>
                  {isThisActive ? (
                    <motion.span
                      initial={reducedMotion || !isMorphing ? false : { opacity: 0, scale: 0.72 }}
                      animate={{ opacity: 1, scale: 1 }}
                      transition={{ duration: 0.2 }}
                      className="inline-flex items-center justify-center"
                    >
                      {renderLaneGlyph(lane, idx, { size: 12, animate: false })}
                    </motion.span>
                  ) : (
                    <motion.span
                      layoutId={reducedMotion ? undefined : `${uid}-lane-icon-${lane.id}`}
                      layoutDependency={layoutDep}
                      transition={sharedTransition}
                      className="inline-flex items-center justify-center"
                    >
                      {renderLaneGlyph(lane, idx, { size: 12, animate: false })}
                    </motion.span>
                  )}
                </div>
              </div>
            );
          })}

          {overflowAvatarCount > 0 && (
            <div
              className="inline-flex h-[28px] w-[28px] items-center justify-center rounded-full text-[11px] font-medium tabular-nums text-[var(--asc-muted)]"
              style={{
                marginLeft: -6,
                zIndex: compactAvatars.length + 1,
                backgroundColor: "var(--asc-avatar-bg)",
                border: "1.25px solid var(--asc-avatar-border)",
              }}
            >
              <span aria-hidden="true">+{overflowAvatarCount}</span>
              <span className="sr-only">{overflowAvatarCount} additional lanes</span>
            </div>
          )}
        </div>
      </div>
    </motion.div>
  );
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

function useSwimlaneTimeline({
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

function useSwimlaneLayout({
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

type SwimlaneCardHeaderProps = {
  title: string;
  subtitle: string | undefined;
  icon: ReactNode;
  iconTone: SwimlaneTone;
  status: SwimlaneCardStatus;
  progressVariant: SwimlaneProgressVariant;
  showProgress: boolean;
  showPercentage: boolean;
  showStatusBadge: boolean;
  menuItems: SwimlaneMenuItem[] | undefined;
  onMenuClick: (() => void) | undefined;
  headerActions: ReactNode;
  collapsible: boolean;
  theme: "auto" | "light" | "dark";
  bodyId: string;
  swimlaneTimeline: ReturnType<typeof useSwimlaneTimeline>;
  shouldShowMenu: boolean;
  resolvedProgress: number;
  menuOpen: boolean;
  setMenuOpen: Dispatch<SetStateAction<boolean>>;
};

function SwimlaneCardHeader({
  title,
  subtitle,
  icon,
  iconTone,
  status,
  progressVariant,
  showProgress,
  showPercentage,
  showStatusBadge,
  menuItems,
  onMenuClick,
  headerActions,
  collapsible,
  theme,
  bodyId,
  swimlaneTimeline,
  shouldShowMenu,
  resolvedProgress,
  menuOpen,
  setMenuOpen,
}: SwimlaneCardHeaderProps) {
  const { labels, isExpanded, toggleExpanded, laneHover } = swimlaneTimeline;

  return (
    <div className="flex items-center justify-between gap-2">
      {collapsible ? (
        <ExpandToggle
          title={title}
          subtitle={subtitle}
          icon={icon}
          iconTone={iconTone}
          status={status}
          showStatusBadge={showStatusBadge}
          bodyId={bodyId}
          isExpanded={isExpanded}
          toggleExpanded={toggleExpanded}
        />
      ) : (
        <HeaderSummary title={title} subtitle={subtitle} icon={icon} iconTone={iconTone} status={status} />
      )}

      {(showProgress || showPercentage) && (
        <HeaderStatus
          title={title}
          iconTone={iconTone}
          progressVariant={progressVariant}
          showProgress={showProgress}
          showPercentage={showPercentage}
          collapsible={collapsible}
          labels={labels}
          toggleExpanded={toggleExpanded}
          resolvedProgress={resolvedProgress}
        />
      )}

      {(headerActions || shouldShowMenu) && (
        <HeaderActionsMenu
          menuItems={menuItems}
          onMenuClick={onMenuClick}
          headerActions={headerActions}
          theme={theme}
          labels={labels}
          laneHover={laneHover}
          menuOpen={menuOpen}
          setMenuOpen={setMenuOpen}
        />
      )}
    </div>
  );
}

type SwimlaneViewportProps = {
  status: SwimlaneCardStatus;
  lanes: SwimlaneAgent[];
  tasks: SwimlaneTask[];
  fitToWidth: boolean;
  showPlayhead: boolean;
  renderSource: ((source: string, state: { muted: boolean }) => ReactNode) | undefined;
  onTaskClick: ((task: SwimlaneTask) => void) | undefined;
  onTaskHover: ((task: SwimlaneTask | null) => void) | undefined;
  clipId: string;
  swimlaneTimeline: ReturnType<typeof useSwimlaneTimeline>;
  viewportRef: RefObject<HTMLDivElement | null>;
  timeToX: (t: number) => number;
  canvasWidth: number;
  canPanTimeline: boolean;
  playheadX: number;
  scrollLeft: number;
  handleViewportScroll: () => void;
  fadeLeft: boolean;
  fadeRight: boolean;
  swimlaneLayout: ReturnType<typeof useSwimlaneLayout>;
  lanesBodyHeight: number;
};

function SwimlaneViewport({
  status,
  lanes,
  tasks,
  fitToWidth,
  showPlayhead,
  renderSource,
  onTaskClick,
  onTaskHover,
  clipId,
  swimlaneTimeline,
  viewportRef,
  timeToX,
  canvasWidth,
  canPanTimeline,
  playheadX,
  scrollLeft,
  handleViewportScroll,
  fadeLeft,
  fadeRight,
  swimlaneLayout,
  lanesBodyHeight,
}: SwimlaneViewportProps) {
  return (
    <div
      ref={viewportRef}
      data-testid="swimlane-timeline-viewport"
      data-fade-left={fadeLeft ? "true" : "false"}
      data-fade-right={fadeRight ? "true" : "false"}
      onScroll={handleViewportScroll}
      className={cn(
        "ui-asc-viewport ui-asc-scroll-x relative min-w-0 flex-1",
        canPanTimeline && "cursor-grab active:cursor-grabbing select-none",
      )}
      style={{ height: lanesBodyHeight }}
    >
      <TimelineStage
        status={status}
        lanes={lanes}
        tasks={tasks}
        fitToWidth={fitToWidth}
        showPlayhead={showPlayhead}
        renderSource={renderSource}
        onTaskClick={onTaskClick}
        onTaskHover={onTaskHover}
        clipId={clipId}
        swimlaneTimeline={swimlaneTimeline}
        timeToX={timeToX}
        canvasWidth={canvasWidth}
        canPanTimeline={canPanTimeline}
        playheadX={playheadX}
        scrollLeft={scrollLeft}
        fadeLeft={fadeLeft}
        swimlaneLayout={swimlaneLayout}
        lanesBodyHeight={lanesBodyHeight}
      />
    </div>
  );
}

export function AgentSwimlaneCard({
  title,
  subtitle,
  icon,
  iconTone = "blue",
  status = "running",
  lanes,
  tasks,
  handoffs = EMPTY_HANDOFFS,
  currentTime: currentTimeProp,
  totalDuration: totalDurationProp,
  startedAt,
  live = false,
  playbackRate = 1,
  loop = false,
  loopStart = 0,
  progress: progressProp,
  progressVariant = "spectrum",
  showProgress = true,
  showPercentage = true,
  showStatusBadge = true,
  menuItems,
  onMenuClick,
  showMenu: showMenuProp,
  headerActions,
  collapsible = true,
  defaultExpanded = true,
  expanded: expandedProp,
  onExpandedChange,
  activeLaneId: activeLaneIdProp,
  maxCompactAvatars = 4,
  maxVisibleLanes,
  pixelsPerSecond = 22,
  fitToWidth = false,
  tickInterval: tickIntervalProp,
  formatTick = formatSwimlaneTick,
  showPlayhead = true,
  autoFollowPlayhead = true,
  interactiveTimeline = true,
  scrubbable = false,
  onSeek,
  laneHeight = 44,
  priority,
  runtimeSeconds: runtimeSecondsProp,
  formatRuntime = formatSwimlaneRuntime,
  handoffsMetric,
  stepsMetric,
  metrics,
  hiddenMetrics,
  showFooter = true,
  footer,
  renderSource,
  labels: labelsProp,
  variant = "elevated",
  theme = "auto",
  hoveredLaneId: hoveredLaneIdProp,
  onTaskClick,
  onTaskHover,
  onLaneClick,
  onLaneHover,
  className,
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
  const { labels, totalDuration, isExpanded, currentTime, hoveredLaneId, isMorphing, laneHover } =
    swimlaneTimeline;
  const {
    handleLaneEnter,
    handleLaneLeave,
    measuredBodyHeight,
    bodyMeasureRef,
    shouldShowMenu,
    viewportRef,
    viewportWidth,
  } = laneHover;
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
  const {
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
  } = useTimelineNavigation({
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
  const { handleAxisPointerDown, handleAxisPointerMove, handleAxisPointerEnd } = axisScrub;
  const fadeLeft = !fitToWidth && scrollLeft > 2;
  const fadeRight = !fitToWidth && maxScrollLeft - scrollLeft > 2;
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
  const {
    packed,
    laneIndexMap,
    visibleTicks,
    resolvedProgress,
    activeLaneId,
    isLaneActive,
    cardPresentation,
  } = swimlaneLayout;
  const { renderLaneGlyph, resolvedFooterMetrics, playheadDotColor, surfaceStyle } = cardPresentation;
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
  return (
    <LayoutGroup id={uid}>
      <section
        aria-label={title}
        data-testid="agent-swimlane-card"
        data-expanded={isExpanded ? "true" : "false"}
        data-status={status}
        data-variant={variant}
        data-theme={theme === "auto" ? undefined : theme}
        className={cn(
          "ui-asc relative w-full min-w-0 font-sans text-[var(--asc-ink)] transition-colors duration-200",
          className,
        )}
        style={{
          borderRadius: 22,
          ...surfaceStyle,
        }}
      >
        <div className="px-[18px] py-[16px]">
          <SwimlaneCardHeader
            title={title}
            subtitle={subtitle}
            icon={icon}
            iconTone={iconTone}
            status={status}
            progressVariant={progressVariant}
            showProgress={showProgress}
            showPercentage={showPercentage}
            showStatusBadge={showStatusBadge}
            menuItems={menuItems}
            onMenuClick={onMenuClick}
            headerActions={headerActions}
            collapsible={collapsible}
            theme={theme}
            bodyId={bodyId}
            swimlaneTimeline={swimlaneTimeline}
            shouldShowMenu={shouldShowMenu}
            resolvedProgress={resolvedProgress}
            menuOpen={menuOpen}
            setMenuOpen={setMenuOpen}
          />

          <motion.div
            id={bodyId}
            className="relative"
            animate={
              reducedMotion || measuredBodyHeight === "auto" ? undefined : { height: measuredBodyHeight }
            }
            transition={reducedMotion ? { duration: 0 } : MORPH_SPRING}
            style={{
              overflow: isMorphing ? "hidden" : "visible",
            }}
          >
            <div ref={bodyMeasureRef}>
              <AnimatePresence mode="popLayout" initial={false}>
                {isExpanded ? (
                  <motion.div
                    key="expanded-body"
                    initial={reducedMotion ? false : { opacity: 0 }}
                    animate={{ opacity: 1 }}
                    exit={reducedMotion ? { opacity: 0 } : { opacity: 0 }}
                    transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
                    className="pt-[14px]"
                  >
                    <div
                      data-testid="swimlane-stage"
                      data-panning={isPanning ? "true" : undefined}
                      onClickCapture={handleStageClickCapture}
                      onDragStart={canPanTimeline ? (e) => e.preventDefault() : undefined}
                      onPointerDown={handleStagePointerDown}
                      onPointerMove={handleStagePointerMove}
                      onPointerUp={handleStagePointerEnd}
                      onPointerCancel={handleStagePointerEnd}
                      onLostPointerCapture={handleStagePointerEnd}
                      className={cn(
                        "relative",
                        canPanTimeline && "select-none",
                        isPanning && "ui-asc-panning",
                      )}
                    >
                      {isScrubActive ? (
                        <div
                          aria-hidden="true"
                          data-scrub-axis="true"
                          data-testid="swimlane-scrub-pad-top"
                          onPointerDown={handleAxisPointerDown}
                          onPointerMove={handleAxisPointerMove}
                          onPointerUp={handleAxisPointerEnd}
                          onPointerCancel={handleAxisPointerEnd}
                          onLostPointerCapture={handleAxisPointerEnd}
                          className="absolute -top-[10px] left-[36px] right-0 h-[10px] cursor-ew-resize"
                        />
                      ) : canPanTimeline ? (
                        <div
                          aria-hidden="true"
                          data-testid="swimlane-pan-pad-top"
                          className="absolute -top-[10px] left-[36px] -right-[10px] h-[10px] cursor-grab active:cursor-grabbing"
                        />
                      ) : null}
                      {canPanTimeline && (
                        <>
                          <div
                            aria-hidden="true"
                            data-testid="swimlane-pan-pad-bottom"
                            className="absolute -bottom-[10px] left-[36px] -right-[10px] h-[10px] cursor-grab active:cursor-grabbing"
                          />
                          <div
                            aria-hidden="true"
                            className="absolute bottom-0 -right-[10px] top-0 w-[10px] cursor-grab active:cursor-grabbing"
                          />
                        </>
                      )}

                      <TimelineAxis
                        formatTick={formatTick}
                        showPlayhead={showPlayhead}
                        swimlaneTimeline={swimlaneTimeline}
                        timeToX={timeToX}
                        canvasWidth={canvasWidth}
                        canPanTimeline={canPanTimeline}
                        playheadX={playheadX}
                        axisScrollRef={axisScrollRef}
                        handleAxisScroll={handleAxisScroll}
                        isScrubActive={isScrubActive}
                        axisScrub={axisScrub}
                        fadeLeft={fadeLeft}
                        fadeRight={fadeRight}
                        visibleTicks={visibleTicks}
                        playheadDotColor={playheadDotColor}
                      />

                      <div
                        ref={verticalScrollRef}
                        onScroll={(e) => setVerticalScrollTop(e.currentTarget.scrollTop)}
                        className="relative flex items-start"
                        style={
                          lanesScrollMaxHeight
                            ? { maxHeight: lanesScrollMaxHeight, overflowY: "auto", overflowX: "hidden" }
                            : undefined
                        }
                      >
                        <LaneRail
                          lanes={lanes}
                          onLaneClick={onLaneClick}
                          uid={uid}
                          tooltipId={tooltipId}
                          reducedMotion={reducedMotion}
                          swimlaneTimeline={swimlaneTimeline}
                          handleLaneEnter={handleLaneEnter}
                          handleLaneLeave={handleLaneLeave}
                          packed={packed}
                          isLaneActive={isLaneActive}
                          renderLaneGlyph={renderLaneGlyph}
                          sharedTransition={sharedTransition}
                          layoutDep={layoutDep}
                          tooltipVisible={tooltipVisible}
                        />

                        <SwimlaneViewport
                          status={status}
                          lanes={lanes}
                          tasks={tasks}
                          fitToWidth={fitToWidth}
                          showPlayhead={showPlayhead}
                          renderSource={renderSource}
                          onTaskClick={onTaskClick}
                          onTaskHover={onTaskHover}
                          clipId={clipId}
                          swimlaneTimeline={swimlaneTimeline}
                          viewportRef={viewportRef}
                          timeToX={timeToX}
                          canvasWidth={canvasWidth}
                          canPanTimeline={canPanTimeline}
                          playheadX={playheadX}
                          scrollLeft={scrollLeft}
                          handleViewportScroll={handleViewportScroll}
                          fadeLeft={fadeLeft}
                          fadeRight={fadeRight}
                          swimlaneLayout={swimlaneLayout}
                          lanesBodyHeight={lanesBodyHeight}
                        />
                      </div>

                      <AnimatePresence>
                        {autoFollowPlayhead &&
                          userPanned &&
                          showPlayhead &&
                          !fitToWidth &&
                          renderJumpToLive(reducedMotion, labels, jumpToPlayhead, playheadDotColor)}
                      </AnimatePresence>

                      <LaneTooltip
                        tooltipId={tooltipId}
                        reducedMotion={reducedMotion}
                        hoveredLane={hoveredLane}
                        tooltipTop={tooltipTop}
                        tooltipVisible={tooltipVisible}
                      />
                    </div>

                    {showFooter && (footer || resolvedFooterMetrics.length > 0) && (
                      <MetricsFooter
                        footer={footer}
                        uid={uid}
                        reducedMotion={reducedMotion}
                        resolvedFooterMetrics={resolvedFooterMetrics}
                        sharedTransition={sharedTransition}
                        layoutDep={layoutDep}
                      />
                    )}
                  </motion.div>
                ) : (
                  renderCompactRow({
                    status,
                    lanes,
                    uid,
                    reducedMotion,
                    labels,
                    isMorphing,
                    swimlaneLayout,
                    sharedTransition,
                    layoutDep,
                  })
                )}
              </AnimatePresence>
            </div>
          </motion.div>
        </div>
      </section>
    </LayoutGroup>
  );
}
