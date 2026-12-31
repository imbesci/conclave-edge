import type { ReactNode } from "react";
import type {
  SwimlaneTone,
  SwimlaneCardStatus,
  SwimlaneAgent,
  SwimlaneTask,
  SwimlaneHandoff,
  SwimlaneProgressVariant,
  SwimlaneMenuItem,
  SwimlanePriorityConfig,
  SwimlaneMetric,
  SwimlaneDefaultMetricId,
  SwimlaneLabels,
  SwimlaneCardVariant,
} from "./swimlane-types";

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
