import { AnimatePresence, motion } from "motion/react";
import type { SwimlaneAgent } from "./swimlane-types";

type LaneTooltipProps = {
  tooltipId: string;
  reducedMotion: boolean;
  hoveredLane: SwimlaneAgent | null | undefined;
  tooltipTop: number;
  tooltipVisible: boolean;
};
export function LaneTooltip({
  tooltipId,
  reducedMotion,
  hoveredLane,
  tooltipTop,
  tooltipVisible,
}: LaneTooltipProps) {
  return (
    <AnimatePresence>
      {hoveredLane && tooltipVisible && (
        <motion.div
          key={hoveredLane.id}
          id={tooltipId}
          role="tooltip"
          data-testid="swimlane-lane-tooltip"
          initial={
            reducedMotion ? { opacity: 0, y: "-50%" } : { opacity: 0, x: -4, y: "-50%", filter: "blur(3px)" }
          }
          animate={{ opacity: 1, x: 0, y: "-50%", filter: "blur(0px)" }}
          exit={
            reducedMotion ? { opacity: 0, y: "-50%" } : { opacity: 0, x: -3, y: "-50%", filter: "blur(3px)" }
          }
          transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
          className="pointer-events-none absolute left-[44px] z-30 flex max-w-[min(220px,calc(100%-56px))] items-center gap-1.5 rounded-[10px] px-[12px] py-[6px] text-[13.5px] font-medium leading-none tracking-[-0.01em]"
          style={{
            top: tooltipTop,
            backgroundColor: "var(--asc-tooltip-bg)",
            color: "var(--asc-tooltip-ink)",
            border: "1px solid var(--asc-tooltip-border)",
            boxShadow: "var(--asc-tooltip-shadow)",
          }}
        >
          <span className="truncate">{hoveredLane.name}</span>
          {hoveredLane.role && (
            <span
              className="shrink-0 text-[11.5px] font-normal"
              style={{ color: "var(--asc-tooltip-muted)" }}
            >
              · {hoveredLane.role}
            </span>
          )}
        </motion.div>
      )}
    </AnimatePresence>
  );
}
