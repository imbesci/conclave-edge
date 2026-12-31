import type { nestSteps } from "../steps/nested-steps";
import type { RunStep } from "../steps/run-step";
import type { Branch, createBranchBuilder } from "@/lib/runs/swimlane/branches";
import type { Burst } from "@/lib/runs/swimlane/bursts";

export type PlaceBranchesOptions = {
  items: ReturnType<typeof nestSteps>;
  ownSteps: RunStep[];
  bursts: Burst[];
  branchOf: ReturnType<typeof createBranchBuilder>;
};

export function placeBranches({ items, ownSteps, bursts, branchOf }: PlaceBranchesOptions): Branch[] {
  const branches: Branch[] = [];
  let listed = 0;
  for (const item of items) {
    if (item.kind === "group") listed += item.group.steps.length;
    else {
      const before = bursts.filter((b) => b.steps.some((s) => ownSteps.indexOf(s) < listed));
      const last = before[before.length - 1];
      branches.push(branchOf(item.run, last ? (Number.isFinite(last.end) ? last.end : last.start) : 0));
    }
  }
  return branches;
}
