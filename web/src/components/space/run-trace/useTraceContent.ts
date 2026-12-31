import type { StreamDraft, Artifact } from "@/lib/api";
import { type SubagentInfo, nestSteps } from "@/lib/runs/steps/nested-steps";
import { isStepRunning, type RunStep } from "@/lib/runs/steps/run-step";
import { type RunOutcome, buildRunThinkingSteps } from "@/lib/runs/thinking/build-thinking-steps";
import { useState, useEffect, useMemo } from "react";

export function useQuietFlag(isActive: boolean, updatedAt?: number): boolean {
  const [quiet, setQuiet] = useState(false);
  useEffect(() => {
    if (!isActive || !updatedAt) {
      setQuiet(false);
      return;
    }
    const remaining = 5000 - (Date.now() - updatedAt);
    if (remaining <= 0) {
      setQuiet(true);
      return;
    }
    setQuiet(false);
    const id = window.setTimeout(() => setQuiet(true), remaining);
    return () => window.clearTimeout(id);
  }, [isActive, updatedAt]);
  return quiet;
}
type UseTraceContentOptions = {
  steps: RunStep[];
  rootTaskId: string | undefined;
  subagents: SubagentInfo[] | undefined;
  draft: StreamDraft | undefined;
  files: Artifact[] | undefined;
  isActive: boolean;
  runOutcome: RunOutcome | undefined;
  stoppedLabel: string | null | undefined;
  draftPhase: string | undefined;
};
export function useTraceContent({
  steps,
  rootTaskId,
  subagents,
  draft,
  files,
  isActive,
  runOutcome,
  stoppedLabel,
  draftPhase,
}: UseTraceContentOptions) {
  const writingTool = draft?.writing?.tool;
  const writingLines = draft?.writing?.lines;
  const writingChars = draft?.writing?.chars;
  const writingPreview = isActive && draftPhase === "writing" ? draft?.writing?.preview : undefined;
  const thinkingText = draft?.thinking ?? "";
  const quiet = useQuietFlag(isActive, draft?.updatedAt);
  const nestedItems = useMemo(() => nestSteps(steps, rootTaskId, subagents), [steps, rootTaskId, subagents]);
  const subagentRuns = useMemo(
    () =>
      nestedItems
        .filter((i): i is Extract<typeof i, { kind: "subagent" }> => i.kind === "subagent")
        .map((i) => i.run),
    [nestedItems],
  );
  const leadStepsOnly = useMemo(
    () =>
      nestedItems
        .filter((i): i is Extract<typeof i, { kind: "group" }> => i.kind === "group")
        .flatMap((i) => i.group.steps),
    [nestedItems],
  );
  const hasSubagents = subagentRuns.length > 0;
  const writingSummary = useMemo(
    () =>
      writingTool != null && writingLines != null
        ? { tool: writingTool, lines: writingLines, chars: writingChars }
        : null,
    [writingTool, writingLines, writingChars],
  );
  const effectiveOutcome: RunOutcome =
    runOutcome ??
    (isActive
      ? "running"
      : stoppedLabel
        ? /stop|cancel/i.test(stoppedLabel)
          ? "cancelled"
          : "failed"
        : "done");
  const isRunFailed = !isActive && effectiveOutcome === "failed";
  const thinkingSteps = useMemo(
    () =>
      buildRunThinkingSteps(steps, {
        rootTaskId,
        subagents,
        phase: draftPhase,
        writing: writingSummary,
        isActive,
        runOutcome: effectiveOutcome,
        quietSec: quiet ? 5 : 0,
        files,
        omitSubagents: hasSubagents,
      }),
    [
      steps,
      rootTaskId,
      subagents,
      draftPhase,
      writingSummary,
      isActive,
      effectiveOutcome,
      quiet,
      files,
      hasSubagents,
    ],
  );
  const failedStepCount = useMemo(
    () => steps.filter((s) => !isStepRunning(s) && (s.status === "failed" || Boolean(s.error))).length,
    [steps],
  );
  const hasThinkingText = Boolean(thinkingText.trim());
  const isStopped =
    Boolean(stoppedLabel) || effectiveOutcome === "failed" || effectiveOutcome === "cancelled";
  return {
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
  };
}
