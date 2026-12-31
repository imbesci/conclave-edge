import type { SwimlaneTaskStatus } from "@/components/affectui/swimlane/swimlane-types";
import { kindOf, type StepKind } from "../steps/step-groups";
import { isStepRunning, type RunStep } from "../steps/run-step";

import { SAME } from "@/lib/runs/swimlane/swimlane-look";
import { startMs } from "@/lib/runs/swimlane/waits";

export type Burst = { steps: RunStep[]; start: number; end: number };
type PartKind = "steps" | "think" | "coordinate" | "now" | "answer";
export type Part = {
  id: string;
  kind: PartKind;
  start: number;
  end: number;
  label: string;
  steps: RunStep[];
  status: SwimlaneTaskStatus;
};
const STEP_RANK: Record<StepKind, number> = { make: 4, delegate: 3, code: 2, gather: 1, other: 0 };
export const PART_WEIGHT: Record<Exclude<PartKind, "steps">, number> = {
  now: 1e6,
  coordinate: 1e5,
  think: 0,
  answer: 0,
};
export const stepsWeight = (kind: StepKind, count: number) =>
  (kind === "make" ? 1e4 : 0) + count * 10 + STEP_RANK[kind];
export function thoughtBefore(steps: RunStep[]): string {
  const first = steps[0];
  if (!first) return "Reasoning";
  if (first.tool === "sandbox.python" || first.tool === "sandbox.exec") return "Wrote code";
  if (kindOf(first.tool) === "make" || first.tool === "sandbox.write_file") return "Wrote the file";
  if (first.tool.startsWith("diagrams.")) return "Drew the diagram";
  return "Reasoning";
}
export function createBurstTiming(
  runStatus: "failed" | "done" | "running" | "cancelled",
  live: boolean,
  at: (ms: number) => number,
  atTime: (iso?: string) => number | undefined,
) {
  const burstsOf = (own: RunStep[], first: number): Burst[] => {
    let cursor = first;
    const timed = own.map((step) => {
      const said = startMs(step);
      const start = said === undefined ? cursor : at(said);
      const ended = atTime(step.endedAt);
      const end =
        live && isStepRunning(step) ? Infinity : Math.max(start + (said === undefined ? 0.6 : 0), ended ?? 0);
      cursor = Math.max(cursor, Number.isFinite(end) ? end : start);
      return { step, start, end };
    });
    const bursts: Burst[] = [];
    for (const t of [...timed].sort((a, b) => a.start - b.start)) {
      const last = bursts[bursts.length - 1];
      if (last && t.start <= last.end + SAME) {
        last.steps.push(t.step);
        last.end = Math.max(last.end, t.end);
      } else bursts.push({ steps: [t.step], start: t.start, end: t.end });
    }
    return bursts;
  };

  const stepsStatus = (own: RunStep[], open: boolean): SwimlaneTaskStatus => {
    if (open) return own.some((s) => s.status === "waiting") ? "paused" : "active";
    if (own.some(isStepRunning)) return runStatus === "done" ? "done" : "error";
    const last = own[own.length - 1]!;
    return last.status === "failed" || last.status === "cancelled" || last.error ? "error" : "done";
  };
  return { burstsOf, stepsStatus };
}
