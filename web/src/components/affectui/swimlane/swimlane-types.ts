import type { ReactNode } from "react";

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
export type NormalizedSwimlaneTask = Omit<SwimlaneTask, "start" | "end"> & {
  start: number;
  end: number;
  openEnded: boolean;
};
export type PackedLaneLayout = {
  taskSubTrack: Map<string, number>;
  laneTrackCount: Map<string, number>;
  laneTops: number[];
  laneHeights: number[];
  laneIconCenters: number[];
  taskCenterY: Map<string, number>;
  totalLanesHeight: number;
};
export type ComputedConnector = {
  key: string;
  path: string;
  anchorX: number;
  anchorY: number;
  statusOverride?: "pending" | "active" | "done" | "error";
};
export type UseCardSettingsOptions = {
  tasks: SwimlaneTask[];
  totalDurationProp: number | undefined;
  playbackRate: number;
  loopStart: number;
  laneHeight: number;
  labelsProp: Partial<SwimlaneLabels> | undefined;
};
