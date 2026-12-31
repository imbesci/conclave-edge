import { cn } from "@/lib/utils";
import { ChevronDown } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import type { ReactNode, JSX, Dispatch, SetStateAction } from "react";
import { StepRow } from "./StepRow";
import type {
  ThinkingStep,
  ThinkingStateVariant,
  ThinkingSource,
  ThinkingStateStatus,
} from "./thinking-state-types";
import { useThinkingHeader } from "./useThinkingHeader";

type ThinkingHeaderRowProps = {
  actions: ReactNode;
  bodyId: string;
  canToggle: boolean;
  open: boolean;
  toggleOpen: () => void;
  headerContent: JSX.Element;
};
function ThinkingHeaderRow({
  actions,
  bodyId,
  canToggle,
  open,
  toggleOpen,
  headerContent,
}: ThinkingHeaderRowProps) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2">
      {canToggle ? (
        <button
          type="button"
          aria-expanded={open}
          aria-controls={open ? bodyId : undefined}
          onClick={toggleOpen}
          className={cn(
            "group inline-flex min-w-0 items-center gap-1.5 rounded-md py-0.5 pr-1.5 text-left transition-colors cursor-pointer select-none",
            "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/60",
          )}
        >
          {headerContent}
          <ChevronDown
            size={13}
            aria-hidden="true"
            className={cn(
              "ml-0.5 shrink-0 text-muted-foreground transition-[transform,opacity] duration-150",
              open
                ? "rotate-0 opacity-45 group-hover:opacity-90 group-focus-visible:opacity-90"
                : "-rotate-90 opacity-70 group-hover:opacity-100",
            )}
          />
        </button>
      ) : (
        <div className="inline-flex min-w-0 items-center py-0.5">{headerContent}</div>
      )}

      {actions && <div className="flex shrink-0 items-center gap-2">{actions}</div>}
    </div>
  );
}
type RenderThinkingCardOptions = {
  steps: ThinkingStep[];
  announce: boolean;
  variant: ThinkingStateVariant;
  onSourceClick: ((source: ThinkingSource, step: ThinkingStep) => void) | undefined;
  actions: ReactNode;
  children: ReactNode;
  className: string | undefined;
  bodyId: string;
  reducedMotion: boolean;
  status: ThinkingStateStatus;
  maxVisibleSources: number;
  hasSteps: boolean;
  hasBody: boolean;
  canToggle: boolean;
  open: boolean;
  toggleOpen: () => void;
  resolvedTitle: string;
  thinkingHeader: ReturnType<typeof useThinkingHeader>;
};
type ThinkingCardBodyProps = {
  steps: ThinkingStep[];
  variant: ThinkingStateVariant;
  onSourceClick: ((source: ThinkingSource, step: ThinkingStep) => void) | undefined;
  children: ReactNode;
  bodyId: string;
  reducedMotion: boolean;
  maxVisibleSources: number;
  hasSteps: boolean;
  hasBody: boolean;
  open: boolean;
  bodyAnimating: boolean;
  setBodyAnimating: Dispatch<SetStateAction<boolean>>;
};

function ThinkingCardBody({
  steps,
  variant,
  onSourceClick,
  children,
  bodyId,
  reducedMotion,
  maxVisibleSources,
  hasSteps,
  hasBody,
  open,
  bodyAnimating,
  setBodyAnimating,
}: ThinkingCardBodyProps) {
  return (
    <AnimatePresence initial={false}>
      {open && hasBody && (
        <motion.div
          id={bodyId}
          key="thinking-timeline"
          initial={reducedMotion ? false : { height: 0, opacity: 0 }}
          animate={{ height: "auto", opacity: 1 }}
          exit={reducedMotion ? { opacity: 0 } : { height: 0, opacity: 0 }}
          transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
          onAnimationStart={() => setBodyAnimating(true)}
          onAnimationComplete={() => setBodyAnimating(false)}
          style={{ overflow: bodyAnimating ? "hidden" : "visible" }}
        >
          <div
            className={cn(
              "pt-[16px] pb-1",
              variant === "panel" && "mt-2.5 border-t border-border/70 pt-3.5 dark:border-white/[0.07]",
            )}
          >
            {hasSteps && (
              <ol className="m-0 list-none p-0">
                {steps.map((step, index) => {
                  const next = steps[index + 1];
                  const nextHasLargeMarker = Boolean(
                    next &&
                    (next.icon ||
                      next.kind === "search" ||
                      (next.kind === undefined && (next.sources?.length ?? 0) > 0)),
                  );
                  return (
                    <StepRow
                      key={step.id}
                      step={step}
                      isLast={index === steps.length - 1}
                      nextHasLargeMarker={nextHasLargeMarker}
                      maxVisibleSources={maxVisibleSources}
                      onSourceClick={onSourceClick}
                      reducedMotion={reducedMotion}
                    />
                  );
                })}
              </ol>
            )}
            {children && <div className={cn(hasSteps && "mt-3")}>{children}</div>}
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

export function renderThinkingCard({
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
}: RenderThinkingCardOptions) {
  const { srAnnouncement, headerContent, bodyAnimating, setBodyAnimating } = thinkingHeader;

  return (
    <div
      role="group"
      aria-label={resolvedTitle}
      data-testid="thinking-state"
      data-status={status}
      data-variant={variant}
      data-open={open || undefined}
      className={cn(
        "ui-thinking-state min-w-0 max-w-full font-sans",
        variant === "panel" &&
          "rounded-xl border border-border bg-card px-4 py-3.5 shadow-xs dark:border-white/[0.08]",
        className,
      )}
    >
      {announce && (
        <span className="sr-only" role="status" aria-live="polite" aria-atomic="true">
          {srAnnouncement}
        </span>
      )}

      <ThinkingHeaderRow
        actions={actions}
        bodyId={bodyId}
        canToggle={canToggle}
        open={open}
        toggleOpen={toggleOpen}
        headerContent={headerContent}
      />

      <ThinkingCardBody
        steps={steps}
        variant={variant}
        onSourceClick={onSourceClick}
        children={children}
        bodyId={bodyId}
        reducedMotion={reducedMotion}
        maxVisibleSources={maxVisibleSources}
        hasSteps={hasSteps}
        hasBody={hasBody}
        open={open}
        bodyAnimating={bodyAnimating}
        setBodyAnimating={setBodyAnimating}
      />
    </div>
  );
}
