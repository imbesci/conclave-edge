import { DEFAULT_TONE_ORDER } from "../swimlane-constants";
import type { SwimlaneAgent, SwimlaneTone, SwimlaneTask, SwimlaneTaskStatus } from "../swimlane-types";
import { computeTaskFillRatio } from "./compute-task-fill-ratio";

export function resolveLaneTone(lane: SwimlaneAgent, index: number): SwimlaneTone {
  return lane.tone ?? DEFAULT_TONE_ORDER[index % DEFAULT_TONE_ORDER.length]!;
}
export function resolveTaskEffectiveStatus(
  task: Pick<SwimlaneTask, "start" | "end" | "status" | "progress"> & { openEnded?: boolean },
  currentTime: number,
): SwimlaneTaskStatus {
  if (task.status) return task.status;
  const fill = computeTaskFillRatio(task, currentTime);
  if (fill <= 0) return "pending";
  if (fill >= 1) return "done";
  return "active";
}
