import { clampValue } from "./clamp-value";
import type { SwimlaneTask } from "../swimlane-types";

export const OPEN_FILL_MAX = 0.999;
export function computeTaskFillRatio(
  task: Pick<SwimlaneTask, "start" | "end" | "status" | "progress"> & { openEnded?: boolean },
  currentTime: number,
): number {
  if (typeof task.progress === "number" && Number.isFinite(task.progress)) {
    return clampValue(task.progress, 0, 1);
  }
  if (task.status === "done") return 1;
  if (task.status === "pending") return 0;
  const start = Number.isFinite(task.start) ? Math.max(0, task.start) : 0;
  const now = Number.isFinite(currentTime) ? Math.max(0, currentTime) : 0;
  if (task.end === Infinity) {
    return now <= start ? 0 : 0.65;
  }
  if (task.openEnded) {
    if (now <= start) return 0;
    const horizon = Number.isFinite(task.end) ? Math.max(start, task.end) : start;
    if (horizon <= start) return 0.65;
    return clampValue((now - start) / (horizon - start), 0, OPEN_FILL_MAX);
  }
  const end = Number.isFinite(task.end) ? Math.max(start, task.end) : start;
  const dur = end - start;
  if (dur <= 0) return now >= start ? 1 : 0;
  return clampValue((now - start) / dur, 0, 1);
}
