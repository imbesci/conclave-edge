import { cn } from "@/lib/utils";
import { AnimatePresence } from "motion/react";
import type { AgentSwimlaneCardProps } from "./agent-swimlane-card-props";
import { useSwimlanePresentation } from "./hooks/useSwimlaneCard";
import { useSwimlaneFrame } from "./hooks/useSwimlaneFrame";
import { useSwimlaneMovement } from "./hooks/useSwimlaneMovement";
import { LaneTooltip } from "./LaneTooltip";
import { renderJumpToLive } from "./logic/jump-to-live";
import { formatSwimlaneTick } from "./logic/swimlane-formats";
import { StageDragPads } from "./StageDragPads";
import { SwimlaneRows } from "./SwimlaneRows";
import { TimelineAxis } from "./TimelineAxis";

type SwimlaneStageProps = {
  props: AgentSwimlaneCardProps;
  swimlaneFrame: ReturnType<typeof useSwimlaneFrame>;
  swimlaneMovement: ReturnType<typeof useSwimlaneMovement>;
  swimlanePresentation: ReturnType<typeof useSwimlanePresentation>;
  visibleTicks: number[];
  cardPresentation: ReturnType<typeof useSwimlanePresentation>["swimlaneLayout"]["cardPresentation"];
};
type StageAxisProps = {
  props: SwimlaneStageProps["props"];
  swimlaneMovement: SwimlaneStageProps["swimlaneMovement"];
  visibleTicks: number[];
  swimlaneTimeline: SwimlaneStageProps["swimlaneFrame"]["swimlaneTimeline"];
  playheadDotColor: "var(--asc-playhead-error)" | "var(--asc-playhead-paused)" | "var(--asc-playhead)";
};
function StageAxis({
  props,
  swimlaneMovement,
  visibleTicks,
  swimlaneTimeline,
  playheadDotColor,
}: StageAxisProps) {
  const { formatTick = formatSwimlaneTick, showPlayhead = true } = props;
  const {
    timeToX,
    canvasWidth,
    canPanTimeline,
    playheadX,
    isScrubActive,
    axisScrub,
    fadeLeft,
    fadeRight,
    timelineNavigation,
  } = swimlaneMovement;
  const { axisScrollRef, handleAxisScroll } = timelineNavigation;
  return (
    <TimelineAxis
      formatTick={formatTick}
      showPlayhead={showPlayhead}
      swimlaneTimeline={swimlaneTimeline}
      timeToX={timeToX}
      canvasWidth={canvasWidth}
      canPanTimeline={canPanTimeline}
      playheadX={playheadX}
      axisScrollRef={axisScrollRef}
      handleAxisScroll={handleAxisScroll}
      isScrubActive={isScrubActive}
      axisScrub={axisScrub}
      fadeLeft={fadeLeft}
      fadeRight={fadeRight}
      visibleTicks={visibleTicks}
      playheadDotColor={playheadDotColor}
    />
  );
}
export function SwimlaneStage({
  props,
  swimlaneFrame,
  swimlaneMovement,
  swimlanePresentation,
  visibleTicks,
  cardPresentation,
}: SwimlaneStageProps) {
  const { fitToWidth = false, showPlayhead = true, autoFollowPlayhead = true } = props;
  const { tooltipId, reducedMotion, swimlaneTimeline } = swimlaneFrame;
  const { labels, laneHover } = swimlaneTimeline;
  const { canPanTimeline, isScrubActive, axisScrub, timelineNavigation } = swimlaneMovement;
  const {
    userPanned,
    isPanning,
    jumpToPlayhead,
    handleStagePointerDown,
    handleStagePointerMove,
    handleStagePointerEnd,
    handleStageClickCapture,
  } = timelineNavigation;
  const { hoveredLane, tooltipTop, tooltipVisible } = swimlanePresentation;
  const { renderLaneGlyph, playheadDotColor } = cardPresentation;
  return (
    <div
      data-testid="swimlane-stage"
      data-panning={isPanning ? "true" : undefined}
      onClickCapture={handleStageClickCapture}
      onDragStart={canPanTimeline ? (e) => e.preventDefault() : undefined}
      onPointerDown={handleStagePointerDown}
      onPointerMove={handleStagePointerMove}
      onPointerUp={handleStagePointerEnd}
      onPointerCancel={handleStagePointerEnd}
      onLostPointerCapture={handleStagePointerEnd}
      className={cn("relative", canPanTimeline && "select-none", isPanning && "ui-asc-panning")}
    >
      <StageDragPads isScrubActive={isScrubActive} canPanTimeline={canPanTimeline} axisScrub={axisScrub} />

      <StageAxis
        props={props}
        swimlaneMovement={swimlaneMovement}
        visibleTicks={visibleTicks}
        swimlaneTimeline={swimlaneTimeline}
        playheadDotColor={playheadDotColor}
      />

      <SwimlaneRows
        props={props}
        swimlaneFrame={swimlaneFrame}
        laneHover={laneHover}
        swimlaneMovement={swimlaneMovement}
        swimlanePresentation={swimlanePresentation}
        renderLaneGlyph={renderLaneGlyph}
      />

      <AnimatePresence>
        {autoFollowPlayhead &&
          userPanned &&
          showPlayhead &&
          !fitToWidth &&
          renderJumpToLive(reducedMotion, labels, jumpToPlayhead, playheadDotColor)}
      </AnimatePresence>

      <LaneTooltip
        tooltipId={tooltipId}
        reducedMotion={reducedMotion}
        hoveredLane={hoveredLane}
        tooltipTop={tooltipTop}
        tooltipVisible={tooltipVisible}
      />
    </div>
  );
}
