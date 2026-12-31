import { ToolCallGroup } from "@/components/affectui/tool-call-card/ToolCallGroup";
import type { StepGroup } from "@/lib/runs/steps/step-groups";
import type { OpenSteps } from "./run-trace-types";
import { StepCard } from "./StepCard";

export function StepGroupView({ group: g, open }: { group: StepGroup; open: OpenSteps }) {
  if (g.steps.length === 1) {
    const step = g.steps[0]!;
    return (
      <StepCard
        step={step}
        open={open.isOpen(step.id)}
        onOpenChange={(next) => open.setOpen(step.id, next)}
      />
    );
  }
  return (
    <ToolCallGroup
      variant="minimal"
      label={g.title}
      runningLabel={`${g.title}…`}
      failedCount={g.failed}
      defaultOpen={g.steps.some((s) => open.isOpen(s.id))}
    >
      {g.steps.map((s) => (
        <StepCard
          key={s.id}
          step={s}
          open={open.isOpen(s.id)}
          onOpenChange={(next) => open.setOpen(s.id, next)}
        />
      ))}
    </ToolCallGroup>
  );
}
