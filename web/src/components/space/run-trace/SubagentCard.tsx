import { MatrixLoader } from "@/components/affectui/thinking-state/MatrixLoader";
import { type SubagentStatus, type SubagentRun } from "@/lib/runs/steps/nested-steps";
import { groupSteps } from "@/lib/runs/steps/step-groups";
import { cn } from "@/lib/utils";
import { AlertCircle, Check, ChevronDown, Clock, ShieldCheck } from "lucide-react";
import { type ReactNode, useId, useMemo } from "react";
import type { OpenSteps } from "./run-trace-types";
import { StepGroupView } from "./StepGroupView";

const SUBAGENT_STATUS: Record<SubagentStatus, { words: string; icon: ReactNode }> = {
  running: { words: "Running", icon: <MatrixLoader size={12} active /> },
  waiting: {
    words: "Waiting for approval",
    icon: <ShieldCheck size={13} className="text-amber-600 dark:text-amber-400" />,
  },
  queued: { words: "Queued", icon: <Clock size={13} /> },
  done: { words: "Done", icon: <Check size={13} className="ui-tool__ok" /> },
  failed: { words: "Failed", icon: <AlertCircle size={13} className="text-destructive" /> },
};
const SUBAGENT_ABSORBED_STATUS = {
  words: "Finished",
  icon: <Check size={13} className="text-muted-foreground" />,
};
export function SubagentCard({
  run,
  open,
  silent = false,
  showFailures = true,
}: {
  run: SubagentRun;
  open: OpenSteps;
  silent?: boolean;
  showFailures?: boolean;
}) {
  const panelId = useId();
  const groups = useMemo(() => groupSteps(run.steps), [run.steps]);
  const openIds = [run.delegate?.id, run.taskId]
    .filter((id) => id !== undefined)
    .map((id) => `subagent:${id}`);
  const isOpen = openIds.some(open.isOpen);
  const hideFailure = !showFailures && run.status === "failed";
  const status = hideFailure ? SUBAGENT_ABSORBED_STATUS : SUBAGENT_STATUS[run.status];
  const showFailedStyle = showFailures && run.status === "failed";
  const brief = run.brief?.trim() === run.title ? undefined : run.brief;
  return (
    <div
      className="ui-tool-group"
      data-testid="conclave-subagent"
      data-subagent-status={hideFailure ? "done" : run.status}
      data-open={isOpen || undefined}
    >
      {!silent && (
        <span className="sr-only" role="status" aria-live="polite">
          {`${run.title}: ${status.words}`}
        </span>
      )}
      <button
        type="button"
        aria-expanded={isOpen}
        aria-controls={isOpen ? panelId : undefined}
        onClick={() => openIds.forEach((id) => open.setOpen(id, !isOpen))}
        className="ui-tool-group__head flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-[12.5px] font-medium text-muted-foreground hover:text-foreground cursor-pointer"
      >
        <span className="flex min-w-0 flex-1 items-center gap-2">
          <span className="inline-flex shrink-0">{status.icon}</span>
          <span className="ui-tool-group__label min-w-0 truncate">{run.title}</span>
          {brief && <span className="min-w-0 flex-1 basis-0 truncate font-normal opacity-75">{brief}</span>}
        </span>
        <span className="inline-flex shrink-0 items-center gap-1.5 text-[11.5px] font-normal tabular-nums">
          <span className={cn(showFailedStyle && "text-destructive")}>{status.words}</span>
          {run.stepCount > 0 && (
            <span className="opacity-75">{`· ${run.stepCount} step${run.stepCount === 1 ? "" : "s"}`}</span>
          )}
          <ChevronDown
            size={13}
            className={cn("ui-tool__chevron shrink-0 transition-transform", isOpen && "rotate-180")}
          />
        </span>
      </button>
      {isOpen && (
        <div id={panelId} className="ui-tool-group__list flex flex-col gap-1.5 border-t border-border/60 p-2">
          {brief && (
            <div className="px-2.5 py-1 text-[12.5px] text-muted-foreground whitespace-pre-wrap break-words">
              {brief}
            </div>
          )}
          {showFailures && run.error && (
            <div className="px-2.5 py-1 text-[12.5px] text-destructive whitespace-pre-wrap break-words">
              {run.error}
            </div>
          )}
          {groups.map((g) => (
            <StepGroupView key={g.id} group={g} open={open} />
          ))}
          {groups.length === 0 && (
            <div className="px-2.5 py-1 text-[12px] text-muted-foreground">No steps yet</div>
          )}
        </div>
      )}
    </div>
  );
}
