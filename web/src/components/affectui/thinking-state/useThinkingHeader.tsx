import { AlertCircle, Check } from "lucide-react";
import { type ReactNode, useState } from "react";
import type { SourceChipItem } from "../source-badge/source-badge-types";
import { SourceStack } from "../source-badge/SourceStack";
import { formatThinkingElapsed, LiveElapsedTimer } from "./LiveElapsedTimer";
import { MatrixLoader } from "./MatrixLoader";
import { ShimmerText } from "./ShimmerText";
import type { ThinkingStep } from "./thinking-state-types";

type UseThinkingHeaderOptions = {
  steps: ThinkingStep[];
  showTimer: boolean;
  headerMeta: ReactNode;
  isThinking: boolean;
  isError: boolean;
  anchorMs: number | null;
  hasSteps: boolean;
  open: boolean;
  allSources: SourceChipItem[];
  activeStep: ThinkingStep | undefined;
  controlledSec: number | null;
  completedSeconds: number | null;
  resolvedTitle: string;
  labelEmbedsDuration: boolean;
};
export function useThinkingHeader({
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
}: UseThinkingHeaderOptions) {
  const timerClass = "shrink-0 text-[13px] font-normal tabular-nums text-muted-foreground";
  const renderTimer = () => {
    if (!showTimer || labelEmbedsDuration) return null;
    if (controlledSec !== null) {
      return (
        <span aria-hidden="true" data-testid="thinking-state-timer" className={timerClass}>
          {formatThinkingElapsed(controlledSec)}
        </span>
      );
    }
    if (isThinking && anchorMs !== null) {
      return <LiveElapsedTimer startMs={anchorMs} className={timerClass} />;
    }
    if (!isThinking && completedSeconds !== null) {
      return (
        <span aria-hidden="true" data-testid="thinking-state-timer" className={timerClass}>
          {formatThinkingElapsed(completedSeconds)}
        </span>
      );
    }
    return null;
  };
  const activeAnnouncement = activeStep ? (activeStep.announcement ?? activeStep.label) : undefined;
  const srAnnouncement = isThinking
    ? activeAnnouncement
      ? `${resolvedTitle}: ${activeAnnouncement}`
      : resolvedTitle
    : completedSeconds !== null && !labelEmbedsDuration
      ? `${resolvedTitle} (${formatThinkingElapsed(completedSeconds)})`
      : resolvedTitle;
  const headerIcon = isThinking ? (
    <MatrixLoader size={14} active />
  ) : isError ? (
    <AlertCircle size={14} aria-hidden="true" className="shrink-0 text-destructive" />
  ) : (
    <Check
      size={14}
      strokeWidth={2.2}
      aria-hidden="true"
      className="shrink-0 text-emerald-600 dark:text-emerald-400"
    />
  );
  const headerContent = (
    <span className="inline-flex min-w-0 items-center gap-[12px]">
      <span className="inline-flex h-4 w-4 shrink-0 items-center justify-center">{headerIcon}</span>
      <span className="inline-flex min-w-0 items-baseline gap-2">
        <span className="truncate text-[13.5px] font-medium tracking-[-0.01em] text-foreground/90">
          {resolvedTitle}
        </span>
        {renderTimer()}
        {headerMeta}
      </span>

      {!open && hasSteps && (
        <span className="ml-1 inline-flex min-w-0 items-center gap-2">
          {allSources.length > 0 && <SourceStack sources={allSources} max={4} size="xs" />}
          {isThinking && activeStep && (
            <ShimmerText active className="hidden sm:inline truncate max-w-[240px] text-[12.5px] font-normal">
              {activeStep.label}
            </ShimmerText>
          )}
          {!isThinking && allSources.length === 0 && (
            <span className="text-[12px] text-muted-foreground">
              {steps.length} {steps.length === 1 ? "step" : "steps"}
            </span>
          )}
        </span>
      )}
    </span>
  );
  const [bodyAnimating, setBodyAnimating] = useState(false);
  return { srAnnouncement, headerContent, bodyAnimating, setBodyAnimating };
}
