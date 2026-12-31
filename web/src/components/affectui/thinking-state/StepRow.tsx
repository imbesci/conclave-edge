import { cn } from "@/lib/utils";
import { motion } from "motion/react";
import { memo, useMemo, useState } from "react";
import { StepRowBody } from "./StepRowBody";
import { dedupeSources, normalizePositiveInt } from "./thinking-state-helpers";
import type { ThinkingStep, ThinkingSource } from "./thinking-state-types";

export function GlobeSearchIcon({ size = 15, className }: { size?: number; className?: string }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.35"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={cn("shrink-0", className)}
    >
      <path d="M13.6 7.5A5.8 5.8 0 1 0 7.5 13.6" />
      <path d="M2.15 7.5h6.1" />
      <path d="M7.8 2a8.2 8.2 0 0 0-2.1 5.5 8.4 8.4 0 0 0 1.35 4.8" />
      <path d="M7.8 2a8.1 8.1 0 0 1 2 4.1" />
      <circle cx="11.4" cy="11.4" r="2.2" />
      <path d="m13 13 1.45 1.45" />
    </svg>
  );
}
function useRailMarker(step: ThinkingStep, isSearchStep: boolean, isActive: boolean, isError: boolean) {
  const renderRailMarker = () => {
    if (step.icon) {
      return (
        <span
          aria-hidden="true"
          className={cn(
            "inline-flex h-[15px] w-[15px] items-center justify-center",
            isActive
              ? "text-[var(--brand-accent,#3b82f6)]"
              : isError
                ? "text-destructive"
                : "text-muted-foreground",
          )}
        >
          {step.icon}
        </span>
      );
    }
    if (isSearchStep) {
      return (
        <GlobeSearchIcon
          size={15}
          className={cn(
            isActive
              ? "text-[var(--brand-accent,#3b82f6)]"
              : isError
                ? "text-destructive"
                : "text-muted-foreground",
          )}
        />
      );
    }
    if (isActive) {
      return (
        <span
          aria-hidden="true"
          className="ui-ts-active-dot h-[5.5px] w-[5.5px] rounded-[1.5px] bg-[var(--brand-accent,#3b82f6)]"
        />
      );
    }
    if (isError) {
      return <span aria-hidden="true" className="h-[5.5px] w-[5.5px] rounded-[1.5px] bg-destructive" />;
    }
    if (step.status === "pending") {
      return (
        <span
          aria-hidden="true"
          className="h-[5px] w-[5px] rounded-full border border-muted-foreground/75 bg-transparent"
        />
      );
    }
    return <span aria-hidden="true" className="h-[4.5px] w-[4.5px] rounded-full bg-muted-foreground/75" />;
  };
  return renderRailMarker;
}

export const StepRow = memo(function StepRow({
  step,
  isLast,
  nextHasLargeMarker,
  maxVisibleSources,
  onSourceClick,
  reducedMotion,
}: {
  step: ThinkingStep;
  isLast: boolean;
  nextHasLargeMarker: boolean;
  maxVisibleSources: number;
  onSourceClick?: (source: ThinkingSource, step: ThinkingStep) => void;
  reducedMotion: boolean;
}) {
  const sources = useMemo(() => dedupeSources(step.sources), [step.sources]);
  const limit = normalizePositiveInt(step.maxVisibleSources, maxVisibleSources);
  const hasOverflow = sources.length > limit;
  const [showAllSources, setShowAllSources] = useState(false);
  const visibleSources = showAllSources ? sources : sources.slice(0, limit);
  const hiddenCount = Math.max(0, sources.length - limit);
  const isSearchStep = step.kind === "search" || (step.kind === undefined && sources.length > 0);
  const hasLargeMarker = Boolean(step.icon || isSearchStep);
  const isActive = step.status === "active";
  const isError = step.status === "error";
  const renderRailMarker = useRailMarker(step, isSearchStep, isActive, isError);
  return (
    <motion.li
      layout={reducedMotion ? false : "position"}
      initial={reducedMotion ? false : { opacity: 0, y: 4 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
      data-step-id={step.id}
      data-step-status={step.status}
      aria-current={isActive ? "step" : undefined}
      className="grid grid-cols-[16px_minmax(0,1fr)] gap-x-[12px]"
    >
      <div className="relative flex flex-col items-center">
        <div className="flex h-[21px] w-4 shrink-0 items-center justify-center">{renderRailMarker()}</div>
        {!isLast && (
          <div
            aria-hidden="true"
            className={cn(
              "pointer-events-none absolute left-1/2 w-px -translate-x-1/2 bg-border dark:bg-white/[0.11]",
              hasLargeMarker ? "top-[22px]" : "top-[18px]",
              nextHasLargeMarker ? "bottom-[2px]" : "bottom-[-3px]",
            )}
          />
        )}
      </div>

      <StepRowBody
        step={step}
        isLast={isLast}
        onSourceClick={onSourceClick}
        reducedMotion={reducedMotion}
        sources={sources}
        hasOverflow={hasOverflow}
        showAllSources={showAllSources}
        setShowAllSources={setShowAllSources}
        visibleSources={visibleSources}
        hiddenCount={hiddenCount}
        isActive={isActive}
        isError={isError}
      />
    </motion.li>
  );
});
