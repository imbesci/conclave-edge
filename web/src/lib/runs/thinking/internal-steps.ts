import type { ThinkingStep, ThinkingSource } from "@/components/affectui/thinking-state/thinking-state-types";
import type { Artifact } from "@/lib/api";
import type { SubagentRun } from "../steps/nested-steps";
import type { StepGroup } from "../steps/step-groups";
import { isGatherStep, runStepToThinkingSource } from "@/lib/runs/thinking/step-sources";
import type { RunOutcome } from "./build-thinking-steps";

export type InternalStep = ThinkingStep & {
  _failedCount: number;
  _firstError?: string;
};
export function firstLine(text?: string): string | undefined {
  if (!text) return undefined;
  const line = text
    .split(/\r?\n/)
    .find((l) => l.trim())
    ?.trim();
  if (!line) return undefined;
  return line.length > 120 ? `${line.slice(0, 119)}…` : line;
}
export function formatFailureDetail(failedCount: number, firstError?: string): string | undefined {
  if (failedCount <= 0) return undefined;
  const prefix = `${failedCount} ${failedCount === 1 ? "step" : "steps"} failed`;
  const brief = firstLine(firstError);
  return brief ? `${prefix}: ${brief}` : prefix;
}
export function stepGroupToInternalStep(
  group: StepGroup,
  files: Artifact[] | undefined,
  runOutcome: RunOutcome,
): InternalStep {
  const showFailures = runOutcome === "failed";
  const allFailed =
    showFailures &&
    group.failed > 0 &&
    !group.running &&
    group.steps.every((s) => s.status === "failed" || Boolean(s.error));
  const allQueued = group.running && group.steps.every((s) => s.status === "queued");
  const waitingStep = group.running ? group.steps.find((s) => s.status === "waiting") : undefined;
  const firstErr = group.steps.find((s) => s.error)?.error;

  let status: ThinkingStep["status"];
  let interrupted = false;
  if (group.running) {
    if (runOutcome === "running") {
      status = allQueued ? "pending" : "active";
    } else if (runOutcome === "done") {
      status = "done";
    } else {
      status = "error";
      interrupted = true;
    }
  } else {
    status = allFailed ? "error" : "done";
  }

  const isSearch = group.steps.length > 0 && group.steps.every(isGatherStep);

  const sources: ThinkingSource[] = [];
  if (isSearch) {
    const seen = new Set<string>();
    for (const s of group.steps) {
      const chip = runStepToThinkingSource(s, files);
      if (chip && !seen.has(chip.id)) {
        seen.add(chip.id);
        sources.push(chip);
      }
    }
  }

  const label =
    isSearch && sources.length > 0 ? (status === "active" ? "Searching" : "Searched") : group.title;

  let detail: string | undefined;
  if (interrupted) {
    detail =
      runOutcome === "cancelled" ? "Stopped before it finished." : (firstLine(firstErr) ?? "Interrupted.");
  } else if (waitingStep) {
    detail = waitingStep.detail || "Waiting for approval";
  } else if (allFailed) {
    detail = firstLine(firstErr) ?? formatFailureDetail(group.failed);
  } else if (showFailures && group.failed > 0) {
    detail = formatFailureDetail(group.failed, firstErr);
  }

  return {
    id: group.id,
    kind: isSearch ? "search" : "default",
    label,
    status,
    sources: sources.length > 0 ? sources : undefined,
    detail,
    _failedCount: showFailures ? (interrupted ? Math.max(1, group.failed) : group.failed) : 0,
    _firstError: showFailures ? firstErr : undefined,
  };
}
export function subagentToInternalStep(
  run: SubagentRun,
  files?: Artifact[],
  showFailures = false,
): InternalStep {
  const isFailed = showFailures && run.status === "failed";
  const status: ThinkingStep["status"] = isFailed
    ? "error"
    : run.status === "done" || run.status === "failed"
      ? "done"
      : run.status === "queued"
        ? "pending"
        : "active";

  const sources: ThinkingSource[] = [];
  const seen = new Set<string>();
  for (const s of run.steps) {
    if (!isGatherStep(s)) continue;
    const chip = runStepToThinkingSource(s, files);
    if (chip && !seen.has(chip.id)) {
      seen.add(chip.id);
      sources.push(chip);
    }
  }

  const label = run.brief ? `${run.title}: ${run.brief}` : run.title;
  const detail = isFailed
    ? firstLine(run.error)
    : run.status === "waiting"
      ? "Waiting for approval"
      : run.stepCount > 0
        ? `${run.stepCount} step${run.stepCount === 1 ? "" : "s"}`
        : undefined;

  return {
    id: `sub:${run.id}`,
    kind: sources.length > 0 ? "search" : "default",
    label,
    status,
    sources: sources.length > 0 ? sources : undefined,
    detail,
    _failedCount: isFailed ? 1 : 0,
    _firstError: isFailed ? run.error : undefined,
  };
}
