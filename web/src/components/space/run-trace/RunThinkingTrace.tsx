import { ThinkingState } from "@/components/affectui/thinking-state/thinking-state";
import type { SubagentInfo } from "@/lib/runs/steps/nested-steps";
import type { RunStep } from "@/lib/runs/steps/run-step";
import { type Dispatch, type SetStateAction, useState } from "react";
import { RunTrace } from "./RunTrace";
import { runActions } from "./run-trace-helpers";
import type { RunThinkingTraceProps, OpenSteps } from "./run-trace-types";
import { SubagentCard } from "./SubagentCard";
import { ThinkingLine } from "./ThinkingLine";
import { useTraceContent } from "./useTraceContent";

type ToolDetailsToggleProps = {
  rootTaskId: string | undefined;
  subagents: SubagentInfo[] | undefined;
  hasSubagents: boolean;
  showToolDetails: boolean;
  setShowToolDetails: Dispatch<SetStateAction<boolean>>;
  inspectableSteps: RunStep[];
};
function ToolDetailsToggle({
  rootTaskId,
  subagents,
  hasSubagents,
  showToolDetails,
  setShowToolDetails,
  inspectableSteps,
}: ToolDetailsToggleProps) {
  return (
    <div>
      <button
        type="button"
        className="link-btn text-[12px] text-muted-foreground"
        aria-expanded={showToolDetails}
        onClick={() => setShowToolDetails((v) => !v)}
      >
        {showToolDetails
          ? "Hide tool payloads"
          : `Inspect ${inspectableSteps.length} ${hasSubagents ? "lead " : ""}tool ${inspectableSteps.length === 1 ? "call" : "calls"}`}
      </button>
      {showToolDetails && (
        <div className="mt-1.5">
          <RunTrace
            steps={inspectableSteps}
            rootTaskId={rootTaskId}
            subagents={hasSubagents ? undefined : subagents}
          />
        </div>
      )}
    </div>
  );
}

export function RunThinkingTrace({
  steps,
  rootTaskId,
  subagents,
  draft,
  files,
  startedAt,
  durationMs,
  isActive,
  runOutcome,
  stoppedLabel,
  onDetails,
  onCancel,
  extraActions,
  lazyExpandable = false,
  loadingSteps = false,
  stepsUnavailable = false,
  onOpenChange,
}: RunThinkingTraceProps) {
  const draftPhase = draft?.phase;
  const {
    writingPreview,
    thinkingText,
    subagentRuns,
    leadStepsOnly,
    hasSubagents,
    isRunFailed,
    thinkingSteps,
    failedStepCount,
    hasThinkingText,
    isStopped,
  } = useTraceContent({
    steps,
    rootTaskId,
    subagents,
    draft,
    files,
    isActive,
    runOutcome,
    stoppedLabel,
    draftPhase,
  });
  const status = isActive ? "thinking" : isStopped ? "error" : "done";
  const [showToolDetails, setShowToolDetails] = useState(false);
  const [openSubagentSteps, setOpenSubagentSteps] = useState<Record<string, boolean>>({});
  if (
    !isActive &&
    !isStopped &&
    !lazyExpandable &&
    thinkingSteps.length === 0 &&
    !hasSubagents &&
    !hasThinkingText
  ) {
    return null;
  }
  const subagentOpen: OpenSteps = {
    isOpen: (id) => Boolean(openSubagentSteps[id]),
    setOpen: (id, next) =>
      setOpenSubagentSteps((prev) => (Boolean(prev[id]) === next ? prev : { ...prev, [id]: next })),
  };
  const headerMeta =
    isRunFailed && failedStepCount > 0 ? (
      <span className="shrink-0 text-[12px] font-medium tabular-nums text-destructive dark:text-red-400">
        · {failedStepCount} failed
      </span>
    ) : undefined;
  const inspectableSteps = hasSubagents ? leadStepsOnly : steps;
  const hasExtraBody = Boolean(
    hasSubagents || writingPreview || hasThinkingText || inspectableSteps.length > 0 || lazyExpandable,
  );
  return (
    <div className="working-line-wrap">
      <ThinkingState
        status={status}
        title="Thinking"
        doneLabel="Thought"
        errorLabel={stoppedLabel ?? (isRunFailed ? "Run failed" : "Stopped")}
        startedAt={isActive ? startedAt : undefined}
        durationMs={!isActive ? durationMs : undefined}
        headerMeta={headerMeta}
        announce={isActive}
        steps={thinkingSteps}
        variant="minimal"
        defaultOpen={isActive}
        collapseOnDone
        onOpenChange={onOpenChange}
        actions={runActions(onDetails, isActive ? onCancel : undefined, extraActions)}
      >
        {hasExtraBody && (
          <div className="flex flex-col gap-2">
            {loadingSteps && !hasSubagents && inspectableSteps.length === 0 && (
              <div className="text-[12px] text-muted-foreground">Loading steps…</div>
            )}
            {!loadingSteps &&
              stepsUnavailable &&
              !hasSubagents &&
              !writingPreview &&
              !hasThinkingText &&
              inspectableSteps.length === 0 && (
                <div className="text-[12px] text-muted-foreground">Steps unavailable for this run.</div>
              )}
            {!loadingSteps &&
              !stepsUnavailable &&
              lazyExpandable &&
              !hasSubagents &&
              !writingPreview &&
              !hasThinkingText &&
              inspectableSteps.length === 0 && (
                <div className="text-[12px] text-muted-foreground">No recorded tool steps for this run.</div>
              )}
            {hasSubagents && (
              <div className="run-trace" data-testid="conclave-run-trace">
                {subagentRuns.map((run) => (
                  <SubagentCard
                    key={run.id}
                    run={run}
                    open={subagentOpen}
                    silent
                    showFailures={isRunFailed}
                  />
                ))}
              </div>
            )}

            {writingPreview && (
              <pre className="writing-preview" data-testid="conclave-writing-preview" aria-live="off">
                <code>{writingPreview}</code>
              </pre>
            )}

            {hasThinkingText && (
              <ThinkingLine text={thinkingText} live={isActive && draftPhase === "thinking"} nested />
            )}

            {inspectableSteps.length > 0 && (
              <ToolDetailsToggle
                rootTaskId={rootTaskId}
                subagents={subagents}
                hasSubagents={hasSubagents}
                showToolDetails={showToolDetails}
                setShowToolDetails={setShowToolDetails}
                inspectableSteps={inspectableSteps}
              />
            )}
          </div>
        )}
      </ThinkingState>
    </div>
  );
}
