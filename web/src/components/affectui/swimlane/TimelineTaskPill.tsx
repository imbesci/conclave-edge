import { cn } from "@/lib/utils";
import type { JSX } from "react";
import { PILL_HEIGHT } from "./swimlane-constants";
import type {
  SwimlaneTask,
  NormalizedSwimlaneTask,
  SwimlaneTaskStatus,
  SwimlaneTone,
} from "./swimlane-types";

type PillProgressFillProps = {
  fillRatio: number;
  clipRightPct: number;
  renderPillInner: (muted: boolean) => JSX.Element;
};
export function PillProgressFill({ fillRatio, clipRightPct, renderPillInner }: PillProgressFillProps) {
  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 rounded-[9px]"
      style={{
        backgroundColor: "var(--asc-tone-pill-bg)",
        border: "1px solid var(--asc-tone-pill-border)",
        color: "var(--asc-tone-pill-ink)",
        clipPath: fillRatio < 1 ? `inset(0 ${clipRightPct.toFixed(3)}% 0 0)` : undefined,
      }}
    >
      {renderPillInner(false)}
    </div>
  );
}
type TimelineTaskPillProps = {
  onTaskClick: ((task: SwimlaneTask) => void) | undefined;
  onTaskHover: ((task: SwimlaneTask | null) => void) | undefined;
  canPanTimeline: boolean;
  task: NormalizedSwimlaneTask;
  fillRatio: number;
  effStatus: SwimlaneTaskStatus;
  tone: SwimlaneTone;
  left: number;
  width: number;
  top: number;
  isInProgress: boolean;
  clipRightPct: number;
  statusWord: string;
  accessibleTaskName: string;
  renderPillInner: (muted: boolean) => JSX.Element;
  interactive: boolean;
  originalTask: SwimlaneTask;
};

export function TimelineTaskPill({
  onTaskClick,
  onTaskHover,
  canPanTimeline,
  task,
  fillRatio,
  effStatus,
  tone,
  left,
  width,
  top,
  isInProgress,
  clipRightPct,
  statusWord,
  accessibleTaskName,
  renderPillInner,
  interactive,
  originalTask,
}: TimelineTaskPillProps) {
  return (
    <div
      data-task-pill="true"
      data-testid={`swimlane-task-${task.id}`}
      data-task-status={effStatus}
      data-tone={tone}
      title={task.meta ? `${task.label} — ${task.meta}` : task.label}
      role={interactive ? "button" : undefined}
      tabIndex={interactive ? 0 : undefined}
      aria-label={interactive ? accessibleTaskName : undefined}
      onClick={interactive ? () => onTaskClick?.(originalTask) : undefined}
      onKeyDown={
        interactive
          ? (e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                onTaskClick?.(originalTask);
              }
            }
          : undefined
      }
      onMouseEnter={onTaskHover ? () => onTaskHover(originalTask) : undefined}
      onMouseLeave={onTaskHover ? () => onTaskHover(null) : undefined}
      className={cn(
        "ui-asc-focus absolute z-[6] rounded-[9px]",
        interactive && "ui-asc-pill-btn cursor-pointer transition-[filter] duration-150",
        !interactive && canPanTimeline && "cursor-grab active:cursor-grabbing",
      )}
      style={{ left, top, width, height: PILL_HEIGHT }}
    >
      {!interactive && (
        <span className="sr-only">
          {`, ${statusWord}`}
          {task.meta ? ` — ${task.meta}` : ""}
        </span>
      )}

      <div
        aria-hidden={interactive ? "true" : undefined}
        className="absolute inset-0 rounded-[9px]"
        style={{
          backgroundColor: "var(--asc-pill-pending-bg)",
          border: "1px solid var(--asc-pill-pending-border)",
          color: "var(--asc-pill-pending-ink)",
        }}
      >
        {renderPillInner(true)}
      </div>

      {fillRatio > 0 && (
        <PillProgressFill
          fillRatio={fillRatio}
          clipRightPct={clipRightPct}
          renderPillInner={renderPillInner}
        />
      )}

      {isInProgress && (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute bottom-[2px] top-[2px] z-[8] w-[2.5px] rounded-full"
          style={{
            left: `calc(${(fillRatio * 100).toFixed(3)}% - 1.25px)`,
            backgroundColor:
              effStatus === "paused" ? "var(--asc-playhead-paused)" : "var(--asc-tone-pill-edge)",
          }}
        />
      )}
    </div>
  );
}
