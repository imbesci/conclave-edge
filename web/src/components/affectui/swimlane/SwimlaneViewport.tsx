import { cn } from "@/lib/utils";
import type { ReactNode, RefObject } from "react";
import { useSwimlaneLayout } from "./hooks/useSwimlaneLayout";
import { useSwimlaneTimeline } from "./hooks/useSwimlaneTimeline";
import type { SwimlaneCardStatus, SwimlaneAgent, SwimlaneTask } from "./swimlane-types";
import { TimelineStage } from "./TimelineStage";

type SwimlaneViewportProps = {
  status: SwimlaneCardStatus;
  lanes: SwimlaneAgent[];
  tasks: SwimlaneTask[];
  fitToWidth: boolean;
  showPlayhead: boolean;
  renderSource: ((source: string, state: { muted: boolean }) => ReactNode) | undefined;
  onTaskClick: ((task: SwimlaneTask) => void) | undefined;
  onTaskHover: ((task: SwimlaneTask | null) => void) | undefined;
  clipId: string;
  swimlaneTimeline: ReturnType<typeof useSwimlaneTimeline>;
  viewportRef: RefObject<HTMLDivElement | null>;
  timeToX: (t: number) => number;
  canvasWidth: number;
  canPanTimeline: boolean;
  playheadX: number;
  scrollLeft: number;
  handleViewportScroll: () => void;
  fadeLeft: boolean;
  fadeRight: boolean;
  swimlaneLayout: ReturnType<typeof useSwimlaneLayout>;
  lanesBodyHeight: number;
};
export function SwimlaneViewport({
  status,
  lanes,
  tasks,
  fitToWidth,
  showPlayhead,
  renderSource,
  onTaskClick,
  onTaskHover,
  clipId,
  swimlaneTimeline,
  viewportRef,
  timeToX,
  canvasWidth,
  canPanTimeline,
  playheadX,
  scrollLeft,
  handleViewportScroll,
  fadeLeft,
  fadeRight,
  swimlaneLayout,
  lanesBodyHeight,
}: SwimlaneViewportProps) {
  return (
    <div
      ref={viewportRef}
      data-testid="swimlane-timeline-viewport"
      data-fade-left={fadeLeft ? "true" : "false"}
      data-fade-right={fadeRight ? "true" : "false"}
      onScroll={handleViewportScroll}
      className={cn(
        "ui-asc-viewport ui-asc-scroll-x relative min-w-0 flex-1",
        canPanTimeline && "cursor-grab active:cursor-grabbing select-none",
      )}
      style={{ height: lanesBodyHeight }}
    >
      <TimelineStage
        status={status}
        lanes={lanes}
        tasks={tasks}
        fitToWidth={fitToWidth}
        showPlayhead={showPlayhead}
        renderSource={renderSource}
        onTaskClick={onTaskClick}
        onTaskHover={onTaskHover}
        clipId={clipId}
        swimlaneTimeline={swimlaneTimeline}
        timeToX={timeToX}
        canvasWidth={canvasWidth}
        canPanTimeline={canPanTimeline}
        playheadX={playheadX}
        scrollLeft={scrollLeft}
        fadeLeft={fadeLeft}
        swimlaneLayout={swimlaneLayout}
        lanesBodyHeight={lanesBodyHeight}
      />
    </div>
  );
}
