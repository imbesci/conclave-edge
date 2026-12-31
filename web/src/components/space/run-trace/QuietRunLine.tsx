import { ThinkingState } from "@/components/affectui/thinking-state/thinking-state";
import { runActions } from "./run-trace-helpers";
import type { RunThinkingTraceProps } from "./run-trace-types";

export function QuietRunLine({
  steps,
  startedAt,
  durationMs,
  stoppedLabel,
  onDetails,
  onCancel,
}: Pick<
  RunThinkingTraceProps,
  "steps" | "startedAt" | "durationMs" | "stoppedLabel" | "onDetails" | "onCancel"
>) {
  return (
    <div className="working-line-wrap" data-testid="conclave-quiet-run">
      <ThinkingState
        status={stoppedLabel ? "error" : "thinking"}
        title={steps.some((s) => s.status === "waiting") ? "Waiting" : "Working"}
        errorLabel={stoppedLabel ?? undefined}
        startedAt={startedAt}
        durationMs={durationMs}
        announce={!stoppedLabel}
        collapsible={false}
        steps={[]}
        actions={stoppedLabel ? runActions(onDetails) : runActions(undefined, onCancel)}
      />
    </div>
  );
}
