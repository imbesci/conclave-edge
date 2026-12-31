import type { Space, WorkflowAgent } from "@/lib/api";
import { Clock, Plus, Workflow, Zap } from "lucide-react";
import { Button } from "../ui/Button";
import { useWorkflowActions } from "./hooks/useWorkflowActions";
import { WorkflowRow } from "./WorkflowRow";

type WorkflowListProps = {
  spaces: Space[];
  focusWorkflowId: string | undefined;
  openNewWorkflow: () => void;
  openEditWorkflow: (wf: WorkflowAgent) => void;
  activeAgents: WorkflowAgent[];
  openInspect: (wf: WorkflowAgent) => Promise<void>;
  workflowActions: ReturnType<typeof useWorkflowActions>;
};
type WorkflowCardProps = {
  focusWorkflowId: string | undefined;
  openEditWorkflow: (wf: WorkflowAgent) => void;
  openInspect: (wf: WorkflowAgent) => Promise<void>;
  workflowActions: ReturnType<typeof useWorkflowActions>;
  wf: WorkflowAgent;
  draft: boolean;
  sp: Space | undefined;
};

function WorkflowCard({
  focusWorkflowId,
  openEditWorkflow,
  openInspect,
  workflowActions,
  wf,
  draft,
  sp,
}: WorkflowCardProps) {
  return (
    <div
      data-workflow-id={wf.workflow_id}
      data-highlighted={focusWorkflowId === wf.workflow_id || undefined}
      className="policy-card relative data-[highlighted]:border-[var(--line-strong)] flex flex-col gap-2.5 rounded-[10px] border border-[var(--line)] bg-[var(--card)] px-[15px] py-[13px] shadow-[var(--shadow-card)] transition-colors hover:border-[var(--line-strong)]"
    >
      <WorkflowRow
        openEditWorkflow={openEditWorkflow}
        openInspect={openInspect}
        workflowActions={workflowActions}
        wf={wf}
        draft={draft}
        sp={sp}
      />

      {draft && (
        <div className="max-h-72 overflow-auto whitespace-pre-wrap rounded-md border border-[var(--line)] bg-[var(--surface-subtle)] px-3 py-2 text-[13px]">
          {wf.instructions}
        </div>
      )}

      {wf.triggers.length > 0 && (
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          {wf.triggers.map((t, i) => (
            <span
              key={t.trigger_id ?? i}
              className="lbl"
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: 5,
                padding: "3px 8px",
                borderRadius: 6,
                border: "1px solid var(--line)",
                background: "var(--surface-subtle)",
                fontSize: 11.5,
              }}
            >
              {t.kind === "cron" ? (
                <>
                  <Clock size={11} /> Cron: <code>{t.cron_expr}</code> ({t.timezone})
                </>
              ) : (
                <>
                  <Zap size={11} /> Event: <code>{t.event_pattern}</code>
                  {t.source_filter ? ` from ${t.source_filter}` : ""}
                  {t.debounce_seconds ? ` · ${t.debounce_seconds}s debounce` : ""}
                </>
              )}
            </span>
          ))}
        </div>
      )}

      {wf.last_run && (
        <div className="lbl" style={{ fontSize: 11.5, borderTop: "1px solid var(--line)", paddingTop: 6 }}>
          Last run: <strong>{wf.last_run.status}</strong> ({wf.last_run.trigger_kind}) ·{" "}
          {new Date(wf.last_run.started_at).toLocaleString()}
          {wf.last_run.summary ? ` — ${wf.last_run.summary.slice(0, 140)}` : ""}
          {wf.last_run.error ? ` — Error: ${wf.last_run.error}` : ""}
        </div>
      )}
    </div>
  );
}

export function WorkflowList({
  spaces,
  focusWorkflowId,
  openNewWorkflow,
  openEditWorkflow,
  activeAgents,
  openInspect,
  workflowActions,
}: WorkflowListProps) {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      {activeAgents.length === 0 ? (
        <div className="page-empty">
          <Workflow size={22} />
          <h2>No workflows yet</h2>
          <p>
            A workflow runs an agent for you on a schedule, or when something happens, like a new file or an
            incoming event.
          </p>
          <Button variant="accent" onClick={openNewWorkflow}>
            <Plus size={14} /> New workflow
          </Button>
        </div>
      ) : (
        activeAgents.map((wf) => {
          const draft = Boolean(wf.agent_made_for) && !wf.enabled && wf.version === 1;
          const sp = spaces.find((s) => s.space_id === wf.space_id);
          return (
            <WorkflowCard
              key={wf.workflow_id}
              focusWorkflowId={focusWorkflowId}
              openEditWorkflow={openEditWorkflow}
              openInspect={openInspect}
              workflowActions={workflowActions}
              wf={wf}
              draft={draft}
              sp={sp}
            />
          );
        })
      )}
    </div>
  );
}
