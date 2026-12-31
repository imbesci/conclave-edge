import { ThinkingState } from "@/components/affectui/thinking-state/thinking-state";
import type { SubagentInfo, SubagentRun } from "@/lib/runs/steps/nested-steps";
import type { RunStep } from "@/lib/runs/steps/run-step";
import { type Dispatch, type ReactElement, type SetStateAction, useState } from "react";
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

type ThinkingTraceBodyProps = {
  props: RunThinkingTraceProps;
  draftPhase: string | undefined;
  traceContent: ReturnType<typeof useTraceContent>;
  status: "error" | "done" | "thinking";
  showToolDetails: boolean;
  setShowToolDetails: Dispatch<SetStateAction<boolean>>;
  subagentOpen: OpenSteps;
  headerMeta: ReactElement | undefined;
  inspectableSteps: RunStep[];
  hasExtraBody: boolean;
};

type SubagentRunsProps = { subagentOpen: OpenSteps; subagentRuns: SubagentRun[]; isRunFailed: boolean };

function SubagentRuns({ subagentOpen, subagentRuns, isRunFailed }: SubagentRunsProps) {
  return (
    <div className="run-trace" data-testid="conclave-run-trace">
      {subagentRuns.map((run) => (
        <SubagentCard key={run.id} run={run} open={subagentOpen} silent showFailures={isRunFailed} />
      ))}
    </div>
  );
}

type DetailsToggleProps = {
  showToolDetails: boolean;
  setShowToolDetails: Dispatch<SetStateAction<boolean>>;
  inspectableSteps: RunStep[];
  rootTaskId: string | undefined;
  subagents: SubagentInfo[] | undefined;
  hasSubagents: boolean;
};

function DetailsToggle({
  showToolDetails,
  setShowToolDetails,
  inspectableSteps,
  rootTaskId,
  subagents,
  hasSubagents,
}: DetailsToggleProps) {
  return (
    <ToolDetailsToggle
      rootTaskId={rootTaskId}
      subagents={subagents}
      hasSubagents={hasSubagents}
      showToolDetails={showToolDetails}
      setShowToolDetails={setShowToolDetails}
      inspectableSteps={inspectableSteps}
    />
  );
}

type StepsNoticeProps = {
  inspectableSteps: RunStep[];
  lazyExpandable: boolean;
  loadingSteps: boolean;
  stepsUnavailable: boolean;
  writingPreview: string | undefined;
  hasSubagents: boolean;
  hasThinkingText: boolean;
};

function StepsNotice({
  inspectableSteps,
  lazyExpandable,
  loadingSteps,
  stepsUnavailable,
  writingPreview,
  hasSubagents,
  hasThinkingText,
}: StepsNoticeProps) {
  return (
    <>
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
    </>
  );
}

function ThinkingTraceBody({
  props,
  draftPhase,
  traceContent,
  status,
  showToolDetails,
  setShowToolDetails,
  subagentOpen,
  headerMeta,
  inspectableSteps,
  hasExtraBody,
}: ThinkingTraceBodyProps) {
  const {
    rootTaskId,
    subagents,
    startedAt,
    durationMs,
    isActive,
    stoppedLabel,
    onDetails,
    onCancel,
    extraActions,
    lazyExpandable = false,
    loadingSteps = false,
    stepsUnavailable = false,
    onOpenChange,
  } = props;
  const {
    writingPreview,
    thinkingText,
    subagentRuns,
    hasSubagents,
    isRunFailed,
    thinkingSteps,
    hasThinkingText,
  } = traceContent;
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
            <StepsNotice
              inspectableSteps={inspectableSteps}
              lazyExpandable={lazyExpandable}
              loadingSteps={loadingSteps}
              stepsUnavailable={stepsUnavailable}
              writingPreview={writingPreview}
              hasSubagents={hasSubagents}
              hasThinkingText={hasThinkingText}
            />
            {hasSubagents && (
              <SubagentRuns
                subagentOpen={subagentOpen}
                subagentRuns={subagentRuns}
                isRunFailed={isRunFailed}
              />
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
              <DetailsToggle
                showToolDetails={showToolDetails}
                setShowToolDetails={setShowToolDetails}
                inspectableSteps={inspectableSteps}
                rootTaskId={rootTaskId}
                subagents={subagents}
                hasSubagents={hasSubagents}
              />
            )}
          </div>
        )}
      </ThinkingState>
    </div>
  );
}

export function RunThinkingTrace(props: RunThinkingTraceProps) {
  const {
    steps,
    rootTaskId,
    subagents,
    draft,
    files,
    isActive,
    runOutcome,
    stoppedLabel,
    lazyExpandable = false,
  } = props;
  const draftPhase = draft?.phase;
  const traceContent = useTraceContent({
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
  const {
    writingPreview,
    leadStepsOnly,
    hasSubagents,
    isRunFailed,
    thinkingSteps,
    failedStepCount,
    hasThinkingText,
    isStopped,
  } = traceContent;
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
    <ThinkingTraceBody
      props={props}
      draftPhase={draftPhase}
      traceContent={traceContent}
      status={status}
      showToolDetails={showToolDetails}
      setShowToolDetails={setShowToolDetails}
      subagentOpen={subagentOpen}
      headerMeta={headerMeta}
      inspectableSteps={inspectableSteps}
      hasExtraBody={hasExtraBody}
    />
  );
}
