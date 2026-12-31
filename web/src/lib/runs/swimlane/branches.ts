import type { SwimlaneTask } from "@/components/affectui/swimlane/swimlane-types";
import type { Artifact } from "@/lib/api";
import { type SubagentRun, type SubagentStatus } from "../steps/nested-steps";
import { groupSteps } from "../steps/step-groups";

import { subtaskSource } from "@/lib/runs/swimlane/step-sources";
import { PILL_STATUS } from "@/lib/runs/swimlane/swimlane-look";
import {
  known,
  isOpen,
  startMs,
  parseMs,
  oneLine,
  LABEL_LENGTH,
  WAITS,
  makeWait,
} from "@/lib/runs/swimlane/waits";

export type Branch = {
  run: SubagentRun;
  status: SubagentStatus;
  laneId: string;
  pills: SwimlaneTask[];
  spawn: number;
  over: number;
};
type CreateBranchBuilderOptions = {
  rootTaskId: string;
  runStatus: "failed" | "done" | "running" | "cancelled";
  files: Artifact[];
  live: boolean;
  pendingFor: Set<string>;
  at: (ms: number) => number;
  atTime: (iso?: string) => number | undefined;
  elapsed: number;
  leastSec: number;
};
export function createBranchBuilder({
  rootTaskId,
  runStatus,
  files,
  live,
  pendingFor,
  at,
  atTime,
  elapsed,
  leastSec,
}: CreateBranchBuilderOptions) {
  const laneIds = new Set([rootTaskId]);
  const branchOf = (run: SubagentRun, leadAt: number): Branch => {
    const laneId =
      known([run.delegate?.id, run.spawnedFromStepId, run.taskId]).find((id) => !laneIds.has(id)) ?? run.id;
    laneIds.add(laneId);
    const waits =
      Boolean(run.taskId && pendingFor.has(run.taskId)) || run.steps.some((s) => s.status === "waiting");
    const status: SubagentStatus =
      live && isOpen(run.status)
        ? waits
          ? "waiting"
          : run.status
        : !isOpen(run.status)
          ? run.status
          : runStatus === "done"
            ? "done"
            : "failed";
    const queued = atTime(run.queuedAt);
    const started = atTime(run.startedAt);
    const spawn = queued ?? started ?? leadAt;
    const waited =
      status !== "queued" &&
      queued !== undefined &&
      started !== undefined &&
      started - queued >= Math.max(1, leastSec);
    const pills: SwimlaneTask[] = waited
      ? [{ id: `${laneId}:queued`, laneId, label: "Queued", start: queued, end: started, status: "pending" }]
      : [];
    const from = waited ? started : spawn;
    const stepTimes = run.steps.flatMap((s) => known([startMs(s), parseMs(s.endedAt)]).map(at));
    const lastHeard = Math.max(from, ...stepTimes);
    const open = isOpen(status);
    const end = open ? Infinity : Math.max(from + 0.8, atTime(run.endedAt) ?? lastHeard);
    const title = run.title !== "Subtask" ? run.title : oneLine(run.brief, LABEL_LENGTH) || run.title;
    const latest = groupSteps(run.steps).pop()?.title;
    const count =
      run.stepCount > 0 ? `${run.stepCount} ${run.stepCount === 1 ? "step" : "steps"}` : undefined;
    const bar: SwimlaneTask = {
      id: `${laneId}:work`,
      laneId,
      label: oneLine(title, LABEL_LENGTH),
      start: from,
      end,
      status: PILL_STATUS[status],
      source: subtaskSource(run, files),
      meta:
        [
          status === "queued"
            ? "Queued for a slot"
            : status === "failed"
              ? run.error
              : open
                ? latest
                : undefined,
          count,
        ]
          .filter(Boolean)
          .join(" · ") || undefined,
    };
    pills.push(bar);
    if (status === "waiting") {
      const asked = atTime(run.steps.find((s) => s.status === "waiting")?.startedAt) ?? lastHeard;
      const since = Math.min(Math.max(asked, from), Math.max(from, elapsed));
      if (since - from >= leastSec) {
        bar.end = since;
        bar.status = "active";
        pills.push({
          id: `${laneId}:waiting`,
          laneId,
          label: WAITS,
          start: since,
          end: Infinity,
          status: "paused",
          meta: bar.label,
        });
      } else makeWait(bar);
    }
    return { run, status, laneId, pills, spawn, over: end };
  };
  return branchOf;
}
