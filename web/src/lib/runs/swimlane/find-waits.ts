import type { RunStep } from "../steps/run-step";
import type { Branch } from "@/lib/runs/swimlane/branches";
import type { SwimlaneDraft } from "@/lib/runs/swimlane/swimlane-input";
import { asks, isBusy } from "@/lib/runs/swimlane/waits";

export const isSpeaking = (draft: SwimlaneDraft | undefined): boolean =>
  ["token", "thinking", "writing"].includes(draft?.phase ?? "");

export type FindWaitsOptions = {
  rootTaskId: string;
  live: boolean;
  ownSteps: RunStep[];
  branches: Branch[];
  pendingFor: Set<string>;
  hasPendingApproval: boolean;
  draft: SwimlaneDraft | undefined;
};

export type RunWaits = ReturnType<typeof findWaits>;

export function findWaits({
  rootTaskId,
  live,
  ownSteps,
  branches,
  pendingFor,
  hasPendingApproval,
  draft,
}: FindWaitsOptions) {
  const working = branches.filter((b) => b.status === "running");
  const blocked = live ? branches.filter((b) => b.status === "waiting") : [];
  const leadWaits =
    live &&
    (pendingFor.has(rootTaskId) ||
      ownSteps.some((s) => s.status === "waiting") ||
      ((hasPendingApproval || pendingFor.size > 0) && blocked.length === 0));
  const leadAsks = leadWaits && asks(ownSteps);
  const speaking = isSpeaking(draft);
  const anyWaits = leadWaits || blocked.length > 0;
  const waiting =
    anyWaits &&
    working.length === 0 &&
    !blocked.some((b) => isBusy(b.run.steps, Boolean(b.run.taskId && pendingFor.has(b.run.taskId)))) &&
    !isBusy(ownSteps, leadWaits) &&
    (leadWaits || !speaking);

  return { working, blocked, leadWaits, leadAsks, anyWaits, waiting };
}
