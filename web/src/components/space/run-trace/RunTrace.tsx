import { useMemo, useState } from "react";

import { nestSteps, type SubagentInfo } from "@/lib/runs/steps/nested-steps";
import { type RunStep } from "@/lib/runs/steps/run-step";
import type { OpenSteps } from "./run-trace-types";
import { StepGroupView } from "./StepGroupView";
import { SubagentCard } from "./SubagentCard";

export function RunTrace({
  steps,
  rootTaskId,
  subagents,
}: {
  steps: RunStep[];
  rootTaskId?: string;
  subagents?: SubagentInfo[];
}) {
  const [openSteps, setOpenSteps] = useState<Record<string, boolean>>({});
  const items = useMemo(() => nestSteps(steps, rootTaskId, subagents), [steps, rootTaskId, subagents]);
  if (items.length === 0) return null;
  const open: OpenSteps = {
    isOpen: (id) => Boolean(openSteps[id]),
    setOpen: (id, next) =>
      setOpenSteps((prev) => (Boolean(prev[id]) === next ? prev : { ...prev, [id]: next })),
  };
  return (
    <div className="run-trace" data-testid="conclave-run-trace">
      {items.map((item) =>
        item.kind === "subagent" ? (
          <SubagentCard key={item.id} run={item.run} open={open} />
        ) : (
          <StepGroupView key={item.id} group={item.group} open={open} />
        ),
      )}
    </div>
  );
}
