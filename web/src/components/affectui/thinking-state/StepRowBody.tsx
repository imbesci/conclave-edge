import { cn } from "@/lib/utils";
import { motion } from "motion/react";
import type { Dispatch, SetStateAction } from "react";
import type { SourceChipItem } from "../source-badge/source-badge-types";
import { SourceChip } from "../source-badge/SourceChip";
import { ShimmerText } from "./ShimmerText";
import type { ThinkingStepStatus, ThinkingStep, ThinkingSource } from "./thinking-state-types";

const STEP_SR_STATUS: Record<ThinkingStepStatus, string> = {
  active: "In progress: ",
  done: "Completed: ",
  pending: "Pending: ",
  error: "Failed: ",
};
type StepRowBodyProps = {
  step: ThinkingStep;
  isLast: boolean;
  onSourceClick: ((source: ThinkingSource, step: ThinkingStep) => void) | undefined;
  reducedMotion: boolean;
  sources: SourceChipItem[];
  hasOverflow: boolean;
  showAllSources: boolean;
  setShowAllSources: Dispatch<SetStateAction<boolean>>;
  visibleSources: SourceChipItem[];
  hiddenCount: number;
  isActive: boolean;
  isError: boolean;
};

export function StepRowBody({
  step,
  isLast,
  onSourceClick,
  reducedMotion,
  sources,
  hasOverflow,
  showAllSources,
  setShowAllSources,
  visibleSources,
  hiddenCount,
  isActive,
  isError,
}: StepRowBodyProps) {
  return (
    <div className={cn("min-w-0", !isLast && (sources.length > 0 ? "pb-[18px]" : "pb-[14px]"))}>
      <div
        className={cn(
          "text-[13.5px] leading-[21px] tracking-[-0.008em]",
          isError ? "text-destructive dark:text-red-400" : "text-muted-foreground",
        )}
      >
        <span className="sr-only">{STEP_SR_STATUS[step.status]}</span>
        {isActive ? (
          <ShimmerText active className="font-[450]">
            {step.label}
          </ShimmerText>
        ) : (
          <span>{step.label}</span>
        )}
      </div>

      {step.detail && (
        <div
          className={cn(
            "mt-0.5 text-[12px] leading-[1.45] break-words",
            isError ? "text-destructive dark:text-red-400" : "text-muted-foreground",
          )}
        >
          {step.detail}
        </div>
      )}

      {sources.length > 0 && (
        <div
          className="mt-[10px] mb-[2px] flex flex-wrap items-center gap-[7px]"
          data-testid={`thinking-sources-${step.id}`}
        >
          {visibleSources.map((src) => (
            <motion.div
              key={src.id}
              layout={reducedMotion ? false : "position"}
              initial={reducedMotion ? false : { opacity: 0, scale: 0.96, y: 3 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
              className="max-w-full"
            >
              <SourceChip
                source={src}
                onClick={onSourceClick ? (clicked) => onSourceClick(clicked, step) : undefined}
              />
            </motion.div>
          ))}

          {hasOverflow && (
            <button
              type="button"
              aria-expanded={showAllSources}
              aria-label={
                showAllSources
                  ? "Show fewer sources"
                  : `Show ${hiddenCount} more ${hiddenCount === 1 ? "source" : "sources"}`
              }
              onClick={() => setShowAllSources((v) => !v)}
              className={cn(
                "inline-flex h-[30px] items-center rounded-[8px] px-2.5 text-[12.5px] font-[450] leading-none text-muted-foreground transition-colors duration-150 cursor-pointer select-none",
                "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/60",
                showAllSources
                  ? "border border-transparent hover:bg-accent/60 hover:text-foreground dark:hover:bg-white/[0.06]"
                  : "border border-border bg-card/90 hover:border-foreground/20 hover:bg-accent/70 hover:text-foreground dark:border-white/[0.085] dark:bg-white/[0.032] dark:hover:border-white/[0.16] dark:hover:bg-white/[0.065]",
              )}
            >
              {showAllSources ? "Show less" : `+${hiddenCount} more`}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
