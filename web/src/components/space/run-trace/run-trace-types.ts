import type { StreamDraft, Artifact } from "@/lib/api";
import type { RunStep, SubagentInfo } from "@/lib/run-steps";
import type { RunOutcome } from "@/lib/thinking-adapter";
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
