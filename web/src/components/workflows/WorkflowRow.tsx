import type { Space, WorkflowAgent } from "@/lib/api";
import { Activity, Play, Trash2 } from "lucide-react";
import { Button } from "../ui/Button";
import { useWorkflowActions } from "./hooks/useWorkflowActions";

export const WRITE_POLICY_LABELS: Record<WorkflowAgent["write_policy"], string> = {
  read_only: "Read-only",
  propose_writes: "Read / Write (Approval-gated)",
  auto_internal: "Auto internal writes (Clean only)",
};
type WorkflowSummaryProps = { wf: WorkflowAgent; draft: boolean; sp: Space | undefined };
function WorkflowSummary({ wf, draft, sp }: WorkflowSummaryProps) {
  const triggerMeta = wf.triggers
    .map((t) =>
      t.kind === "cron"
        ? `${t.cron_expr}${t.timezone ? ` (${t.timezone})` : ""}`
        : `event:${t.event_pattern}${t.source_filter ? ` · ${t.source_filter}` : ""}`,
    )
    .join(" · ");
  const scopeLabel = wf.scope === "user" ? "Personal" : wf.scope === "space" ? "Space" : "Division";
  const statusLabel = wf.enabled ? "Active" : draft ? "Draft" : "Paused";
  const targetLabel =
    wf.scope === "user" && wf.output_mode === "room"
      ? "New session"
      : sp?.name || (wf.scope === "user" ? "Workspace" : wf.space_id);

  return (
    <div className="min-w-0 flex-1">
      <div className="tactile-flow-title-line">
        <span
          className={wf.enabled ? "tactile-status-dot is-live" : "tactile-status-dot"}
          aria-hidden="true"
        />
        <strong className="truncate text-[14.5px] font-medium tracking-[-0.015em] text-foreground">
          {wf.name}
        </strong>
        <span className="tactile-mono-tag">{statusLabel}</span>
      </div>
      <div className="tactile-flow-meta">
        {triggerMeta && <span className="text-foreground/80">{triggerMeta}</span>}
        <span>{scopeLabel}</span>
        <span>{WRITE_POLICY_LABELS[wf.write_policy]}</span>
        <span>{targetLabel}</span>
        {wf.agent_made_for && <span>Written by an agent for {wf.agent_made_for}</span>}
      </div>
      {wf.description && (
        <p className="m-0 mt-1.5 pl-4 text-[13px] leading-snug text-muted-foreground">{wf.description}</p>
      )}
    </div>
  );
}

type WorkflowActionButtonsProps = {
  openEditWorkflow: (wf: WorkflowAgent) => void;
  openInspect: (wf: WorkflowAgent) => Promise<void>;
  workflowActions: ReturnType<typeof useWorkflowActions>;
  wf: WorkflowAgent;
  draft: boolean;
};
function WorkflowActionButtons({
  openEditWorkflow,
  openInspect,
  workflowActions,
  wf,
  draft,
}: WorkflowActionButtonsProps) {
  const { busyId, handleToggleEnabled, handleRunNow, handleDeleteWorkflow } = workflowActions;

  return (
    <div className="tactile-flow-actions">
      <Button
        size="sm"
        variant={wf.enabled ? "accent" : "outline"}
        disabled={busyId === wf.workflow_id || !wf.enabled}
        onClick={() => void handleRunNow(wf)}
      >
        <Play size={11} /> Run now
      </Button>
      <Button size="sm" variant="ghost" onClick={() => void openInspect(wf)}>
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
          variant="ghost"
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
  );
}

type WorkflowRowProps = Omit<WorkflowActionButtonsProps, "draft"> & {
  highlighted: boolean;
  sp: Space | undefined;
};
export function WorkflowRow({
  highlighted,
  openEditWorkflow,
  openInspect,
  workflowActions,
  wf,
  sp,
}: WorkflowRowProps) {
  const draft = Boolean(wf.agent_made_for) && !wf.enabled && wf.version === 1;

  return (
    <div
      data-workflow-id={wf.workflow_id}
      data-highlighted={highlighted || undefined}
      className="policy-card tactile-flow-row"
    >
      <div className="tactile-flow-main">
        <div className="tactile-flow-top">
          <WorkflowSummary wf={wf} draft={draft} sp={sp} />
          <WorkflowActionButtons
            openEditWorkflow={openEditWorkflow}
            openInspect={openInspect}
            workflowActions={workflowActions}
            wf={wf}
            draft={draft}
          />
        </div>

        {draft && (
          <div className="mt-3 max-h-60 overflow-auto whitespace-pre-wrap rounded-[6px] border border-border bg-secondary/40 px-3 py-2 font-mono text-[12px] text-muted-foreground">
            {wf.instructions}
          </div>
        )}

        {wf.last_run && (
          <div className="mt-2 font-mono text-[11px] text-muted-foreground">
            Last run: <strong className="text-foreground">{wf.last_run.status}</strong> (
            {wf.last_run.trigger_kind}) · {new Date(wf.last_run.started_at).toLocaleString()}
            {wf.last_run.summary ? ` — ${wf.last_run.summary.slice(0, 140)}` : ""}
            {wf.last_run.error ? ` — Error: ${wf.last_run.error}` : ""}
          </div>
        )}
      </div>
    </div>
  );
}
