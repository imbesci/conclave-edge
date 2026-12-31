import { cn } from "@/lib/utils";
import type {
  SwimlaneAgent,
  SwimlaneCardStatus,
  SwimlaneCardVariant,
  SwimlaneDefaultMetricId,
  SwimlaneLabels,
  SwimlaneMetric,
  SwimlanePriorityConfig,
  SwimlanePriorityLevel,
  SwimlaneTone,
} from "../swimlane-types";
import { useMemo } from "react";
import { RuntimeClockIcon } from "../RuntimeClockIcon";
import { PriorityBarsIcon } from "../PriorityBarsIcon";

export const PRIORITY_DEFAULTS: Record<
  SwimlanePriorityLevel,
  { label: string; level: 0 | 1 | 2 | 3 | 4; tone: SwimlaneTone }
> = {
  urgent: { label: "Urgent", level: 4, tone: "rose" },
  high: { label: "High", level: 3, tone: "amber" },
  medium: { label: "Medium", level: 2, tone: "amber" },
  low: { label: "Low", level: 1, tone: "blue" },
  none: { label: "None", level: 0, tone: "slate" },
};
export function HandoffsIcon({ size = 15, className }: { size?: number; className?: string }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.45"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={cn("shrink-0", className)}
    >
      <path d="M3 5.5h9.5" />
      <path d="M9.75 3L12.5 5.5 9.75 8" />
      <path d="M13 10.5H3.5" />
      <path d="M6.25 8L3.5 10.5 6.25 13" />
    </svg>
  );
}

export function StepsChecklistIcon({ size = 15, className }: { size?: number; className?: string }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.45"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={cn("shrink-0", className)}
    >
      <path d="M2.25 5.25l1.35 1.35 2.4-2.6" />
      <path d="M8.25 5.25h5.5" />
      <path d="M2.25 10.75l1.35 1.35 2.4-2.6" />
      <path d="M8.25 10.75h5.5" />
    </svg>
  );
}
type UseCardMetricsOptions = {
  status: SwimlaneCardStatus;
  lanes: SwimlaneAgent[];
  maxCompactAvatars: number;
  priority: SwimlanePriorityConfig | undefined;
  handoffsMetric: string | { completed: number; total: number } | undefined;
  stepsMetric: string | { completed: number; total: number } | undefined;
  metrics: SwimlaneMetric[] | undefined;
  hiddenMetrics: readonly SwimlaneDefaultMetricId[] | undefined;
  variant: SwimlaneCardVariant;
  labels: SwimlaneLabels;
  derivedMetrics: {
    stepsCompleted: number;
    stepsTotal: number;
    handoffsCompleted: number;
    handoffsTotal: number;
  };
  runtimeLabel: string;
};

type UseResolvedFooterMetricsOptions = {
  priority: SwimlanePriorityConfig | undefined;
  handoffsMetric: string | { completed: number; total: number } | undefined;
  stepsMetric: string | { completed: number; total: number } | undefined;
  metrics: SwimlaneMetric[] | undefined;
  hiddenMetrics: readonly SwimlaneDefaultMetricId[] | undefined;
  labels: SwimlaneLabels;
  derivedMetrics: {
    stepsCompleted: number;
    stepsTotal: number;
    handoffsCompleted: number;
    handoffsTotal: number;
  };
  runtimeLabel: string;
};

function useResolvedFooterMetrics({
  priority,
  handoffsMetric,
  stepsMetric,
  metrics,
  hiddenMetrics,
  labels,
  derivedMetrics,
  runtimeLabel,
}: UseResolvedFooterMetricsOptions) {
  const resolvedFooterMetrics = useMemo<SwimlaneMetric[]>(() => {
    if (metrics) return metrics;
    const list: SwimlaneMetric[] = [];
    const hidden = new Set<string>(hiddenMetrics ?? []);

    if (priority !== undefined) {
      const pCfg =
        typeof priority === "string"
          ? PRIORITY_DEFAULTS[priority]
          : {
              label: priority.label,
              level: priority.level ?? 4,
              tone: priority.tone ?? "rose",
            };
      list.push({
        id: "priority",
        label: labels.priority,
        tone: pCfg.tone,
        icon: (
          <span data-tone={pCfg.tone} style={{ color: "var(--asc-tone-tile-ink)" }} className="inline-flex">
            <PriorityBarsIcon level={pCfg.level} size={15} />
          </span>
        ),
        value: pCfg.label,
      });
    }

    const handoffText =
      typeof handoffsMetric === "string"
        ? handoffsMetric
        : handoffsMetric
          ? `${handoffsMetric.completed}/${handoffsMetric.total}`
          : `${derivedMetrics.handoffsCompleted}/${derivedMetrics.handoffsTotal}`;

    list.push({
      id: "handoffs",
      label: labels.handoffs,
      icon: <HandoffsIcon size={15} className="text-[var(--asc-faint)]" />,
      value: <span className="tabular-nums">{handoffText}</span>,
    });

    list.push({
      id: "runtime",
      label: labels.runtime,
      isRuntime: true,
      icon: <RuntimeClockIcon size={16} />,
      value: <span className="tabular-nums">{runtimeLabel}</span>,
    });

    const stepsText =
      typeof stepsMetric === "string"
        ? stepsMetric
        : stepsMetric
          ? `${stepsMetric.completed}/${stepsMetric.total}`
          : `${derivedMetrics.stepsCompleted}/${derivedMetrics.stepsTotal}`;

    list.push({
      id: "steps",
      label: labels.steps,
      icon: <StepsChecklistIcon size={15} className="text-[var(--asc-faint)]" />,
      value: <span className="tabular-nums">{stepsText}</span>,
    });

    return hidden.size ? list.filter((m) => !hidden.has(m.id)) : list;
  }, [metrics, hiddenMetrics, priority, handoffsMetric, stepsMetric, derivedMetrics, runtimeLabel, labels]);
  return resolvedFooterMetrics;
}

export function useCardMetrics({
  status,
  lanes,
  maxCompactAvatars,
  priority,
  handoffsMetric,
  stepsMetric,
  metrics,
  hiddenMetrics,
  variant,
  labels,
  derivedMetrics,
  runtimeLabel,
}: UseCardMetricsOptions): {
  resolvedFooterMetrics: SwimlaneMetric[];
  compactAvatars: SwimlaneAgent[];
  overflowAvatarCount: number;
  playheadDotColor: "var(--asc-playhead-error)" | "var(--asc-playhead-paused)" | "var(--asc-playhead)";
  surfaceStyle:
    | { backgroundColor: string; boxShadow: string; border?: undefined }
    | { backgroundColor: string; border: string; boxShadow?: undefined };
} {
  const resolvedFooterMetrics = useResolvedFooterMetrics({
    priority,
    handoffsMetric,
    stepsMetric,
    metrics,
    hiddenMetrics,
    labels,
    derivedMetrics,
    runtimeLabel,
  });
  const safeMaxAvatars = Math.max(1, Math.floor(maxCompactAvatars));
  const compactAvatars = lanes.slice(0, safeMaxAvatars);
  const overflowAvatarCount = Math.max(0, lanes.length - compactAvatars.length);
  const playheadDotColor =
    status === "error"
      ? "var(--asc-playhead-error)"
      : status === "paused"
        ? "var(--asc-playhead-paused)"
        : "var(--asc-playhead)";
  const surfaceStyle =
    variant === "elevated"
      ? {
          backgroundColor: "var(--asc-surface)",
          boxShadow: "var(--asc-shadow)",
        }
      : variant === "flat"
        ? {
            backgroundColor: "var(--asc-surface-flat)",
            border: "1px solid var(--asc-border-strong)",
          }
        : {
            backgroundColor: "var(--asc-surface-subtle)",
            border: "1px solid var(--asc-border)",
          };
  return { resolvedFooterMetrics, compactAvatars, overflowAvatarCount, playheadDotColor, surfaceStyle };
}
