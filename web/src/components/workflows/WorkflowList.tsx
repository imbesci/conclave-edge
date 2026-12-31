import type { Space, WorkflowAgent } from "@/lib/api";
import { Plus, Workflow } from "lucide-react";
import { Button } from "../ui/Button";
import { useWorkflowActions } from "./hooks/useWorkflowActions";
import { WorkflowRow } from "./WorkflowRow";
import { EmptyState } from "@/components/ui/EmptyState";
import { ListSkeleton } from "@/components/ui/Skeleton";

type WorkflowListProps = {
  loading: boolean;
  spaces: Space[];
  focusWorkflowId: string | undefined;
  openNewWorkflow: () => void;
  openEditWorkflow: (wf: WorkflowAgent) => void;
  activeAgents: WorkflowAgent[];
  openInspect: (wf: WorkflowAgent) => Promise<void>;
  workflowActions: ReturnType<typeof useWorkflowActions>;
};
export function WorkflowList({
  loading,
  spaces,
  focusWorkflowId,
  openNewWorkflow,
  openEditWorkflow,
  activeAgents,
  openInspect,
  workflowActions,
}: WorkflowListProps) {
  return (
    <div className="tactile-hairline-list">
      {loading ? (
        <ListSkeleton rows={3} />
      ) : activeAgents.length === 0 ? (
        <EmptyState
          icon={<Workflow size={20} />}
          title="No workflows yet"
          description="Run agents on a schedule or incoming event."
          action={
            <Button variant="accent" onClick={openNewWorkflow}>
              <Plus size={14} /> New workflow
            </Button>
          }
        />
      ) : (
        activeAgents.map((wf) => (
          <WorkflowRow
            key={wf.workflow_id}
            highlighted={focusWorkflowId === wf.workflow_id}
            openEditWorkflow={openEditWorkflow}
            openInspect={openInspect}
            workflowActions={workflowActions}
            wf={wf}
            sp={spaces.find((s) => s.space_id === wf.space_id)}
          />
        ))
      )}
    </div>
  );
}
