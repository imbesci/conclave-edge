import type { ToolCallStatus } from "@/components/affectui/tool-call-card/tool-call-types";
import { isStepRunning, type RunStep } from "@/lib/runs/steps/run-step";
import { Square } from "lucide-react";
import type { ReactNode } from "react";

export function toToolCallStatus(step: RunStep): ToolCallStatus {
  if (isStepRunning(step)) return "running";
  if (step.status === "failed" || step.error) return "error";
  return "success";
}
export function runActions(onDetails?: () => void, onCancel?: () => void, extra?: ReactNode): ReactNode {
  if (!onDetails && !onCancel && !extra) return undefined;
  return (
    <div className="trace-foot flex flex-wrap items-center gap-2.5">
      {onDetails && (
        <button type="button" className="link-btn" onClick={onDetails}>
          Run details
        </button>
      )}
      {onCancel && (
        <button type="button" className="link-btn inline-flex items-center gap-1" onClick={onCancel}>
          <Square size={10} />
          Stop
        </button>
      )}
      {extra}
    </div>
  );
}
