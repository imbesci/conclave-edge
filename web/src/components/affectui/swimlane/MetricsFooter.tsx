import { motion } from "motion/react";
import type { ReactNode } from "react";
import type { SwimlaneMetric } from "./swimlane-types";

type MetricsFooterProps = {
  footer: ReactNode;
  uid: string;
  reducedMotion: boolean;
  resolvedFooterMetrics: SwimlaneMetric[];
  sharedTransition:
    { type: "spring"; stiffness: number; damping: number; mass: number } | { duration: number };
  layoutDep: string;
};
export function MetricsFooter({
  footer,
  uid,
  reducedMotion,
  resolvedFooterMetrics,
  sharedTransition,
  layoutDep,
}: MetricsFooterProps) {
  return (
    <div data-testid="swimlane-footer" className="mt-[14px]">
      {footer ?? (
        <div className="ui-asc-metrics grid grid-cols-2 gap-x-[24px] gap-y-[10px]">
          {resolvedFooterMetrics.map((metric) => (
            <div
              key={metric.id}
              data-testid={`swimlane-metric-${metric.id}`}
              className="ui-asc-metric grid grid-cols-[74px_minmax(0,1fr)] items-center gap-x-[10px]"
            >
              <span className="truncate text-[13.5px] font-normal text-[var(--asc-muted)]">
                {metric.label}
              </span>
              {metric.isRuntime ? (
                <motion.span
                  layoutId={reducedMotion ? undefined : `${uid}-runtime`}
                  layoutDependency={layoutDep}
                  transition={sharedTransition}
                  className="inline-flex min-w-0 items-center gap-[7px] text-[14px] font-[480] text-[var(--asc-ink)]"
                >
                  {metric.icon}
                  <span className="truncate">{metric.value}</span>
                </motion.span>
              ) : (
                <span className="inline-flex min-w-0 items-center gap-[7px] text-[14px] font-[480] text-[var(--asc-ink)]">
                  {metric.icon}
                  <span className="truncate">{metric.value}</span>
                </span>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
