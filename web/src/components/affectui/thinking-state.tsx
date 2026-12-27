import { AlertCircle, Check, ChevronDown } from "lucide-react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import {
  memo,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { cn } from "@/lib/utils";
import {
  SourceChip,
  SourceStack,
  type SourceChipItem,
  type SourceProviderId,
} from "./source-badge";
import "./thinking-state.css";

export type ThinkingSource = SourceChipItem;
export type { SourceProviderId };

export type ThinkingStepStatus = "pending" | "active" | "done" | "error";

export type ThinkingStepKind = "default" | "search";

export type ThinkingStep = {
  id: string;
  /** Concise step description, e.g. "Searched", "Reading 7 sources about the trip", "Drafting the offsite agenda". */
  label: string;
  /** Optional stable screen-reader text (e.g. without live line counters) to avoid live-region spam. */
  announcement?: string;
  /** Current lifecycle state of this step. */
  status: ThinkingStepStatus;
  /** Visual marker hint. `"search"` (or any step with `sources`) uses the globe-search icon on the rail. */
  kind?: ThinkingStepKind;
  /** Optional custom rail icon (14–15px). */
  icon?: ReactNode;
  /** Rich sources discovered or consulted during this step. */
  sources?: ThinkingSource[];
  /** Optional brief subtext or error detail rendered under the step label. */
  detail?: string;
  /** Override how many source chips render before the `+N more` pill. */
  maxVisibleSources?: number;
};

export type ThinkingStateStatus = "thinking" | "done" | "error";

export type ThinkingStateVariant = "minimal" | "panel";

export type ThinkingStateProps = {
  /**
   * Overall run state. Defaults to `"thinking"` (or `"error"` if any step failed).
   * Pass `status="done"` explicitly when the run completes — never inferred mid-run from
   * transiently completed steps so timers and `collapseOnDone` stay stable between steps.
   */
  status?: ThinkingStateStatus;
  /** Header label while actively thinking. Defaults to `"Thinking"`. */
  title?: string;
  /** Header label once completed. Static string or formatter receiving final floored elapsed seconds. */
  doneLabel?: string | ((seconds: number) => string);
  /** Header label when `status === "error"`. Defaults to `"Stopped"`. */
  errorLabel?: string;
  /** Dynamic sequence of reasoning / search / action steps. */
  steps: ThinkingStep[];
  /** Start timestamp (epoch ms or ISO string) for live timer computation. */
  startedAt?: number | string;
  /** Persisted total duration in ms for completed / historical runs. */
  durationMs?: number;
  /** Explicit elapsed seconds override (useful for deterministic replays or tests). */
  elapsedSeconds?: number;
  /** Show elapsed duration beside the header label. Defaults to `true`. */
  showTimer?: boolean;
  /** Optional subtle inline badge beside the header label/timer (e.g. "· 1 failed"). */
  headerMeta?: ReactNode;
  /** Emit polite `role="status"` announcements. Set `false` for nested or historical instances to avoid live-region noise. */
  announce?: boolean;
  /** Two visual styles: `"minimal"` (unboxed canvas timeline) or `"panel"` (subtle framed card). */
  variant?: ThinkingStateVariant;
  /** Allow clicking the header to expand/collapse the timeline body. Defaults to `true`. */
  collapsible?: boolean;
  /** Initial expanded state (uncontrolled). Defaults to `true`. */
  defaultOpen?: boolean;
  /** Controlled expanded state. */
  open?: boolean;
  /** Called when expanded state changes (including when `collapseOnDone` fires). */
  onOpenChange?: (open: boolean) => void;
  /** Automatically collapse the timeline body when `status` transitions to `"done"`. */
  collapseOnDone?: boolean;
  /** Max visible source chips per step before showing `+N more`. Defaults to `4`. */
  maxVisibleSources?: number;
  /** Platform callback when a user clicks any source chip. */
  onSourceClick?: (source: ThinkingSource, step: ThinkingStep) => void;
  /** Optional trailing slot on the header row (e.g. Stop or Run details controls). */
  actions?: ReactNode;
  /** Optional expandable body content rendered inside the collapsible panel below steps. */
  children?: ReactNode;
  className?: string;
};

/* ---------- Formatting & Leaf Live Timer ---------- */

export function formatThinkingElapsed(seconds: number): string {
  const s = Number.isFinite(seconds) ? Math.max(0, Math.floor(seconds)) : 0;
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m ${String(s % 60).padStart(2, "0")}s`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h ${String(m % 60).padStart(2, "0")}m`;
  return `${Math.floor(h / 24)}d ${h % 24}h`;
}

function parseStartMs(startedAt?: number | string): number | null {
  if (typeof startedAt === "number" && Number.isFinite(startedAt)) return startedAt;
  if (typeof startedAt === "string") {
    const parsed = Date.parse(startedAt);
    if (Number.isFinite(parsed)) return parsed;
  }
  return null;
}

function normalizePositiveInt(value: number | undefined, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) && value >= 1
    ? Math.floor(value)
    : fallback;
}

function dedupeSources(sources?: ThinkingSource[]): ThinkingSource[] {
  if (!sources || sources.length === 0) return [];
  const seen = new Set<string>();
  const out: ThinkingSource[] = [];
  for (const s of sources) {
    if (!s || seen.has(s.id)) continue;
    seen.add(s.id);
    out.push(s);
  }
  return out;
}

/**
 * Isolated leaf timer so live 1s updates never re-render the step timeline,
 * source chips, or motion layout tree.
 */
function LiveElapsedTimer({ startMs, className }: { startMs: number; className?: string }) {
  const [seconds, setSeconds] = useState<number>(() =>
    Math.max(0, Math.floor((Date.now() - startMs) / 1000)),
  );

  useEffect(() => {
    const compute = () => Math.max(0, Math.floor((Date.now() - startMs) / 1000));
    setSeconds(compute());
    const id = window.setInterval(() => {
      const next = compute();
      setSeconds((prev) => (prev === next ? prev : next));
    }, 250);
    return () => window.clearInterval(id);
  }, [startMs]);

  return (
    <span aria-hidden="true" data-testid="thinking-state-timer" className={className}>
      {formatThinkingElapsed(seconds)}
    </span>
  );
}

/* ---------- Reusable Micro-Primitives ---------- */

/** 3x3 animated dot-matrix grid loader matching the signature Thinking State glyph. */
const MATRIX_CELLS: Array<{ x: number; y: number; delay: number }> = [
  { x: 0.6, y: 0.6, delay: 0.0 },
  { x: 5.4, y: 0.6, delay: 0.16 },
  { x: 10.2, y: 0.6, delay: 0.34 },
  { x: 0.6, y: 5.4, delay: 0.14 },
  { x: 5.4, y: 5.4, delay: 0.3 },
  { x: 10.2, y: 5.4, delay: 0.48 },
  { x: 0.6, y: 10.2, delay: 0.28 },
  { x: 5.4, y: 10.2, delay: 0.44 },
  { x: 10.2, y: 10.2, delay: 0.62 },
];

export function MatrixLoader({
  size = 14,
  active = true,
  className,
}: {
  size?: number;
  active?: boolean;
  className?: string;
}) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 14 14"
      fill="none"
      aria-hidden="true"
      className={cn("shrink-0 text-[var(--brand-accent,#3b82f6)]", className)}
    >
      {MATRIX_CELLS.map((cell, idx) => (
        <rect
          key={idx}
          x={cell.x}
          y={cell.y}
          width="3.2"
          height="3.2"
          rx="0.85"
          fill="currentColor"
          className={active ? "ui-ts-matrix-cell" : undefined}
          style={active ? { animationDelay: `${cell.delay}s` } : { opacity: 0.55 }}
        />
      ))}
    </svg>
  );
}

/** Crisp globe-with-magnifying-glass icon used on search steps. */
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

/** Smooth directional highlight shimmer for active reasoning text. */
export function ShimmerText({
  children,
  active = true,
  className,
}: {
  children: ReactNode;
  active?: boolean;
  className?: string;
}) {
  return <span className={cn(active && "ui-ts-shimmer", className)}>{children}</span>;
}

/* ---------- Timeline Step Row ---------- */

const STEP_SR_STATUS: Record<ThinkingStepStatus, string> = {
  active: "In progress: ",
  done: "Completed: ",
  pending: "Pending: ",
  error: "Failed: ",
};

const StepRow = memo(function StepRow({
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
  const [showAllSources, setShowAllSources] = useState(false);
  const sources = useMemo(() => dedupeSources(step.sources), [step.sources]);
  const limit = normalizePositiveInt(step.maxVisibleSources, maxVisibleSources);
  const hasOverflow = sources.length > limit;
  const visibleSources = showAllSources ? sources : sources.slice(0, limit);
  const hiddenCount = Math.max(0, sources.length - limit);
  const isSearchStep = step.kind === "search" || (step.kind === undefined && sources.length > 0);
  const hasLargeMarker = Boolean(step.icon || isSearchStep);
  const isActive = step.status === "active";
  const isError = step.status === "error";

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
      {/* Left vertical timeline rail with symmetrical breathing room around markers */}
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

      {/* Right step content */}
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

            {/* Single persistent toggle button so keyboard focus stays anchored when expanding/collapsing */}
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
    </motion.li>
  );
});

/* ---------- Main ThinkingState Component ---------- */

function resolveStatus(statusProp: ThinkingStateStatus | undefined, steps: ThinkingStep[]): ThinkingStateStatus {
  if (statusProp) return statusProp;
  if (steps.some((s) => s.status === "error")) return "error";
  return "thinking";
}

/**
 * Dynamic, minimal, platform-wide Thinking State visualization with an isolated live timer,
 * animated 3x3 matrix indicator, rich self-hosted source chips, overflow expansion,
 * vertical rail timeline, and active step shimmer.
 */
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

  const [openState, setOpenState] = useState(defaultOpen);
  // Clip overflow only while height is animating so focus rings on children aren't clipped once settled (L1)
  const [bodyAnimating, setBodyAnimating] = useState(false);

  const prevStatusRef = useRef<ThinkingStateStatus>(status);
  const onOpenChangeRef = useRef(onOpenChange);
  useLayoutEffect(() => {
    onOpenChangeRef.current = onOpenChange;
  });

  useLayoutEffect(() => {
    const prev = prevStatusRef.current;
    prevStatusRef.current = status;
    if (collapseOnDone && prev !== "done" && status === "done") {
      if (openProp === undefined) setOpenState(false);
      onOpenChangeRef.current?.(false);
    }
  }, [status, collapseOnDone, openProp]);

  const parsedStart = parseStartMs(startedAt);
  const [anchorMs, setAnchorMs] = useState<number | null>(() =>
    isThinking ? (parsedStart ?? Date.now()) : null,
  );
  const [capturedSeconds, setCapturedSeconds] = useState<number | null>(null);
  const prevThinkingRef = useRef<boolean>(isThinking);
  const prevExplicitStartRef = useRef<number | null>(parsedStart);

  useLayoutEffect(() => {
    const wasThinking = prevThinkingRef.current;
    const explicitStartChanged = parsedStart !== null && parsedStart !== prevExplicitStartRef.current;
    prevThinkingRef.current = isThinking;
    prevExplicitStartRef.current = parsedStart;

    if (explicitStartChanged && isThinking) {
      setAnchorMs(parsedStart);
      setCapturedSeconds(null);
      return;
    }

    if (isThinking && !wasThinking) {
      setAnchorMs((prev) => parsedStart ?? prev ?? Date.now());
      setCapturedSeconds(null);
    } else if (!isThinking && wasThinking) {
      const base = parsedStart ?? anchorMs;
      if (base !== null) {
        setCapturedSeconds(Math.max(0, Math.floor((Date.now() - base) / 1000)));
      }
    }
  }, [isThinking, parsedStart, anchorMs]);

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

  const allSources = useMemo(
    () => dedupeSources(steps.flatMap((s) => s.sources ?? [])),
    [steps],
  );
  const activeStep = useMemo(
    () => [...steps].reverse().find((s) => s.status === "active"),
    [steps],
  );

  // Determine static/known duration (never invent a duration for a run mounted already done without durationMs)
  const controlledSec =
    elapsedSecondsProp !== undefined && Number.isFinite(elapsedSecondsProp)
      ? Math.max(0, Math.floor(elapsedSecondsProp))
      : null;
  const fixedDurationSec =
    durationMs != null && Number.isFinite(durationMs)
      ? Math.max(0, Math.floor(durationMs / 1000))
      : null;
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

  // Dedicated concise live-region announcement using stable step announcement (M5)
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
    <Check size={14} strokeWidth={2.2} aria-hidden="true" className="shrink-0 text-emerald-600 dark:text-emerald-400" />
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

      {/* Compact collapsed summary: source stack + active step hint */}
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
      {/* Polite status announcements decoupled from the ticking timer; optional so nested/historical runs stay quiet (M5) */}
      {announce && (
        <span className="sr-only" role="status" aria-live="polite" aria-atomic="true">
          {srAnnouncement}
        </span>
      )}

      {/* Header row */}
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

      {/* Collapsible vertical timeline & optional custom body */}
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
    </div>
  );
}
