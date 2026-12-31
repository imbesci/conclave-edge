import type { ThinkingStep } from "@/components/affectui/thinking-state/thinking-state-types";
import type { StreamDraft, Artifact } from "@/lib/api";
import { type SubagentInfo, nestSteps } from "../steps/nested-steps";
import { phaseWords } from "../steps/phase-words";
import { type RunStep } from "../steps/run-step";
import {
  type InternalStep,
  stepGroupToInternalStep,
  firstLine,
  formatFailureDetail,
  subagentToInternalStep,
} from "@/lib/runs/thinking/internal-steps";

export type RunOutcome = "running" | "done" | "failed" | "cancelled";

export type BuildRunThinkingOptions = {
  rootTaskId?: string;
  subagents?: SubagentInfo[];
  phase?: StreamDraft["phase"];
  writing?: StreamDraft["writing"];
  isActive: boolean;
  runOutcome?: RunOutcome;
  quietSec?: number;
  files?: Artifact[];
  omitSubagents?: boolean;
};

export function buildRunThinkingSteps(
  steps: RunStep[],
  {
    rootTaskId,
    subagents,
    phase,
    writing,
    isActive,
    runOutcome,
    quietSec = 0,
    files,
    omitSubagents = false,
  }: BuildRunThinkingOptions,
): ThinkingStep[] {
  const outcome: RunOutcome = runOutcome ?? (isActive ? "running" : "done");
  const nested = nestSteps(steps, rootTaskId, subagents);
  const out: InternalStep[] = [];

  for (const item of nested) {
    if (item.kind === "group") {
      const next = stepGroupToInternalStep(item.group, files, outcome);
      const prev = out[out.length - 1];
      if (prev && prev.kind === "search" && next.kind === "search") {
        const seen = new Set((prev.sources ?? []).map((s) => s.id));
        const mergedSources = [...(prev.sources ?? [])];
        for (const s of next.sources ?? []) {
          if (!seen.has(s.id)) {
            seen.add(s.id);
            mergedSources.push(s);
          }
        }
        const running = prev.status === "active" || next.status === "active";
        const bothErrored = !running && prev.status === "error" && next.status === "error";
        const totalFailed = prev._failedCount + next._failedCount;
        const firstErr = prev._firstError ?? next._firstError;
        out[out.length - 1] = {
          ...prev,
          label: mergedSources.length > 0 ? (running ? "Searching" : "Searched") : next.label,
          status: running ? "active" : bothErrored ? "error" : "done",
          sources: mergedSources.length > 0 ? mergedSources : undefined,
          detail: bothErrored
            ? (firstLine(firstErr) ?? formatFailureDetail(totalFailed) ?? next.detail ?? prev.detail)
            : (formatFailureDetail(totalFailed, firstErr) ?? next.detail ?? prev.detail),
          _failedCount: totalFailed,
          _firstError: firstErr,
        };
      } else {
        out.push(next);
      }
    } else if (!omitSubagents) {
      out.push(subagentToInternalStep(item.run, files, outcome === "failed"));
    }
  }

  const hasActiveTimelineStep = out.some((s) => s.status === "active");
  const hasRunningSubagent = nested.some(
    (i) => i.kind === "subagent" && i.run.status !== "done" && i.run.status !== "failed",
  );
  if (
    isActive &&
    !hasActiveTimelineStep &&
    (!omitSubagents || !hasRunningSubagent || phase === "writing" || phase === "thinking")
  ) {
    const words = phaseWords({ phase, writing }, quietSec);
    const announcement = phase === "writing" && writing ? (words.split(" · ")[0] ?? words) : words;
    out.push({
      id: "phase:live",
      label: words,
      announcement,
      status: "active",
      _failedCount: 0,
    });
  }

  return out.map(({ _failedCount: _fc, _firstError: _fe, ...clean }) => clean);
}
