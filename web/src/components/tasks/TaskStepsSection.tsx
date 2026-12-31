import type { TaskDetails } from "@/lib/api";
import type { RunStep } from "@/lib/runs/steps/run-step";
import { humanToolName } from "@/lib/format/tools";
import { ToolCallCard } from "../affectui/tool-call-card/tool-call-card";
import { ResetPythonButton } from "../space/aside/ResetPythonButton";
import { toToolCallStatus } from "../space/run-trace/run-trace-helpers";
import { toolIconFor } from "../space/run-trace/tool-icon-for";
import { Badge } from "../ui/Badge";

type TaskStepsSectionProps = {
  details: TaskDetails;
  steps: { step: RunStep; subagent?: { title?: string } }[];
};
export function TaskStepsSection({ details, steps }: TaskStepsSectionProps) {
  return (
    <section>
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          flexWrap: "wrap",
          gap: 8,
          marginBottom: 8,
        }}
      >
        <h2 className="page-sec-title">Steps</h2>
        {((details.workflow?.steps ?? []).some((s) => s.tool.startsWith("sandbox.")) ||
          (details.sources ?? []).some((src) => src.server === "sandbox")) && (
          <ResetPythonButton spaceId={details.space.space_id} threadRootId={details.task.thread_root_id} />
        )}
      </div>
      <div className="inbox-stack">
        {steps.map(({ step: s, subagent }) => {
          const card = (
            <ToolCallCard
              key={s.id}
              name={s.label || humanToolName(s.tool)}
              summary={s.tool.startsWith("delegate.") ? undefined : s.tool}
              icon={toolIconFor(s.tool)}
              status={toToolCallStatus(s)}
              args={s.args || undefined}
              result={s.detail || undefined}
              error={s.error || undefined}
              openOnError
            />
          );
          if (!subagent) return card;
          return (
            <div
              key={s.id}
              data-testid="conclave-subagent-step"
              style={{ marginLeft: 12, paddingLeft: 12, borderLeft: "1px solid var(--line)" }}
            >
              {subagent.title && (
                <div style={{ marginBottom: 6 }}>
                  <Badge variant="outline">{subagent.title}</Badge>
                </div>
              )}
              {card}
            </div>
          );
        })}
      </div>
    </section>
  );
}
