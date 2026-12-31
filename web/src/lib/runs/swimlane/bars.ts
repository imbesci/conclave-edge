import type { SwimlaneTaskStatus, SwimlaneTask } from "@/components/affectui/swimlane/swimlane-types";
import type { Artifact } from "@/lib/api";
import { groupSteps, kindOf, type StepKind } from "../steps/step-groups";
import { isStepRunning, type RunStep } from "../steps/run-step";
import { type Burst, type Part, stepsWeight, PART_WEIGHT } from "@/lib/runs/swimlane/bursts";
import { commonSource } from "@/lib/runs/swimlane/step-sources";
import { LABEL_WIDTH, LABEL_PADDING, LABEL_MARK, LABEL_CHAR, SAME } from "@/lib/runs/swimlane/swimlane-look";
import { oneLine, LABEL_LENGTH, makeWait, asks, WAITS_FOR_ANSWER, WAITS } from "@/lib/runs/swimlane/waits";

export function createBarBuilders(
  files: Artifact[],
  pixelsPerSecond: number,
  stepsStatus: (own: RunStep[], open: boolean) => SwimlaneTaskStatus,
) {
  const stepsPart = (burst: Burst, id: string, end: number): Part => ({
    id,
    kind: "steps",
    start: burst.start,
    end,
    label: "",
    steps: burst.steps,
    status: stepsStatus(burst.steps, end === Infinity),
  });

  const barOf = (group: Part[], laneId: string): SwimlaneTask => {
    const last = group[group.length - 1]!;
    const own = group.flatMap((p) => p.steps);
    const told: { weight: number; label: string; steps: RunStep[]; kind?: StepKind }[] = [];
    let turns: RunStep[] = [];
    const tell = (open: boolean) => {
      const settled = open ? turns : turns.map((s) => (isStepRunning(s) ? { ...s, status: "done" } : s));
      for (const g of groupSteps(settled)) {
        const kind = kindOf(g.steps[0]!.tool);
        told.push({ weight: stepsWeight(kind, g.steps.length), label: g.title, steps: g.steps, kind });
      }
      turns = [];
    };
    for (const p of group) {
      turns.push(...p.steps);
      if (p.kind !== "steps") {
        tell(false);
        told.push({ weight: PART_WEIGHT[p.kind], label: p.label, steps: [] });
      }
    }
    tell(last.kind === "steps" && last.end === Infinity);
    const head = told.reduce((best, t) => (t.weight > best.weight ? t : best));
    const label = head.kind === "gather" ? head.label.split(/, | and /)[0]! : head.label;
    const labels = [...new Set(told.map((t) => t.label))];
    const named = files
      .filter((f) => own.some((s) => s.args?.includes(f.artifact_id)))
      .map((f) => f.title || f.name);
    const more = [
      labels.length > 1 || label !== head.label ? labels.join(" · ") : undefined,
      named.length > 3 ? `${named.slice(0, 3).join(", ")} +${named.length - 3}` : named.join(", "),
    ].filter(Boolean);
    const bar: SwimlaneTask = {
      id: `${laneId}:${group[0]!.id}`,
      laneId,
      label: oneLine(label, LABEL_LENGTH),
      start: group[0]!.start,
      end: last.end,
      status: last.status,
      source: commonSource(head.steps, files),
      meta: more.join(" · ") || undefined,
    };
    if (bar.status === "paused") makeWait(bar, asks(own) ? WAITS_FOR_ANSWER : WAITS);
    return bar;
  };
  const roomFor = (bar: SwimlaneTask) =>
    Math.min(LABEL_WIDTH, LABEL_PADDING + (bar.source ? LABEL_MARK : 0) + bar.label.length * LABEL_CHAR) /
    pixelsPerSecond;

  const barsOf = (parts: Part[], laneId: string): SwimlaneTask[] => {
    const groups: Part[][] = [];
    const tooShort = (group: Part[]) => {
      const bar = barOf(group, laneId);
      return bar.end - bar.start < roomFor(bar) - 1e-6;
    };
    for (const part of parts.filter((p) => p.end - p.start > SAME)) {
      const cur = groups[groups.length - 1];
      if (cur && tooShort(cur)) cur.push(part);
      else groups.push([part]);
    }
    if (groups.length > 1 && tooShort(groups[groups.length - 1]!))
      groups[groups.length - 2]!.push(...groups.pop()!);
    return groups.map((group) => barOf(group, laneId));
  };
  const joined = (bars: SwimlaneTask[]): SwimlaneTask[] => {
    const out: SwimlaneTask[] = [];
    for (const bar of bars) {
      const last = out[out.length - 1];
      if (last && last.label === bar.label && last.status === bar.status && Number.isFinite(last.end)) {
        last.end = bar.end;
        last.meta =
          [...new Set([last.meta, bar.meta].filter(Boolean).join(" · ").split(" · "))].join(" · ") ||
          undefined;
      } else out.push(bar);
    }
    return out;
  };
  return { stepsPart, barOf, roomFor, barsOf, joined };
}
