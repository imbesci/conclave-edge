import { cn } from "@/lib/utils";
import { motion } from "motion/react";
import type { JSX } from "react";
import { useSwimlaneTimeline } from "./hooks/useSwimlaneTimeline";
import type { SwimlaneAgent, PackedLaneLayout } from "./swimlane-types";

type LaneRailProps = {
  lanes: SwimlaneAgent[];
  onLaneClick: ((lane: SwimlaneAgent) => void) | undefined;
  uid: string;
  tooltipId: string;
  reducedMotion: boolean;
  swimlaneTimeline: ReturnType<typeof useSwimlaneTimeline>;
  handleLaneEnter: (lane: SwimlaneAgent) => void;
  handleLaneLeave: () => void;
  packed: PackedLaneLayout;
  isLaneActive: (lane: SwimlaneAgent) => boolean;
  renderLaneGlyph: (
    lane: SwimlaneAgent,
    index: number,
    options?: { size?: number; animate?: boolean },
  ) => JSX.Element;
  sharedTransition:
    { type: "spring"; stiffness: number; damping: number; mass: number } | { duration: number };
  layoutDep: string;
  tooltipVisible: boolean;
};
export function LaneRail({
  lanes,
  onLaneClick,
  uid,
  tooltipId,
  reducedMotion,
  swimlaneTimeline,
  handleLaneEnter,
  handleLaneLeave,
  packed,
  isLaneActive,
  renderLaneGlyph,
  sharedTransition,
  layoutDep,
  tooltipVisible,
}: LaneRailProps) {
  const { labels, safeLaneHeight, hoveredLaneId } = swimlaneTimeline;

  return (
    <div
      role="group"
      aria-label={labels.lanesGroup}
      data-lane-rail="true"
      className="relative z-20 flex w-[36px] shrink-0 flex-col items-center select-none"
    >
      {lanes.map((lane, rowIdx) => {
        const hovered = hoveredLaneId === lane.id;
        const active = isLaneActive(lane);
        const rowH = packed.laneHeights[rowIdx] ?? safeLaneHeight;
        return (
          <div key={lane.id} className="flex w-full items-center justify-center" style={{ height: rowH }}>
            <button
              type="button"
              aria-label={lane.role ? `${lane.name} (${lane.role})` : lane.name}
              aria-describedby={hovered && tooltipVisible ? tooltipId : undefined}
              data-testid={`swimlane-lane-btn-${lane.id}`}
              onMouseEnter={() => handleLaneEnter(lane)}
              onMouseLeave={handleLaneLeave}
              onFocus={() => handleLaneEnter(lane)}
              onBlur={handleLaneLeave}
              onClick={() => onLaneClick?.(lane)}
              className={cn(
                "ui-asc-focus relative inline-flex h-[32px] w-[32px] items-center justify-center rounded-[10px] border-0 transition-colors duration-150",
                onLaneClick ? "cursor-pointer" : "cursor-default",
              )}
              style={{
                backgroundColor: hovered ? "var(--asc-hover-tile)" : "transparent",
              }}
            >
              <motion.span
                layoutId={reducedMotion ? undefined : `${uid}-lane-icon-${lane.id}`}
                layoutDependency={layoutDep}
                transition={sharedTransition}
                className="inline-flex items-center justify-center"
              >
                {renderLaneGlyph(lane, rowIdx, { size: 16, animate: active })}
              </motion.span>
            </button>
          </div>
        );
      })}
    </div>
  );
}
