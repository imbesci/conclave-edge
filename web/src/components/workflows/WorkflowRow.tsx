import type { Space, WorkflowAgent } from "@/lib/api";
import { Activity, Play, Shield, Trash2 } from "lucide-react";
import { Badge } from "../ui/Badge";
import { Button } from "../ui/Button";
import { useWorkflowActions } from "./hooks/useWorkflowActions";

export const WRITE_POLICY_LABELS: Record<WorkflowAgent["write_policy"], string> = {
  read_only: "Read-only",
  propose_writes: "Read / Write (Approval-gated)",
  auto_internal: "Auto internal writes (Clean only)",
};
type WorkflowRowProps = {
  openEditWorkflow: (wf: WorkflowAgent) => void;
  openInspect: (wf: WorkflowAgent) => Promise<void>;
  workflowActions: ReturnType<typeof useWorkflowActions>;
  wf: WorkflowAgent;
  draft: boolean;
  sp: Space | undefined;
};
type WorkflowIdentityProps = { wf: WorkflowAgent; draft: boolean; sp: Space | undefined };

function WorkflowIdentity({ wf, draft, sp }: WorkflowIdentityProps) {
  return (
    <div>
      <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
        <strong style={{ fontSize: 15 }}>{wf.name}</strong>
        <Badge variant={wf.enabled ? "success" : "default"}>
          {wf.enabled ? "Active" : draft ? "Off" : "Paused"}
        </Badge>
        <Badge variant="default">
          {wf.scope === "user" ? "Personal" : wf.scope === "space" ? "Room" : "Division"}
        </Badge>
        <Badge variant="default">
          <Shield size={10} style={{ marginRight: 3 }} />
          {WRITE_POLICY_LABELS[wf.write_policy]}
        </Badge>
        <Badge variant="default">Output: {wf.output_mode}</Badge>
      </div>
      {wf.description && (
        <div className="lbl" style={{ marginTop: 4 }}>
          {wf.description}
        </div>
      )}
      {wf.agent_made_for && (
        <div className="lbl" style={{ marginTop: 4 }}>
          Written by an agent for {wf.agent_made_for}.{draft && " Read it before you turn it on."}
        </div>
      )}
      <div className="lbl" style={{ marginTop: 4, fontSize: 12 }}>
        Target:{" "}
        <strong>
          {wf.scope === "user" && wf.output_mode === "room"
            ? "A new session each time"
            : sp?.name || (wf.scope === "user" ? "My workspace" : wf.space_id)}
        </strong>{" "}
        · Runs as{" "}
        <code>
          {wf.run_as === "space_service" ? "division service (human-approved writes)" : wf.owner_principal_id}
        </code>
      </div>
    </div>
  );
}

export function WorkflowRow({
  openEditWorkflow,
  openInspect,
  workflowActions,
  wf,
  draft,
  sp,
}: WorkflowRowProps) {
  const { busyId, handleToggleEnabled, handleRunNow, handleDeleteWorkflow } = workflowActions;

  return (
    <div
      style={{
        display: "flex",
        justifyContent: "space-between",
        alignItems: "flex-start",
        gap: 12,
        flexWrap: "wrap",
      }}
    >
      <WorkflowIdentity wf={wf} draft={draft} sp={sp} />
      <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
        <Button
          size="sm"
          variant="accent"
          disabled={busyId === wf.workflow_id || !wf.enabled}
          onClick={() => void handleRunNow(wf)}
        >
          <Play size={12} /> Run now
        </Button>
        <Button size="sm" variant="outline" onClick={() => void openInspect(wf)}>
          <Activity size={12} /> Runs &amp; Memory
        </Button>
        <Button
          size="sm"
          variant="outline"
          disabled={busyId === wf.workflow_id}
          onClick={() => void handleToggleEnabled(wf)}
        >
          {wf.enabled ? "Pause" : draft ? "Turn on" : "Resume"}
        </Button>
        {wf.can_manage && (
          <Button
            size="sm"
            variant="outline"
            disabled={busyId === wf.workflow_id}
            onClick={() => openEditWorkflow(wf)}
          >
            Edit
          </Button>
        )}
        <Button
          size="sm"
          variant="ghost"
          disabled={busyId === wf.workflow_id}
          onClick={() => void handleDeleteWorkflow(wf)}
          aria-label={`Delete ${wf.name}`}
        >
          <Trash2 size={12} />
        </Button>
      </div>
    </div>
  );
}
