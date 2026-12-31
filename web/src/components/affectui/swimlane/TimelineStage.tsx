import { cn } from "@/lib/utils";
import type { ReactNode } from "react";
import { TimelineTaskPill } from "./TimelineTaskPill";
import { ActiveConnectors } from "./ActiveConnectors";
import { HandoffConnectors } from "./HandoffConnectors";
import { DefaultTaskSourceGlyph } from "./DefaultTaskSourceGlyph";
import { useSwimlaneLayout } from "./hooks/useSwimlaneLayout";
import { useSwimlaneTimeline } from "./hooks/useSwimlaneTimeline";
import { resolveTaskEffectiveStatus, resolveLaneTone } from "./logic/resolve-status";
import { clampValue } from "./logic/clamp-value";
import { computeTaskFillRatio } from "./logic/compute-task-fill-ratio";
import type {
  NormalizedSwimlaneTask,
  SwimlaneAgent,
  SwimlaneCardStatus,
  SwimlaneTask,
  SwimlaneTone,
} from "./swimlane-types";
import { MIN_TASK_WIDTH, PILL_HEIGHT } from "./swimlane-constants";

export const LABEL_CHAR_WIDTH = 7.2;
export const MIN_LABEL_ROOM = 34;
type PillContentProps = {
  renderSource: ((source: string, state: { muted: boolean }) => ReactNode) | undefined;
  task: NormalizedSwimlaneTask;
  labelShift: number;
  showLabel: boolean;
  showMark: boolean;
  muted: boolean;
};
export function PillContent({
  renderSource,
  task,
  labelShift,
  showLabel,
  showMark,
  muted,
}: PillContentProps) {
  return (
    <span
      className={cn(
        "flex h-full w-full items-center gap-[7px] overflow-hidden",
        showLabel ? "pr-[10px]" : "justify-center",
      )}
      style={showLabel ? { paddingLeft: 10 + labelShift } : undefined}
    >
      {!showMark ? null : task.icon ? (
        <span
          aria-hidden="true"
          className="inline-flex shrink-0 items-center"
          style={muted ? { filter: "grayscale(1)", opacity: 0.5 } : undefined}
        >
          {task.icon}
        </span>
      ) : task.source ? (
        renderSource ? (
          <span aria-hidden="true" className="inline-flex shrink-0 items-center">
            {renderSource(task.source, { muted })}
          </span>
        ) : (
          <DefaultTaskSourceGlyph source={task.source} muted={muted} />
        )
      ) : null}
      <span
        className={cn(
          "truncate text-[13px] font-[480] leading-none tracking-[-0.01em]",
          !showLabel && "sr-only",
        )}
      >
        {task.label}
      </span>
    </span>
  );
}
type PlayheadLineProps = { status: SwimlaneCardStatus; playheadX: number };
export function PlayheadLine({ status, playheadX }: PlayheadLineProps) {
  return (
    <div
      aria-hidden="true"
      data-testid="swimlane-playhead"
      className="pointer-events-none absolute bottom-0 top-0 z-[12]"
      style={{
        left: playheadX,
        transform: "translateX(-50%)",
      }}
    >
      <div
        className="mx-auto h-full w-[1.25px]"
        style={{
          backgroundColor:
            status === "error"
              ? "color-mix(in srgb, var(--asc-playhead-error) 55%, transparent)"
              : status === "paused"
                ? "color-mix(in srgb, var(--asc-playhead-paused) 55%, transparent)"
                : "var(--asc-playhead-line)",
        }}
      />
    </div>
  );
}
export type TimelineStageProps = {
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
  timeToX: (t: number) => number;
  canvasWidth: number;
  canPanTimeline: boolean;
  playheadX: number;
  scrollLeft: number;
  fadeLeft: boolean;
  swimlaneLayout: ReturnType<typeof useSwimlaneLayout>;
  lanesBodyHeight: number;
};
type TaskBarsProps = { props: TimelineStageProps; pillBoxes: Map<string, { left: number; width: number }> };

function TaskBars({ props, pillBoxes }: TaskBarsProps) {
  const {
    lanes,
    tasks,
    fitToWidth,
    renderSource,
    onTaskClick,
    onTaskHover,
    timeToX,
    canPanTimeline,
    scrollLeft,
    fadeLeft,
    swimlaneTimeline,
    swimlaneLayout,
  } = props;
  const { labels, currentTime, normalizedTasks } = swimlaneTimeline;
  const { packed, laneIndexMap } = swimlaneLayout;
  return (
    <>
      {normalizedTasks.map((task) => {
        const rowIdx = laneIndexMap.get(task.laneId);
        const centerY = packed.taskCenterY.get(task.id);
        if (rowIdx === undefined || centerY === undefined) return null;
        const lane = lanes[rowIdx]!;
        const fillRatio = computeTaskFillRatio(task, currentTime);
        const effStatus = resolveTaskEffectiveStatus(task, currentTime);
        const isError = effStatus === "error";
        const tone: SwimlaneTone = isError ? "rose" : (task.tone ?? resolveLaneTone(lane, rowIdx));

        const box = pillBoxes.get(task.id);
        const left = box?.left ?? timeToX(task.start);
        const width = box?.width ?? Math.max(MIN_TASK_WIDTH, timeToX(task.end) - left);
        const top = centerY - PILL_HEIGHT / 2;
        const hiddenLeft = fitToWidth ? 0 : scrollLeft + (fadeLeft ? 22 : 0) - left;
        const labelRoom = 30 + (task.icon || task.source ? 21 : 0) + task.label.length * LABEL_CHAR_WIDTH;
        const labelShift = clampValue(hiddenLeft, 0, Math.max(0, width - labelRoom));
        const isInProgress = fillRatio > 0.005 && fillRatio < 0.995;
        const clipRightPct = (1 - fillRatio) * 100;
        const statusWord = labels.statusSuffix[effStatus];
        const accessibleTaskName = task.meta
          ? `${task.label}, ${statusWord} — ${task.meta}`
          : `${task.label}, ${statusWord}`;

        const hasMark = Boolean(task.icon || task.source);
        const showLabel = width - 20 - (hasMark ? 21 : 0) >= MIN_LABEL_ROOM;
        const showMark = hasMark && (showLabel || width >= MIN_TASK_WIDTH);
        const renderPillInner = (muted: boolean) => (
          <PillContent
            renderSource={renderSource}
            task={task}
            labelShift={labelShift}
            showLabel={showLabel}
            showMark={showMark}
            muted={muted}
          />
        );

        const interactive = Boolean(onTaskClick);
        const originalTask = tasks.find((orig) => orig.id === task.id) ?? task;

        return (
          <TimelineTaskPill
            key={task.id}
            onTaskClick={onTaskClick}
            onTaskHover={onTaskHover}
            canPanTimeline={canPanTimeline}
            task={task}
            fillRatio={fillRatio}
            effStatus={effStatus}
            tone={tone}
            left={left}
            width={width}
            top={top}
            isInProgress={isInProgress}
            clipRightPct={clipRightPct}
            statusWord={statusWord}
            accessibleTaskName={accessibleTaskName}
            renderPillInner={renderPillInner}
            interactive={interactive}
            originalTask={originalTask}
          />
        );
      })}
    </>
  );
}

export function TimelineStage(props: TimelineStageProps) {
  const { status, showPlayhead, clipId, timeToX, canvasWidth, playheadX, swimlaneLayout, lanesBodyHeight } =
    props;
  const { pillLayout } = swimlaneLayout;

  const { pillBoxes, connectors, visibleTicks } = pillLayout;

  return (
    <div className="relative h-full" style={{ width: canvasWidth }}>
      {visibleTicks.map((t) => (
        <div
          key={`grid-${t}`}
          aria-hidden="true"
          className="pointer-events-none absolute bottom-[4px] top-0 w-px"
          style={{
            left: timeToX(t),
            backgroundColor: "var(--asc-gridline)",
          }}
        />
      ))}

      <HandoffConnectors
        clipId={clipId}
        canvasWidth={canvasWidth}
        playheadX={playheadX}
        connectors={connectors}
        lanesBodyHeight={lanesBodyHeight}
      />

      <ActiveConnectors
        clipId={clipId}
        canvasWidth={canvasWidth}
        playheadX={playheadX}
        connectors={connectors}
        lanesBodyHeight={lanesBodyHeight}
      />

      <TaskBars props={props} pillBoxes={pillBoxes} />

      {showPlayhead && <PlayheadLine status={status} playheadX={playheadX} />}
    </div>
  );
}
