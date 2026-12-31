import type { StreamDraft, Artifact } from "@/lib/api";
import { useShowAgentSteps } from "@/lib/account/preferences";
import { mergeSteps, fromTaskStep, fromActivity, type RunStep } from "@/lib/runs/steps/run-step";
import {
  wereRunStepsRequested,
  getRunSnapshot,
  useRunState,
  useRunUnavailable,
  isRunUnavailable,
  markRunStepsRequested,
} from "@/lib/runs/run-store";
import { useSpace } from "@/lib/rooms/space-context";
import { cn } from "@/lib/utils";
import { type ReactElement, useState, useMemo, type Dispatch, type SetStateAction } from "react";
import { ResetPythonButton } from "../aside/ResetPythonButton";
import { RunThinkingTrace } from "../run-trace/RunThinkingTrace";
import { QuietRunLine } from "../run-trace/QuietRunLine";
import { TERMINAL } from "./feed-types";

type TaskRunTurnProps = {
  taskId: string;
  files: Artifact[] | undefined;
  quiet: boolean;
  lastDraft: StreamDraft | undefined;
  setRequestedTaskId: Dispatch<SetStateAction<string | null>>;
  stepsRequested: boolean;
  runUnavailable: boolean;
  isActive: boolean;
  runOutcome: "running" | "failed" | "cancelled" | "done";
  resetPython: ReactElement | undefined;
  shared: {
    steps: RunStep[];
    startedAt: string | undefined;
    durationMs: number | undefined;
    stoppedLabel: string | null;
    onDetails: (() => void) | undefined;
    onCancel: (() => void) | undefined;
  };
  lazyExpandable: boolean;
  loadingSteps: boolean;
};

function TaskRunTurn({
  taskId,
  files,
  quiet,
  lastDraft,
  setRequestedTaskId,
  stepsRequested,
  runUnavailable,
  isActive,
  runOutcome,
  resetPython,
  shared,
  lazyExpandable,
  loadingSteps,
}: TaskRunTurnProps) {
  return (
    <div className={cn("ai-turn task-run", isActive && "stream-live-shell")}>
      {quiet ? (
        <QuietRunLine {...shared} />
      ) : (
        <RunThinkingTrace
          {...shared}
          rootTaskId={taskId}
          subagents={lastDraft?.subagents}
          draft={lastDraft}
          files={files}
          isActive={isActive}
          runOutcome={runOutcome}
          extraActions={resetPython}
          lazyExpandable={lazyExpandable}
          loadingSteps={loadingSteps}
          stepsUnavailable={stepsRequested && runUnavailable}
          onOpenChange={(open) => {
            if (open && !stepsRequested) {
              markRunStepsRequested(taskId);
              setRequestedTaskId(taskId);
            }
          }}
        />
      )}
    </div>
  );
}

type TaskRunProps = {
  taskId: string;
  startedAt?: string;
  knownStatus?: string;
  knownDurationMs?: number;
  draft?: StreamDraft;
  files?: Artifact[];
  inThread?: boolean;
  threadRootId?: string | null;
  onOpenTask?: (taskId: string) => void;
  onCancel?: (taskId: string) => void;
};

export function TaskRun({
  taskId,
  startedAt,
  knownStatus,
  knownDurationMs,
  draft,
  files,
  inThread = false,
  threadRootId,
  onOpenTask,
  onCancel,
}: TaskRunProps) {
  const { spaceId } = useSpace();
  const quiet = !useShowAgentSteps();
  const [lastDraft, setLastDraft] = useState(draft);
  if (draft && draft !== lastDraft) setLastDraft(draft);
  const [requestedTaskId, setRequestedTaskId] = useState<string | null>(() =>
    wereRunStepsRequested(taskId) ? taskId : null,
  );
  const stepsRequested = requestedTaskId === taskId || wereRunStepsRequested(taskId);

  const isKnownFinished = Boolean(knownStatus && TERMINAL.includes(knownStatus));
  const needsLiveSettle = Boolean(draft || lastDraft);
  const hasCachedSnapshot = Boolean(getRunSnapshot(taskId));
  const shouldFetchRun =
    !isKnownFinished || (!quiet && (needsLiveSettle || inThread || hasCachedSnapshot || stepsRequested));

  const run = useRunState(shouldFetchRun ? taskId : undefined, {
    active: !isKnownFinished,
    streaming: Boolean(draft),
    settle: isKnownFinished && (needsLiveSettle || stepsRequested),
    initialDelayMs: isKnownFinished && !inThread && !stepsRequested ? 180 : undefined,
  });
  const runUnavailable =
    useRunUnavailable(shouldFetchRun ? taskId : undefined) || (shouldFetchRun && isRunUnavailable(taskId));

  const resolvedStatus =
    run && TERMINAL.includes(run.status)
      ? run.status
      : (knownStatus ?? run?.status ?? (lastDraft ? "running" : undefined));
  const isActive = Boolean(resolvedStatus) && !TERMINAL.includes(resolvedStatus!);
  const savedSteps = run?.workflow?.steps;
  const liveActivities = lastDraft?.activities;
  const steps = useMemo(
    () => mergeSteps((savedSteps ?? []).map(fromTaskStep), (liveActivities ?? []).map(fromActivity), taskId),
    [savedSteps, liveActivities, taskId],
  );
  if (!resolvedStatus) return null;

  const stopped =
    resolvedStatus === "failed" ? "Run failed" : resolvedStatus.startsWith("cancel") ? "Run stopped" : null;
  if (quiet && !isActive && !stopped) return null;
  const runOutcome = isActive
    ? "running"
    : resolvedStatus === "failed"
      ? "failed"
      : resolvedStatus.startsWith("cancel")
        ? "cancelled"
        : "done";
  const resetPython =
    !isActive && steps.some((s) => s.tool.startsWith("sandbox.")) ? (
      <ResetPythonButton spaceId={spaceId} threadRootId={threadRootId} compact />
    ) : undefined;

  const shared = {
    steps,
    startedAt: isActive ? (startedAt ?? lastDraft?.started_at) : undefined,
    durationMs: !isActive ? (run?.usage?.latency_ms ?? knownDurationMs) : undefined,
    stoppedLabel: stopped,
    onDetails: onOpenTask ? () => onOpenTask(taskId) : undefined,
    onCancel: onCancel ? () => onCancel(taskId) : undefined,
  };
  const lazyExpandable = isKnownFinished && !quiet && (!run || stepsRequested) && !needsLiveSettle;
  const loadingSteps = stepsRequested && !run && !runUnavailable;

  return (
    <TaskRunTurn
      taskId={taskId}
      files={files}
      quiet={quiet}
      lastDraft={lastDraft}
      setRequestedTaskId={setRequestedTaskId}
      stepsRequested={stepsRequested}
      runUnavailable={runUnavailable}
      isActive={isActive}
      runOutcome={runOutcome}
      resetPython={resetPython}
      shared={shared}
      lazyExpandable={lazyExpandable}
      loadingSteps={loadingSteps}
    />
  );
}
