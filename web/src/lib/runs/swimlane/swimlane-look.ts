import type {
  SwimlaneTone,
  AgentGlyphPreset,
  SwimlaneAgent,
  SwimlaneHandoff,
  SwimlaneTaskStatus,
} from "@/components/affectui/swimlane/swimlane-types";
import type { SubagentStatus } from "../steps/nested-steps";

export const TONES: SwimlaneTone[] = ["purple", "emerald", "amber", "cyan", "indigo", "rose", "slate"];
export const GLYPHS: AgentGlyphPreset[] = ["bridge", "funnel", "diamond", "corners", "grid", "bars", "spark"];
export const SAME = 0.05;
export const AHEAD_WIDTH = 200;
export const AHEAD_SHARE = 0.04;
export const FITTED_WIDTH = 438;
export const LIVE_SCALES: readonly (readonly [upToSec: number, pixelsPerSecond: number])[] = [
  [180, 16],
  [480, 8],
  [1200, 4],
  [3600, 2],
];
export const LABEL_WIDTH = 208;
export const LABEL_PADDING = 30;
export const LABEL_MARK = 21;
export const LABEL_CHAR = 7.2;
export const PILL_STATUS: Record<SubagentStatus, SwimlaneTaskStatus> = {
  running: "active",
  waiting: "paused",
  queued: "pending",
  done: "done",
  failed: "error",
};
export const LANE_STATUS: Record<SubagentStatus, SwimlaneAgent["status"]> = {
  running: "active",
  waiting: "active",
  queued: "idle",
  done: "done",
  failed: "error",
};
export const HANDOFF_STATUS: Record<SubagentStatus, SwimlaneHandoff["status"]> = {
  running: "active",
  waiting: "active",
  queued: "pending",
  done: "done",
  failed: "error",
};
