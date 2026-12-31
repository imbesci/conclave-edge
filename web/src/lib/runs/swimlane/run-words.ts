import type { RunWaits } from "@/lib/runs/swimlane/find-waits";
import type { RunSwimlaneInput } from "@/lib/runs/swimlane/swimlane-input";
import { WAITS, WAITS_FOR_ANSWER } from "@/lib/runs/swimlane/waits";

export const runStatusLabel = (runStatus: RunSwimlaneInput["runStatus"], waiting: boolean) =>
  runStatus === "running"
    ? waiting
      ? "waiting"
      : "running"
    : runStatus === "done"
      ? "done"
      : runStatus === "failed"
        ? "failed"
        : "stopped";

export function runSubtitle(live: boolean, branchCount: number, waits: RunWaits): string | undefined {
  const { waiting, anyWaits, working, blocked, leadWaits, leadAsks } = waits;
  const waitingCount = blocked.length + (leadWaits ? 1 : 0);
  return !live || waiting
    ? undefined
    : anyWaits
      ? working.length > 0
        ? `${waitingCount} ${leadAsks ? "waiting" : "waiting for approval"} · ${working.length} active`
        : blocked.length > 0
          ? `${blocked.length} ${blocked.length === 1 ? "subtask" : "subtasks"} waiting for approval`
          : leadAsks
            ? WAITS_FOR_ANSWER
            : WAITS
      : branchCount > 1 && working.length > 0
        ? `${working.length} of ${branchCount} subtasks active`
        : undefined;
}
