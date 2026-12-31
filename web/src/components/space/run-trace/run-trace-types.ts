import type { StreamDraft, Artifact } from "@/lib/api";
import type { SubagentInfo } from "@/lib/runs/steps/nested-steps";
import type { RunStep } from "@/lib/runs/steps/run-step";
import type { RunOutcome } from "@/lib/runs/thinking/build-thinking-steps";
import type { ReactNode } from "react";

export type OpenSteps = {
  isOpen: (id: string) => boolean;
  setOpen: (id: string, open: boolean) => void;
};
export type RunThinkingTraceProps = {
  steps: RunStep[];
  rootTaskId?: string;
  subagents?: SubagentInfo[];
  draft?: StreamDraft;
  files?: Artifact[];
  startedAt?: string;
  durationMs?: number;
  isActive: boolean;
  runOutcome?: RunOutcome;
  stoppedLabel?: string | null;
  onDetails?: () => void;
  onCancel?: () => void;
  extraActions?: ReactNode;
  lazyExpandable?: boolean;
  loadingSteps?: boolean;
  stepsUnavailable?: boolean;
  onOpenChange?: (open: boolean) => void;
};
