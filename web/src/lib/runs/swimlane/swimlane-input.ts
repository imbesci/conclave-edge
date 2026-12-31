import type { AgentSwimlaneCardProps } from "@/components/affectui/swimlane/agent-swimlane-card-props";
import type {
  SwimlaneCardStatus,
  SwimlaneAgent,
  SwimlaneTask,
  SwimlaneHandoff,
} from "@/components/affectui/swimlane/swimlane-types";
import type { StreamDraft, Artifact } from "@/lib/api";
import type { SubagentInfo } from "../steps/nested-steps";
import type { RunStep } from "../steps/run-step";

export type SwimlaneDraft = Pick<
  StreamDraft,
  "phase" | "writing" | "updatedAt" | "started_at" | "serverClockOffsetMs"
> & {
  text?: string;
};

export type RunSwimlaneInput = {
  rootTaskId: string;
  prompt?: string | null;
  steps: RunStep[];
  subagents?: SubagentInfo[];
  draft?: SwimlaneDraft;
  startedAt?: string | number;
  durationMs?: number;
  endedAt?: string | number | null;
  runStatus: "running" | "done" | "failed" | "cancelled";
  hasPendingApproval?: boolean;
  pendingApprovalTaskIds?: string[];
  files?: Artifact[];
  nowMs?: number;
  clockOffsetMs?: number;
  fittedWidth?: number;
};
export type Fraction = { completed: number; total: number };

export type RunSwimlane = Pick<AgentSwimlaneCardProps, "subtitle" | "pixelsPerSecond"> & {
  title: string;
  status: SwimlaneCardStatus;
  statusLabel: "running" | "waiting" | "done" | "failed" | "stopped";
  asks: boolean;
  lanes: SwimlaneAgent[];
  tasks: SwimlaneTask[];
  handoffs: SwimlaneHandoff[];
  startedAt: number;
  currentTime: number;
  totalDuration: number;
  runtimeSeconds: number;
  fitToWidth: boolean;
  handoffsMetric?: Fraction;
  activeLaneId: string;
};
