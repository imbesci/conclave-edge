import type { WorkflowAgent } from "@/lib/api";
import { Sparkles } from "lucide-react";
import { Button } from "../ui/Button";
import { EmptyState } from "@/components/ui/EmptyState";

type WorkflowTemplateListProps = {
  openEditWorkflow: (wf: WorkflowAgent) => void;
  templates: WorkflowAgent[];
  busyId: string | null;
  handleInstantiate: (tpl: WorkflowAgent, scope: "user" | "space", spaceId?: string) => Promise<void>;
};
export function WorkflowTemplateList({
  openEditWorkflow,
  templates,
  busyId,
  handleInstantiate,
}: WorkflowTemplateListProps) {
  return (
    <div className={templates.length > 0 ? "tactile-hairline-list" : "flex flex-col gap-3"}>
      {templates.length === 0 ? (
        <EmptyState
          icon={<Sparkles size={20} />}
          title="No templates yet"
          description="Admins can publish a workflow as a template for anyone to turn on."
        />
      ) : (
        templates.map((tpl) => (
          <div key={tpl.workflow_id} className="policy-card tactile-flow-row">
            <div className="tactile-flow-top">
              <div className="min-w-0 flex-1">
                <strong className="text-[14.5px] font-medium tracking-[-0.015em] text-foreground">
                  {tpl.name}
                </strong>
                {tpl.description && <div className="lbl mt-0.5">{tpl.description}</div>}
              </div>
              <div className="tactile-flow-actions">
                {tpl.can_manage && (
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={busyId === tpl.workflow_id}
                    onClick={() => openEditWorkflow(tpl)}
                  >
                    Edit
                  </Button>
                )}
                <Button
                  size="sm"
                  variant="accent"
                  disabled={busyId === tpl.workflow_id}
                  onClick={() => void handleInstantiate(tpl, "user")}
                >
                  Enable for me
                </Button>
              </div>
            </div>
          </div>
        ))
      )}
    </div>
  );
}
