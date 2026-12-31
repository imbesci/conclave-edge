import type { ReactElement } from "react";
import type { AgentSwimlaneCardProps } from "./agent-swimlane-card-props";
import { useSwimlanePresentation } from "./hooks/useSwimlaneCard";
import { useSwimlaneFrame } from "./hooks/useSwimlaneFrame";
import { useSwimlaneMovement } from "./hooks/useSwimlaneMovement";
import { useSwimlaneTimeline } from "./hooks/useSwimlaneTimeline";
import { LaneRail } from "./LaneRail";
import type { SwimlaneAgent } from "./swimlane-types";
import { SwimlaneViewport } from "./SwimlaneViewport";

type SwimlaneRowsProps = {
  props: AgentSwimlaneCardProps;
  swimlaneFrame: ReturnType<typeof useSwimlaneFrame>;
  laneHover: ReturnType<typeof useSwimlaneTimeline>["laneHover"];
  swimlaneMovement: ReturnType<typeof useSwimlaneMovement>;
  swimlanePresentation: ReturnType<typeof useSwimlanePresentation>;
  renderLaneGlyph: (
    lane: SwimlaneAgent,
    index: number,
    options?: { size?: number; animate?: boolean },
  ) => ReactElement;
};
export function SwimlaneRows({
  props,
  swimlaneFrame,
  laneHover,
  swimlaneMovement,
  swimlanePresentation,
  renderLaneGlyph,
}: SwimlaneRowsProps) {
  const { uid, tooltipId, clipId, reducedMotion, swimlaneTimeline } = swimlaneFrame;
  const { timeToX, canvasWidth, canPanTimeline, playheadX, timelineNavigation, fadeLeft, fadeRight } =
    swimlaneMovement;
  const {
    swimlaneLayout,
    sharedTransition,
    layoutDep,
    lanesBodyHeight,
    lanesScrollMaxHeight,
    setVerticalScrollTop,
    tooltipVisible,
  } = swimlanePresentation;
  const {
    status = "running",
    lanes,
    tasks,
    fitToWidth = false,
    showPlayhead = true,
    renderSource,
    onTaskClick,
    onTaskHover,
    onLaneClick,
  } = props;
  const { handleLaneEnter, handleLaneLeave, viewportRef } = laneHover;
  const { scrollLeft, handleViewportScroll, verticalScrollRef } = timelineNavigation;
  const { packed, isLaneActive } = swimlaneLayout;
  return (
    <div
      ref={verticalScrollRef}
      onScroll={(e) => setVerticalScrollTop(e.currentTarget.scrollTop)}
      className="relative flex items-start"
      style={
        lanesScrollMaxHeight
          ? { maxHeight: lanesScrollMaxHeight, overflowY: "auto", overflowX: "hidden" }
          : undefined
      }
    >
      <LaneRail
        lanes={lanes}
        onLaneClick={onLaneClick}
        uid={uid}
        tooltipId={tooltipId}
        reducedMotion={reducedMotion}
        swimlaneTimeline={swimlaneTimeline}
        handleLaneEnter={handleLaneEnter}
        handleLaneLeave={handleLaneLeave}
        packed={packed}
        isLaneActive={isLaneActive}
        renderLaneGlyph={renderLaneGlyph}
        sharedTransition={sharedTransition}
        layoutDep={layoutDep}
        tooltipVisible={tooltipVisible}
      />

      <SwimlaneViewport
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
        viewportRef={viewportRef}
        timeToX={timeToX}
        canvasWidth={canvasWidth}
        canPanTimeline={canPanTimeline}
        playheadX={playheadX}
        scrollLeft={scrollLeft}
        handleViewportScroll={handleViewportScroll}
        fadeLeft={fadeLeft}
        fadeRight={fadeRight}
        swimlaneLayout={swimlaneLayout}
        lanesBodyHeight={lanesBodyHeight}
      />
    </div>
  );
}
