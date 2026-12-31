import { useReducedMotion } from "motion/react";
import { useId, useMemo, type ReactNode } from "react";
import { type SourceProviderId } from "../source-badge/source-badge-types";
import "./thinking-state.css";
import type {
  ThinkingSource,
  ThinkingStateStatus,
  ThinkingStateVariant,
  ThinkingStep,
} from "./thinking-state-types";
import { useThinkingHeader } from "./useThinkingHeader";
import { useOpenState } from "./useOpenState";
import { dedupeSources, normalizePositiveInt } from "./thinking-state-helpers";
import { renderThinkingCard } from "./render-thinking-card";

export type { SourceProviderId };

export type ThinkingStateProps = {
  status?: ThinkingStateStatus;
  title?: string;
  doneLabel?: string | ((seconds: number) => string);
  errorLabel?: string;
  steps: ThinkingStep[];
  startedAt?: number | string;
  durationMs?: number;
  elapsedSeconds?: number;
  showTimer?: boolean;
  headerMeta?: ReactNode;
  announce?: boolean;
  variant?: ThinkingStateVariant;
  collapsible?: boolean;
  defaultOpen?: boolean;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  collapseOnDone?: boolean;
  maxVisibleSources?: number;
  onSourceClick?: (source: ThinkingSource, step: ThinkingStep) => void;
  actions?: ReactNode;
  children?: ReactNode;
  className?: string;
};

function resolveStatus(
  statusProp: ThinkingStateStatus | undefined,
  steps: ThinkingStep[],
): ThinkingStateStatus {
  if (statusProp) return statusProp;
  if (steps.some((s) => s.status === "error")) return "error";
  return "thinking";
}

export function ThinkingState({
  status: statusProp,
  title = "Thinking",
  doneLabel = "Thought",
  errorLabel = "Stopped",
  steps,
  startedAt,
  durationMs,
  elapsedSeconds: elapsedSecondsProp,
  showTimer = true,
  headerMeta,
  announce = true,
  variant = "minimal",
  collapsible = true,
  defaultOpen = true,
  open: openProp,
  onOpenChange,
  collapseOnDone = false,
  maxVisibleSources: maxVisibleSourcesProp = 4,
  onSourceClick,
  actions,
  children,
  className,
}: ThinkingStateProps) {
  const bodyId = useId();
  const reducedMotion = Boolean(useReducedMotion());
  const status = resolveStatus(statusProp, steps);
  const isThinking = status === "thinking";
  const isDone = status === "done";
  const isError = status === "error";
  const maxVisibleSources = normalizePositiveInt(maxVisibleSourcesProp, 4);
  const { openState, setOpenState, anchorMs, capturedSeconds } = useOpenState({
    startedAt,
    defaultOpen,
    openProp,
    onOpenChange,
    collapseOnDone,
    status,
    isThinking,
  });
  const hasSteps = steps.length > 0;
  const hasBody = hasSteps || Boolean(children);
  const canToggle = collapsible && hasBody;
  const open = canToggle ? (openProp ?? openState) : hasBody;
  const toggleOpen = () => {
    if (!canToggle) return;
    const next = !open;
    if (openProp === undefined) setOpenState(next);
    onOpenChange?.(next);
  };
  const allSources = useMemo(() => dedupeSources(steps.flatMap((s) => s.sources ?? [])), [steps]);
  const activeStep = useMemo(() => [...steps].reverse().find((s) => s.status === "active"), [steps]);
  const controlledSec =
    elapsedSecondsProp !== undefined && Number.isFinite(elapsedSecondsProp)
      ? Math.max(0, Math.floor(elapsedSecondsProp))
      : null;
  const fixedDurationSec =
    durationMs != null && Number.isFinite(durationMs) ? Math.max(0, Math.floor(durationMs / 1000)) : null;
  const completedSeconds = controlledSec ?? fixedDurationSec ?? capturedSeconds;
  const resolvedTitle = isDone
    ? typeof doneLabel === "function"
      ? completedSeconds !== null
        ? doneLabel(completedSeconds)
        : "Thought"
      : doneLabel
    : isError
      ? errorLabel
      : title;
  const labelEmbedsDuration = isDone && typeof doneLabel === "function" && completedSeconds !== null;
  const thinkingHeader = useThinkingHeader({
    steps,
    showTimer,
    headerMeta,
    isThinking,
    isError,
    anchorMs,
    hasSteps,
    open,
    allSources,
    activeStep,
    controlledSec,
    completedSeconds,
    resolvedTitle,
    labelEmbedsDuration,
  });

  return renderThinkingCard({
    steps,
    announce,
    variant,
    onSourceClick,
    actions,
    children,
    className,
    bodyId,
    reducedMotion,
    status,
    maxVisibleSources,
    hasSteps,
    hasBody,
    canToggle,
    open,
    toggleOpen,
    resolvedTitle,
    thinkingHeader,
  });
}
