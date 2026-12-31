import { cn } from "@/lib/utils";
import type { RefObject } from "react";
import { useAxisScrub } from "./hooks/useAxisScrub";
import { useSwimlaneTimeline } from "./hooks/useSwimlaneTimeline";
import { AXIS_HEIGHT } from "./swimlane-constants";

type TimeAxisTicksProps = {
  formatTick: (seconds: number) => string;
  showPlayhead: boolean;
  timeToX: (t: number) => number;
  canvasWidth: number;
  playheadX: number;
  visibleTicks: number[];
  playheadDotColor: "var(--asc-playhead-error)" | "var(--asc-playhead-paused)" | "var(--asc-playhead)";
};
export function TimeAxisTicks({
  formatTick,
  showPlayhead,
  timeToX,
  canvasWidth,
  playheadX,
  visibleTicks,
  playheadDotColor,
}: TimeAxisTicksProps) {
  return (
    <div className="relative h-full" style={{ width: canvasWidth }}>
      {visibleTicks.map((t) => {
        const tx = timeToX(t);
        return (
          <div key={t} className="pointer-events-none absolute top-0 h-full" style={{ left: tx }}>
            <div
              aria-hidden="true"
              className="absolute bottom-0 top-0 w-px"
              style={{ backgroundColor: "var(--asc-gridline)" }}
            />
            <span className="ml-[6px] block text-[11.5px] font-normal leading-none tabular-nums text-[var(--asc-faint)]">
              {formatTick(t)}
            </span>
          </div>
        );
      })}

      {showPlayhead && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute bottom-0 z-[12]"
          style={{
            left: playheadX,
            top: AXIS_HEIGHT - 6,
            transform: "translateX(-50%)",
          }}
        >
          <div
            className="mx-auto h-[6px] w-[6px] rounded-full"
            style={{ backgroundColor: playheadDotColor }}
          />
        </div>
      )}
    </div>
  );
}
type TimelineAxisProps = {
  formatTick: (seconds: number) => string;
  showPlayhead: boolean;
  swimlaneTimeline: ReturnType<typeof useSwimlaneTimeline>;
  timeToX: (t: number) => number;
  canvasWidth: number;
  canPanTimeline: boolean;
  playheadX: number;
  axisScrollRef: RefObject<HTMLDivElement | null>;
  handleAxisScroll: () => void;
  isScrubActive: boolean;
  axisScrub: ReturnType<typeof useAxisScrub>;
  fadeLeft: boolean;
  fadeRight: boolean;
  visibleTicks: number[];
  playheadDotColor: "var(--asc-playhead-error)" | "var(--asc-playhead-paused)" | "var(--asc-playhead)";
};
export function TimelineAxis({
  formatTick,
  showPlayhead,
  swimlaneTimeline,
  timeToX,
  canvasWidth,
  canPanTimeline,
  playheadX,
  axisScrollRef,
  handleAxisScroll,
  isScrubActive,
  axisScrub,
  fadeLeft,
  fadeRight,
  visibleTicks,
  playheadDotColor,
}: TimelineAxisProps) {
  const { labels, totalDuration, currentTime } = swimlaneTimeline;

  const { handleAxisPointerDown, handleAxisPointerMove, handleAxisPointerEnd, handleAxisKeyDown } = axisScrub;

  return (
    <div className="flex items-stretch" style={{ height: AXIS_HEIGHT }}>
      <div className="w-[36px] shrink-0" aria-hidden="true" data-lane-rail="true" />
      <div
        ref={axisScrollRef}
        data-testid="swimlane-axis"
        data-scrub-axis={isScrubActive ? "true" : undefined}
        data-fade-left={fadeLeft ? "true" : "false"}
        data-fade-right={fadeRight ? "true" : "false"}
        role={isScrubActive ? "slider" : undefined}
        tabIndex={isScrubActive ? 0 : undefined}
        aria-label={isScrubActive ? labels.timelineScrubber : undefined}
        aria-valuemin={isScrubActive ? 0 : undefined}
        aria-valuemax={isScrubActive ? totalDuration : undefined}
        aria-valuenow={isScrubActive ? Math.round(currentTime * 10) / 10 : undefined}
        aria-valuetext={isScrubActive ? formatTick(currentTime) : undefined}
        onScroll={handleAxisScroll}
        onPointerDown={isScrubActive ? handleAxisPointerDown : undefined}
        onPointerMove={isScrubActive ? handleAxisPointerMove : undefined}
        onPointerUp={isScrubActive ? handleAxisPointerEnd : undefined}
        onPointerCancel={isScrubActive ? handleAxisPointerEnd : undefined}
        onLostPointerCapture={isScrubActive ? handleAxisPointerEnd : undefined}
        onKeyDown={isScrubActive ? handleAxisKeyDown : undefined}
        className={cn(
          "ui-asc-viewport ui-asc-scroll-x ui-asc-focus relative min-w-0 flex-1 select-none rounded-[6px]",
          isScrubActive ? "cursor-ew-resize" : canPanTimeline && "cursor-grab active:cursor-grabbing",
        )}
        style={{
          height: AXIS_HEIGHT,
          pointerEvents: isScrubActive || canPanTimeline ? "auto" : "none",
        }}
      >
        <TimeAxisTicks
          formatTick={formatTick}
          showPlayhead={showPlayhead}
          timeToX={timeToX}
          canvasWidth={canvasWidth}
          playheadX={playheadX}
          visibleTicks={visibleTicks}
          playheadDotColor={playheadDotColor}
        />
      </div>
    </div>
  );
}
