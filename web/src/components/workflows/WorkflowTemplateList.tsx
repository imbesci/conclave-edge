import type { WorkflowAgent } from "@/lib/api";
import { Sparkles } from "lucide-react";
import { Button } from "../ui/Button";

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
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      {templates.length === 0 ? (
        <div className="page-empty">
          <Sparkles size={22} />
          <h2>No templates yet</h2>
          <p>Admins can publish a workflow as a template, for anyone to turn on for themselves.</p>
        </div>
      ) : (
        templates.map((tpl) => (
          <div
            key={tpl.workflow_id}
            className="policy-card relative flex flex-col gap-2 rounded-[10px] border border-[var(--line)] bg-[var(--card)] px-[15px] py-[13px] shadow-[var(--shadow-card)] transition-colors hover:border-[var(--line-strong)]"
          >
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                gap: 12,
                flexWrap: "wrap",
              }}
            >
              <div>
                <strong style={{ fontSize: 15 }}>{tpl.name}</strong>
                {tpl.description && <div className="lbl">{tpl.description}</div>}
              </div>
              <div style={{ display: "flex", gap: 8 }}>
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
