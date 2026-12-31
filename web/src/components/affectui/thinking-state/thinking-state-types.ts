import type { ReactNode } from "react";
import type { SourceChipItem } from "../source-badge/source-badge-types";

export type ThinkingSource = SourceChipItem;
export type ThinkingStepStatus = "pending" | "active" | "done" | "error";

export type ThinkingStepKind = "default" | "search";

export type ThinkingStep = {
  id: string;
  label: string;
  announcement?: string;
  status: ThinkingStepStatus;
  kind?: ThinkingStepKind;
  icon?: ReactNode;
  sources?: ThinkingSource[];
  detail?: string;
  maxVisibleSources?: number;
};

export type ThinkingStateStatus = "thinking" | "done" | "error";

export type ThinkingStateVariant = "minimal" | "panel";
