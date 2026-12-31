import { ToolCallCard } from "@/components/affectui/tool-call-card/tool-call-card";
import type { RunStep } from "@/lib/runs/steps/run-step";
import { humanToolName } from "@/lib/format/tools";
import { toToolCallStatus } from "./run-trace-helpers";
import { toolIconFor } from "./tool-icon-for";

export function StepCard({
  step,
  open,
  onOpenChange,
  variant = "minimal",
}: {
  step: RunStep;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  variant?: "card" | "minimal";
}) {
  const status = toToolCallStatus(step);
  return (
    <ToolCallCard
      variant={variant}
      name={step.label || humanToolName(step.tool)}
      icon={toolIconFor(step.tool)}
      status={status}
      args={step.args || undefined}
      result={step.detail || undefined}
      error={step.error || undefined}
      open={open}
      onOpenChange={onOpenChange}
      openOnError={false}
    />
  );
}
