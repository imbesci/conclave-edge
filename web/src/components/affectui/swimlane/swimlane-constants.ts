import type { AgentGlyphPreset, SwimlaneLabels, SwimlaneTone } from "./swimlane-types";

export const MIN_TASK_WIDTH = 28;
export const RIGHT_END_PAD = 64;
export const AXIS_HEIGHT = 26;
export const PILL_HEIGHT = 32;
export const LEFT_ORIGIN_PAD = 26;
export const SWIMLANE_CHROME_WIDTH = 2 * 18 + 36;
export const SWIMLANE_FIT_INSET = LEFT_ORIGIN_PAD + 24;
export const DEFAULT_LABELS: SwimlaneLabels = {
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
export const DEFAULT_TONE_ORDER: SwimlaneTone[] = [
  "blue",
  "purple",
  "emerald",
  "amber",
  "cyan",
  "rose",
  "indigo",
  "slate",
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
export const MORPH_SPRING = {
  type: "spring" as const,
  stiffness: 350,
  damping: 33,
  mass: 0.88,
};
