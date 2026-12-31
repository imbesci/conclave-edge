import { dateTime } from "@/lib/utils";
import {
  Activity,
  Clock,
  Copy,
  Database,
  Play,
  Plus,
  RefreshCw,
  Shield,
  Sparkles,
  Trash2,
  Webhook,
  Workflow,
  Zap,
} from "lucide-react";
import { type Dispatch, type SetStateAction, useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";

import {
  api,
  type BusEvent,
  type EventSource,
  type Person,
  type Space,
  type WorkflowAgent,
  type WorkflowRun,
  type WorkflowStateEntry,
  type WorkflowTrigger,
} from "@/lib/api";
import { can, divisionsWith } from "@/lib/access";
import { confirmDialog } from "@/lib/confirm";
import { Modal } from "../ui/Modal";
import { Badge, Button } from "../ui/primitives";
import { Page } from "../ui/Page";

type WorkflowsViewProps = {
  me: Person;
  spaces: Space[];
  focusWorkflowId?: string;
  onOpenSpace: (spaceId: string) => void;
};

const EMPTY_WORKFLOW = {
  name: "",
  description: "",
  scope: "user" as WorkflowAgent["scope"],
  space_id: "",
  division_id: "",
  instructions: "",
  write_policy: "propose_writes" as WorkflowAgent["write_policy"],
  approver_mode: "owner" as WorkflowAgent["approver_mode"],
  output_mode: "room" as WorkflowAgent["output_mode"],
  cron_expr: "",
  timezone: "America/New_York",
  event_pattern: "",
  source_filter: "",
  debounce_seconds: 0,
};
type WorkflowForm = typeof EMPTY_WORKFLOW;

const shownTriggers = (triggers: WorkflowTrigger[]) => ({
  cron: triggers.find((t) => t.kind === "cron"),
  event: triggers.find((t) => t.kind === "event"),
});

function formOf(wf: WorkflowAgent): WorkflowForm {
  const { cron, event } = shownTriggers(wf.triggers);
  return {
    name: wf.name,
    description: wf.description,
    scope: wf.scope,
    space_id: wf.space_id ?? "",
    division_id: wf.division_id ?? "",
    instructions: wf.instructions,
    write_policy: wf.write_policy,
    approver_mode: wf.approver_mode,
    output_mode: wf.output_mode,
    cron_expr: cron?.cron_expr ?? "",
    timezone: cron?.timezone || EMPTY_WORKFLOW.timezone,
    event_pattern: event?.event_pattern ?? "",
    source_filter: event?.source_filter ?? "",
    debounce_seconds: event?.debounce_seconds ?? 0,
  };
}

function triggersOf(form: WorkflowForm, before: WorkflowTrigger[] = []): WorkflowTrigger[] {
  const { cron, event } = shownTriggers(before);
  const out = before.filter((t) => t !== cron && t !== event);
  if (form.cron_expr.trim()) {
    out.push({
      ...cron,
      kind: "cron",
      cron_expr: form.cron_expr.trim(),
      timezone: form.timezone.trim() || EMPTY_WORKFLOW.timezone,
    });
  }
  if (form.event_pattern.trim()) {
    out.push({
      ...event,
      kind: "event",
      event_pattern: form.event_pattern.trim(),
      source_filter: form.source_filter.trim(),
      debounce_seconds: Math.max(0, Number(form.debounce_seconds) || 0),
    });
  }
  return out;
}

function changesTo(wf: WorkflowAgent, form: WorkflowForm): Record<string, unknown> {
  const was = formOf(wf);
  const now = { ...form, name: form.name.trim(), description: form.description.trim() };
  const changed = (keys: (keyof WorkflowForm)[]) => keys.filter((k) => now[k] !== was[k]);
  const body: Record<string, unknown> = {};
  for (const k of changed([
    "name",
    "description",
    "instructions",
    "write_policy",
    "approver_mode",
    "output_mode",
  ]))
    body[k] = now[k];
  if (changed(["cron_expr", "timezone", "event_pattern", "source_filter", "debounce_seconds"]).length)
    body.triggers = triggersOf(form, wf.triggers);
  return body;
}

type WorkflowsTab = "agents" | "templates" | "events";

const WRITE_POLICY_LABELS: Record<WorkflowAgent["write_policy"], string> = {
  read_only: "Read-only",
  propose_writes: "Read / Write (Approval-gated)",
  auto_internal: "Auto internal writes (Clean only)",
};
const EMPTY_SOURCE = {
  source_id: "",
  display_name: "",
  auth_mode: "hmac_sha256" as "hmac_sha256" | "bearer_secret",
  signature_header: "X-Conclave-Signature",
  timestamp_header: "",
  division_id: "",
  allowed_spaces: [] as string[],
  event_type_path: "",
  default_event_type: "webhook.received",
  subject_path: "",
  space_id_path: "",
  default_space_id: "",
  idempotency_path: "",
  secret: "",
};
function useSourceForm(spaces: Space[], isPlatformAdmin: boolean, adminDivisions: Set<string>) {
  const defaultAdminDiv = useMemo(() => [...adminDivisions][0] ?? "", [adminDivisions]);
  const [srcForm, setSrcForm] = useState(EMPTY_SOURCE);

  const [srcModalOpen, setSrcModalOpen] = useState(false);
  const openNewSourceModal = () => {
    setSrcForm((f) => ({
      ...f,
      division_id: isPlatformAdmin ? f.division_id : defaultAdminDiv,
      allowed_spaces: [],
    }));
    setSrcModalOpen(true);
  };
  const selectableSourceDivisions = useMemo(() => {
    const ids = new Set<string>();
    for (const s of spaces) {
      if (s.division_id && (isPlatformAdmin || adminDivisions.has(s.division_id))) {
        ids.add(s.division_id);
      }
    }
    for (const d of adminDivisions) ids.add(d);
    return [...ids].sort();
  }, [spaces, isPlatformAdmin, adminDivisions]);
  const selectableSourceSpaces = useMemo(() => {
    const div = srcForm.division_id || (!isPlatformAdmin ? defaultAdminDiv : "");
    return spaces.filter((s) => !s.archived_at && s.kind !== "personal" && (!div || s.division_id === div));
  }, [spaces, srcForm.division_id, isPlatformAdmin, defaultAdminDiv]);
  const memberSpaces = useMemo(() => spaces.filter((s) => s.member && !s.archived_at), [spaces]);
  const divisionSpaces = useMemo(
    () =>
      spaces.filter(
        (s) =>
          s.kind === "division" &&
          !s.archived_at &&
          (isPlatformAdmin || (s.division_id && adminDivisions.has(s.division_id))),
      ),
    [spaces, isPlatformAdmin, adminDivisions],
  );
  return {
    defaultAdminDiv,
    srcForm,
    setSrcForm,
    srcModalOpen,
    setSrcModalOpen,
    openNewSourceModal,
    selectableSourceDivisions,
    selectableSourceSpaces,
    memberSpaces,
    divisionSpaces,
  };
}

type UseWorkflowActionsOptions = {
  onOpenSpace: (spaceId: string) => void;
  isPlatformAdmin: boolean;
  setWfModalOpen: Dispatch<SetStateAction<boolean>>;
  wfForm: typeof EMPTY_WORKFLOW;
  setWfForm: Dispatch<SetStateAction<typeof EMPTY_WORKFLOW>>;
  editing: WorkflowAgent | null;
  defaultAdminDiv: string;
  srcForm: typeof EMPTY_SOURCE;
  setSrcModalOpen: Dispatch<SetStateAction<boolean>>;
  divisionSpaces: Space[];
  loadAll: () => Promise<void>;
  setTab: Dispatch<SetStateAction<WorkflowsTab>>;
  inspectWf: WorkflowAgent | null;
  setInspectWf: Dispatch<SetStateAction<WorkflowAgent | null>>;
};

type UseWorkflowSavesOptions = {
  isPlatformAdmin: boolean;
  setWfModalOpen: Dispatch<SetStateAction<boolean>>;
  wfForm: typeof EMPTY_WORKFLOW;
  setWfForm: Dispatch<SetStateAction<typeof EMPTY_WORKFLOW>>;
  editing: WorkflowAgent | null;
  defaultAdminDiv: string;
  srcForm: typeof EMPTY_SOURCE;
  setSrcModalOpen: Dispatch<SetStateAction<boolean>>;
  divisionSpaces: Space[];
  loadAll: () => Promise<void>;
  wfSaving: boolean;
  setWfSaving: Dispatch<SetStateAction<boolean>>;
};

function useWorkflowSaves({
  isPlatformAdmin,
  setWfModalOpen,
  wfForm,
  setWfForm,
  editing,
  defaultAdminDiv,
  srcForm,
  setSrcModalOpen,
  divisionSpaces,
  loadAll,
  wfSaving,
  setWfSaving,
}: UseWorkflowSavesOptions) {
  const handleSaveWorkflow = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!wfForm.name.trim() || wfSaving) return;
    setWfSaving(true);
    try {
      if (editing) {
        const body = changesTo(editing, wfForm);
        if (Object.keys(body).length) {
          await api.patchWorkflow(editing.workflow_id, body);
          toast.success(`Saved ${wfForm.name.trim()}`);
        }
        setWfModalOpen(false);
        await loadAll();
        return;
      }
      const chosenDivSpace = divisionSpaces.find((s) => s.space_id === wfForm.space_id);
      await api.createWorkflow({
        name: wfForm.name.trim(),
        description: wfForm.description.trim(),
        scope: wfForm.scope,
        space_id: wfForm.scope === "template" ? undefined : wfForm.space_id || undefined,
        division_id:
          wfForm.scope === "division"
            ? wfForm.division_id || chosenDivSpace?.division_id || undefined
            : undefined,
        instructions: wfForm.instructions,
        write_policy: wfForm.write_policy,
        approver_mode:
          wfForm.scope === "division"
            ? wfForm.approver_mode === "owner"
              ? "division_admin"
              : wfForm.approver_mode
            : "owner",
        output_mode: wfForm.output_mode,
        triggers: triggersOf(wfForm),
      });
      toast.success(`Created workflow agent "${wfForm.name.trim()}"`);
      setWfModalOpen(false);
      setWfForm(EMPTY_WORKFLOW);
      await loadAll();
    } catch (err) {
      toast.error(
        (err as Error).message ||
          (editing ? "Could not save the workflow" : "Could not create workflow agent"),
      );
    } finally {
      setWfSaving(false);
    }
  };
  const [srcSaving, setSrcSaving] = useState(false);
  const handleCreateSource = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!srcForm.display_name.trim() || srcSaving) return;
    setSrcSaving(true);
    try {
      const mapping: Record<string, string> = {};
      if (srcForm.event_type_path.trim()) mapping.event_type_path = srcForm.event_type_path.trim();
      if (srcForm.default_event_type.trim()) mapping.default_event_type = srcForm.default_event_type.trim();
      if (srcForm.subject_path.trim()) mapping.subject_path = srcForm.subject_path.trim();
      if (srcForm.space_id_path.trim()) mapping.space_id_path = srcForm.space_id_path.trim();
      if (srcForm.default_space_id.trim()) mapping.default_space_id = srcForm.default_space_id.trim();
      if (srcForm.idempotency_path.trim()) mapping.idempotency_path = srcForm.idempotency_path.trim();

      const effectiveDiv = isPlatformAdmin
        ? srcForm.division_id.trim() || null
        : srcForm.division_id.trim() || defaultAdminDiv || null;
      const saved = await api.upsertEventSource({
        ...(srcForm.source_id.trim() ? { source_id: srcForm.source_id.trim().toLowerCase() } : {}),
        display_name: srcForm.display_name.trim(),
        kind: "webhook",
        auth_mode: srcForm.auth_mode,
        signature_header: srcForm.signature_header.trim() || "X-Conclave-Signature",
        timestamp_header: srcForm.timestamp_header.trim(),
        division_id: effectiveDiv,
        allowed_spaces: srcForm.allowed_spaces,
        mapping,
        enabled: true,
      });
      if (srcForm.secret.trim()) {
        await api.setEventSourceSecret(saved.source_id, srcForm.secret.trim());
      }
      toast.success(`Saved event source "${saved.display_name}"`);
      setSrcModalOpen(false);
      await loadAll();
    } catch (err) {
      toast.error((err as Error).message || "Could not save event source");
    } finally {
      setSrcSaving(false);
    }
  };
  return { handleSaveWorkflow, srcSaving, handleCreateSource };
}

function useWorkflowActions({
  onOpenSpace,
  isPlatformAdmin,
  setWfModalOpen,
  wfForm,
  setWfForm,
  editing,
  defaultAdminDiv,
  srcForm,
  setSrcModalOpen,
  divisionSpaces,
  loadAll,
  setTab,
  inspectWf,
  setInspectWf,
}: UseWorkflowActionsOptions) {
  const [busyId, setBusyId] = useState<string | null>(null);
  const handleToggleEnabled = async (wf: WorkflowAgent) => {
    setBusyId(wf.workflow_id);
    try {
      await api.patchWorkflow(wf.workflow_id, { enabled: !wf.enabled });
      toast.success(wf.enabled ? `Paused ${wf.name}` : `Enabled ${wf.name}`);
      await loadAll();
    } catch (err) {
      toast.error((err as Error).message || "Could not update workflow");
    } finally {
      setBusyId(null);
    }
  };
  const handleRunNow = async (wf: WorkflowAgent) => {
    setBusyId(wf.workflow_id);
    try {
      const run = await api.runWorkflow(wf.workflow_id);
      toast.success(`Started ${wf.name}`);
      if (run.space_id !== wf.space_id) return onOpenSpace(run.space_id);
      await loadAll();
    } catch (err) {
      toast.error((err as Error).message || "Could not start workflow run");
    } finally {
      setBusyId(null);
    }
  };
  const handleDeleteWorkflow = async (wf: WorkflowAgent) => {
    const ok = await confirmDialog({
      title: `Delete "${wf.name}"?`,
      body: "Any queued or running executions will be cancelled and its triggers will stop firing.",
      confirm: "Delete workflow",
      danger: true,
    });
    if (!ok) return;
    setBusyId(wf.workflow_id);
    try {
      await api.deleteWorkflow(wf.workflow_id);
      toast.success(`Deleted ${wf.name}`);
      if (inspectWf?.workflow_id === wf.workflow_id) setInspectWf(null);
      await loadAll();
    } catch (err) {
      toast.error((err as Error).message || "Could not delete workflow");
    } finally {
      setBusyId(null);
    }
  };
  const handleInstantiate = async (tpl: WorkflowAgent, scope: "user" | "space", spaceId?: string) => {
    setBusyId(tpl.workflow_id);
    try {
      await api.instantiateWorkflow(tpl.workflow_id, {
        scope,
        ...(spaceId ? { space_id: spaceId } : {}),
      });
      toast.success(`Enabled "${tpl.name}"`);
      setTab("agents");
      await loadAll();
    } catch (err) {
      toast.error((err as Error).message || "Could not enable template");
    } finally {
      setBusyId(null);
    }
  };
  const [wfSaving, setWfSaving] = useState(false);
  const { handleSaveWorkflow, srcSaving, handleCreateSource } = useWorkflowSaves({
    isPlatformAdmin,
    setWfModalOpen,
    wfForm,
    setWfForm,
    editing,
    defaultAdminDiv,
    srcForm,
    setSrcModalOpen,
    divisionSpaces,
    loadAll,
    wfSaving,
    setWfSaving,
  });
  const copyIngestUrl = (sourceId: string) => {
    const url = `${window.location.origin}/api/events/ingest/${encodeURIComponent(sourceId)}`;
    void navigator.clipboard.writeText(url).then(
      () => toast.success("Copied webhook ingest URL"),
      () => toast.info(url),
    );
  };
  return {
    busyId,
    handleToggleEnabled,
    handleRunNow,
    handleDeleteWorkflow,
    handleInstantiate,
    wfSaving,
    handleSaveWorkflow,
    srcSaving,
    handleCreateSource,
    copyIngestUrl,
  };
}

type RefreshButtonProps = {
  canManageAdmin: boolean;
  openNewWorkflow: () => void;
  openNewSourceModal: () => void;
  loading: boolean;
  loadAll: () => Promise<void>;
  tab: WorkflowsTab;
};

function RefreshButton({
  canManageAdmin,
  openNewWorkflow,
  openNewSourceModal,
  loading,
  loadAll,
  tab,
}: RefreshButtonProps) {
  return (
    <>
      <Button
        variant="ghost"
        size="icon"
        title="Refresh"
        aria-label="Refresh"
        disabled={loading}
        onClick={() => void loadAll()}
      >
        <RefreshCw size={14} className={loading ? "animate-spin" : undefined} />
      </Button>
      {tab === "events" && canManageAdmin ? (
        <Button variant="accent" onClick={openNewSourceModal}>
          <Plus size={14} /> New event source
        </Button>
      ) : (
        <Button variant="accent" onClick={openNewWorkflow}>
          <Plus size={14} /> New workflow
        </Button>
      )}
    </>
  );
}

type WorkflowSectionTabsProps = {
  sources: EventSource[];
  tab: WorkflowsTab;
  setTab: Dispatch<SetStateAction<WorkflowsTab>>;
  activeAgents: WorkflowAgent[];
  templates: WorkflowAgent[];
};

function WorkflowSectionTabs({ sources, tab, setTab, activeAgents, templates }: WorkflowSectionTabsProps) {
  return (
    <div className="page-filters">
      <div className="seg" role="tablist" aria-label="Workflow sections">
        {(
          [
            ["agents", "Running", activeAgents.length],
            ["templates", "Templates", templates.length],
            ["events", "Event sources", sources.length],
          ] as const
        ).map(([id, label, count]) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={tab === id}
            className={tab === id ? "on" : undefined}
            onClick={() => setTab(id)}
          >
            {label}
            {count > 0 && <span className="seg-count">{count}</span>}
          </button>
        ))}
      </div>
    </div>
  );
}

type WorkflowListProps = {
  spaces: Space[];
  focusWorkflowId: string | undefined;
  openNewWorkflow: () => void;
  openEditWorkflow: (wf: WorkflowAgent) => void;
  activeAgents: WorkflowAgent[];
  openInspect: (wf: WorkflowAgent) => Promise<void>;
  busyId: string | null;
  handleToggleEnabled: (wf: WorkflowAgent) => Promise<void>;
  handleRunNow: (wf: WorkflowAgent) => Promise<void>;
  handleDeleteWorkflow: (wf: WorkflowAgent) => Promise<void>;
};

type WorkflowRowProps = {
  openEditWorkflow: (wf: WorkflowAgent) => void;
  openInspect: (wf: WorkflowAgent) => Promise<void>;
  busyId: string | null;
  handleToggleEnabled: (wf: WorkflowAgent) => Promise<void>;
  handleRunNow: (wf: WorkflowAgent) => Promise<void>;
  handleDeleteWorkflow: (wf: WorkflowAgent) => Promise<void>;
  wf: WorkflowAgent;
  draft: boolean;
  sp: Space | undefined;
};

function WorkflowRow({
  openEditWorkflow,
  openInspect,
  busyId,
  handleToggleEnabled,
  handleRunNow,
  handleDeleteWorkflow,
  wf,
  draft,
  sp,
}: WorkflowRowProps) {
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
            {wf.run_as === "space_service"
              ? "division service (human-approved writes)"
              : wf.owner_principal_id}
          </code>
        </div>
      </div>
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

function WorkflowList({
  spaces,
  focusWorkflowId,
  openNewWorkflow,
  openEditWorkflow,
  activeAgents,
  openInspect,
  busyId,
  handleToggleEnabled,
  handleRunNow,
  handleDeleteWorkflow,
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
            <div
              key={wf.workflow_id}
              data-workflow-id={wf.workflow_id}
              data-highlighted={focusWorkflowId === wf.workflow_id || undefined}
              className="policy-card relative data-[highlighted]:border-[var(--line-strong)] flex flex-col gap-2.5 rounded-[10px] border border-[var(--line)] bg-[var(--card)] px-[15px] py-[13px] shadow-[var(--shadow-card)] transition-colors hover:border-[var(--line-strong)]"
            >
              <WorkflowRow
                openEditWorkflow={openEditWorkflow}
                openInspect={openInspect}
                busyId={busyId}
                handleToggleEnabled={handleToggleEnabled}
                handleRunNow={handleRunNow}
                handleDeleteWorkflow={handleDeleteWorkflow}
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
                <div
                  className="lbl"
                  style={{ fontSize: 11.5, borderTop: "1px solid var(--line)", paddingTop: 6 }}
                >
                  Last run: <strong>{wf.last_run.status}</strong> ({wf.last_run.trigger_kind}) ·{" "}
                  {new Date(wf.last_run.started_at).toLocaleString()}
                  {wf.last_run.summary ? ` — ${wf.last_run.summary.slice(0, 140)}` : ""}
                  {wf.last_run.error ? ` — Error: ${wf.last_run.error}` : ""}
                </div>
              )}
            </div>
          );
        })
      )}
    </div>
  );
}

type WorkflowTemplateListProps = {
  openEditWorkflow: (wf: WorkflowAgent) => void;
  templates: WorkflowAgent[];
  busyId: string | null;
  handleInstantiate: (tpl: WorkflowAgent, scope: "user" | "space", spaceId?: string) => Promise<void>;
};

function WorkflowTemplateList({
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

type EventSourcesPanelProps = {
  canManageAdmin: boolean;
  sources: EventSource[];
  busEvents: BusEvent[];
  loadAll: () => Promise<void>;
  copyIngestUrl: (sourceId: string) => void;
};

function EventSourcesPanel({
  canManageAdmin,
  sources,
  busEvents,
  loadAll,
  copyIngestUrl,
}: EventSourcesPanelProps) {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      <section className="policy-card relative flex flex-col gap-2.5 rounded-[10px] border border-[var(--line)] bg-[var(--card)] px-[15px] py-[13px] shadow-[var(--shadow-card)]">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="m-0 flex items-center gap-[7px] text-[15px] font-semibold tracking-[-0.01em]">
            <Webhook size={15} /> Webhook &amp; Event Sources
          </h2>
        </div>
        {sources.length === 0 ? (
          <div className="lbl">
            No external webhook sources configured yet. Any system (Outlook, DealCloud, DocuSign, Datasite
            VDR, RSS/News, Custom HTTP) can post signed JSON to Conclave.
          </div>
        ) : (
          sources.map((src) => (
            <div
              key={src.source_id}
              style={{
                border: "1px solid var(--line)",
                borderRadius: 10,
                padding: "10px 12px",
                background: "var(--surface-subtle)",
                display: "flex",
                flexDirection: "column",
                gap: 6,
              }}
            >
              <div
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  gap: 8,
                  flexWrap: "wrap",
                }}
              >
                <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                  <strong>{src.display_name}</strong>
                  <code style={{ fontSize: 12 }}>{src.source_id}</code>
                  <Badge variant={src.has_secret ? "success" : "warning"}>
                    {src.auth_mode} ·{" "}
                    {src.has_secret ? `secret ${src.secret_hint || "set"}` : "secret missing"}
                  </Badge>
                  {src.division_id && <Badge variant="default">Division: {src.division_id}</Badge>}
                  {(src.allowed_spaces?.length ?? 0) > 0 && (
                    <Badge variant="default">{src.allowed_spaces!.length} room(s)</Badge>
                  )}
                </div>
                <div style={{ display: "flex", gap: 6 }}>
                  <Button size="sm" variant="outline" onClick={() => copyIngestUrl(src.source_id)}>
                    <Copy size={12} /> Copy Ingest URL
                  </Button>
                  {canManageAdmin && (
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() =>
                        void confirmDialog({
                          title: `Delete event source "${src.display_name}"?`,
                          body: "Incoming webhooks to this source ID will immediately be rejected.",
                          confirm: "Delete source",
                          danger: true,
                        }).then((ok) => {
                          if (!ok) return;
                          return api
                            .deleteEventSource(src.source_id)
                            .then(() => {
                              toast.success(`Deleted ${src.source_id}`);
                              void loadAll();
                            })
                            .catch((e) => toast.error((e as Error).message));
                        })
                      }
                    >
                      <Trash2 size={12} />
                    </Button>
                  )}
                </div>
              </div>
              <div className="lbl" style={{ fontSize: 12 }}>
                POST{" "}
                <code>
                  {window.location.origin}/api/events/ingest/{src.source_id}
                </code>{" "}
                · Header: <code>{src.signature_header}</code>
              </div>
            </div>
          ))
        )}
      </section>

      <section className="policy-card relative flex flex-col gap-2 rounded-[10px] border border-[var(--line)] bg-[var(--card)] px-[15px] py-[13px] shadow-[var(--shadow-card)]">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="m-0 flex items-center gap-[7px] text-[15px] font-semibold tracking-[-0.01em]">
            <Zap size={15} /> Recent Bus Events
          </h2>
        </div>
        {busEvents.length === 0 ? (
          <div className="lbl">No recent events recorded yet.</div>
        ) : (
          <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
            {busEvents.slice(0, 20).map((ev) => (
              <div
                key={ev.bus_event_id}
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  gap: 10,
                  padding: "6px 10px",
                  borderRadius: 8,
                  border: "1px solid var(--line)",
                  fontSize: 12.5,
                  flexWrap: "wrap",
                }}
              >
                <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                  <code>{ev.event_type}</code>
                  <Badge variant={ev.trust_level === "internal_verified" ? "success" : "warning"}>
                    {ev.source_id}
                  </Badge>
                  {ev.subject_ref && <span className="lbl">{ev.subject_ref}</span>}
                </div>
                <span className="lbl" style={{ fontSize: 11.5 }}>
                  {new Date(ev.received_at).toLocaleString()}
                </span>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}

type WorkflowRunsModalProps = {
  spaces: Space[];
  onOpenSpace: (spaceId: string) => void;
  inspectWf: WorkflowAgent | null;
  setInspectWf: Dispatch<SetStateAction<WorkflowAgent | null>>;
  inspectRuns: WorkflowRun[];
  inspectState: WorkflowStateEntry[];
};

function WorkflowRunsModal({
  spaces,
  onOpenSpace,
  inspectWf,
  setInspectWf,
  inspectRuns,
  inspectState,
}: WorkflowRunsModalProps) {
  return (
    <Modal
      open={Boolean(inspectWf)}
      onOpenChange={(v) => !v && setInspectWf(null)}
      size="xl"
      title={inspectWf ? `${inspectWf.name} · Runs & Persistent Memory` : ""}
      bodyClassName="gap-3.5"
      footer={
        <Button variant="outline" onClick={() => setInspectWf(null)}>
          Close
        </Button>
      }
    >
      <div>
        <h3
          style={{
            fontSize: 13.5,
            fontWeight: 650,
            margin: "0 0 8px",
            display: "flex",
            alignItems: "center",
            gap: 6,
          }}
        >
          <Database size={14} /> Persistent Workflow Memory ({inspectState.length})
        </h3>
        {inspectState.length === 0 ? (
          <div className="lbl">No persistent state keys saved yet.</div>
        ) : (
          <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
            {inspectState.map((st) => (
              <div
                key={st.state_key}
                style={{
                  padding: "8px 10px",
                  borderRadius: 8,
                  border: "1px solid var(--line)",
                  background: "var(--surface-subtle)",
                  fontSize: 12,
                }}
              >
                <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 4 }}>
                  <strong>{st.state_key}</strong>
                  <span className="lbl">{new Date(st.updated_at).toLocaleString()}</span>
                </div>
                <pre style={{ margin: 0, whiteSpace: "pre-wrap", wordBreak: "break-word", fontSize: 11.5 }}>
                  {JSON.stringify(st.value, null, 2)}
                </pre>
              </div>
            ))}
          </div>
        )}
      </div>

      <div>
        <h3
          style={{
            fontSize: 13.5,
            fontWeight: 650,
            margin: "0 0 8px",
            display: "flex",
            alignItems: "center",
            gap: 6,
          }}
        >
          <Activity size={14} /> Recent Runs ({inspectRuns.length})
        </h3>
        {inspectRuns.length === 0 ? (
          <div className="lbl">No runs recorded yet.</div>
        ) : (
          <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
            {inspectRuns.map((r) => (
              <div
                key={r.run_id}
                style={{
                  padding: "8px 10px",
                  borderRadius: 8,
                  border: "1px solid var(--line)",
                  fontSize: 12,
                }}
              >
                <div style={{ display: "flex", justifyContent: "space-between", gap: 8 }}>
                  <span>
                    <Badge
                      variant={
                        r.status === "done" ? "success" : r.status === "failed" ? "warning" : "default"
                      }
                    >
                      {r.status}
                    </Badge>{" "}
                    <span className="lbl">{r.trigger_kind}</span>
                  </span>
                  <span className="lbl">{dateTime(r.started_at)}</span>
                </div>
                {r.summary && <div style={{ marginTop: 4 }}>{r.summary}</div>}
                {r.space_id !== inspectWf?.space_id && spaces.some((s) => s.space_id === r.space_id) && (
                  <button type="button" className="link-btn" onClick={() => onOpenSpace(r.space_id)}>
                    Open the session
                  </button>
                )}
                {r.error && (
                  <div className="lbl" style={{ marginTop: 4, color: "var(--danger)" }}>
                    {r.error}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </Modal>
  );
}

type WorkflowEditorModalProps = {
  canManageAdmin: boolean;
  spaceName: (id?: string | null) => string;
  wfModalOpen: boolean;
  setWfModalOpen: Dispatch<SetStateAction<boolean>>;
  wfForm: typeof EMPTY_WORKFLOW;
  setWfForm: Dispatch<SetStateAction<typeof EMPTY_WORKFLOW>>;
  editing: WorkflowAgent | null;
  memberSpaces: Space[];
  divisionSpaces: Space[];
  wfSaving: boolean;
  handleSaveWorkflow: (e: React.FormEvent) => Promise<void>;
};

type WorkflowNameFieldsProps = {
  canManageAdmin: boolean;
  spaceName: (id?: string | null) => string;
  wfForm: typeof EMPTY_WORKFLOW;
  setWfForm: Dispatch<SetStateAction<typeof EMPTY_WORKFLOW>>;
  editing: WorkflowAgent | null;
};

function WorkflowNameFields({
  canManageAdmin,
  spaceName,
  wfForm,
  setWfForm,
  editing,
}: WorkflowNameFieldsProps) {
  return (
    <div className="form-row-2">
      <label className="form-field">
        <span className="lbl">Name</span>
        <input
          required
          value={wfForm.name}
          onChange={(e) => setWfForm((f) => ({ ...f, name: e.target.value }))}
          placeholder="Competitor watch"
        />
      </label>
      <label className="form-field">
        <span className="lbl">Runs in</span>
        <select
          disabled={Boolean(editing)}
          title={editing ? "To run it somewhere else, make a new workflow" : undefined}
          value={wfForm.scope}
          onChange={(e) => {
            const sc = e.target.value as typeof wfForm.scope;
            setWfForm((f) => ({
              ...f,
              scope: sc,
              space_id: "",
              approver_mode: sc === "division" ? "division_admin" : "owner",
            }));
          }}
        >
          <option value="user">A private session of mine</option>
          <option value="space">
            {editing?.scope === "space" ? spaceName(editing.space_id) : "A space I belong to"}
          </option>
          {canManageAdmin && <option value="division">A division, for everyone in it</option>}
          {canManageAdmin && <option value="template">A template others can start from</option>}
        </select>
      </label>
    </div>
  );
}

type WorkflowInstructionsFieldProps = {
  wfForm: typeof EMPTY_WORKFLOW;
  setWfForm: Dispatch<SetStateAction<typeof EMPTY_WORKFLOW>>;
};

function WorkflowInstructionsField({ wfForm, setWfForm }: WorkflowInstructionsFieldProps) {
  return (
    <label className="form-field">
      <span className="lbl">What it should do</span>
      <textarea
        rows={4}
        value={wfForm.instructions}
        onChange={(e) => setWfForm((f) => ({ ...f, instructions: e.target.value }))}
        placeholder="Watch these three competitors and tell me about pricing changes"
        style={{
          width: "100%",
          borderRadius: 6,
          border: "1px solid var(--input)",
          background: "var(--card)",
          color: "var(--text)",
          padding: "8px 10px",
          fontSize: 12.5,
        }}
      />
    </label>
  );
}

type WorkflowPermissionFieldsProps = {
  wfForm: typeof EMPTY_WORKFLOW;
  setWfForm: Dispatch<SetStateAction<typeof EMPTY_WORKFLOW>>;
};

function WorkflowPermissionFields({ wfForm, setWfForm }: WorkflowPermissionFieldsProps) {
  return (
    <div className="form-row-2">
      <label className="form-field">
        <span className="lbl">Changes outside Conclave</span>
        <select
          value={wfForm.write_policy}
          onChange={(e) =>
            setWfForm((f) => ({ ...f, write_policy: e.target.value as WorkflowAgent["write_policy"] }))
          }
        >
          <option value="propose_writes">Ask me before each one</option>
          <option value="read_only">Never make any</option>
          <option value="auto_internal">Only internal ones, without asking</option>
        </select>
      </label>
      <label className="form-field">
        <span className="lbl">Results go to</span>
        <select
          value={wfForm.output_mode}
          onChange={(e) =>
            setWfForm((f) => ({ ...f, output_mode: e.target.value as WorkflowAgent["output_mode"] }))
          }
        >
          <option value="room">The space it runs in</option>
          <option value="digest">My digest</option>
          <option value="inbox">My inbox</option>
        </select>
      </label>
    </div>
  );
}

type WorkflowEventFieldsProps = {
  wfForm: typeof EMPTY_WORKFLOW;
  setWfForm: Dispatch<SetStateAction<typeof EMPTY_WORKFLOW>>;
};

function WorkflowEventFields({ wfForm, setWfForm }: WorkflowEventFieldsProps) {
  return (
    <div className="form-row-2">
      <label className="form-field">
        <span className="lbl">Only from this source (optional)</span>
        <input
          value={wfForm.source_filter}
          onChange={(e) => setWfForm((f) => ({ ...f, source_filter: e.target.value }))}
          placeholder="internal or docusign_deals"
        />
      </label>
      <label className="form-field">
        <span className="lbl">Wait before running (seconds)</span>
        <input
          type="number"
          min={0}
          max={3600}
          value={wfForm.debounce_seconds}
          onChange={(e) => setWfForm((f) => ({ ...f, debounce_seconds: Number(e.target.value) || 0 }))}
        />
      </label>
    </div>
  );
}

function WorkflowEditorModal({
  canManageAdmin,
  spaceName,
  wfModalOpen,
  setWfModalOpen,
  wfForm,
  setWfForm,
  editing,
  memberSpaces,
  divisionSpaces,
  wfSaving,
  handleSaveWorkflow,
}: WorkflowEditorModalProps) {
  return (
    <Modal
      open={wfModalOpen}
      onOpenChange={setWfModalOpen}
      title={editing ? `Edit ${editing.name}` : "New workflow"}
      formId="wf-create-form"
      onSubmit={(e) => void handleSaveWorkflow(e)}
      footer={
        <>
          <Button variant="outline" onClick={() => setWfModalOpen(false)}>
            Cancel
          </Button>
          <Button type="submit" variant="accent" disabled={wfSaving}>
            {editing ? (wfSaving ? "Saving…" : "Save changes") : wfSaving ? "Creating…" : "Create workflow"}
          </Button>
        </>
      }
    >
      <WorkflowNameFields
        canManageAdmin={canManageAdmin}
        spaceName={spaceName}
        wfForm={wfForm}
        setWfForm={setWfForm}
        editing={editing}
      />

      {!editing && wfForm.scope === "space" && (
        <label className="form-field">
          <span className="lbl">Space</span>
          <select
            required
            value={wfForm.space_id}
            onChange={(e) => setWfForm((f) => ({ ...f, space_id: e.target.value }))}
          >
            <option value="">Choose a space</option>
            {memberSpaces.map((s) => (
              <option key={s.space_id} value={s.space_id}>
                {s.name} ({s.kind})
              </option>
            ))}
          </select>
        </label>
      )}

      {!editing && wfForm.scope === "division" && (
        <label className="form-field">
          <span className="lbl">Division space</span>
          <select
            required
            value={wfForm.space_id}
            onChange={(e) => setWfForm((f) => ({ ...f, space_id: e.target.value }))}
          >
            <option value="">Choose a division space</option>
            {divisionSpaces.map((s) => (
              <option key={s.space_id} value={s.space_id}>
                {s.name} ({s.division_id})
              </option>
            ))}
          </select>
        </label>
      )}

      <label className="form-field">
        <span className="lbl">Description</span>
        <input
          value={wfForm.description}
          onChange={(e) => setWfForm((f) => ({ ...f, description: e.target.value }))}
          placeholder="One line others will understand"
        />
      </label>

      <WorkflowInstructionsField wfForm={wfForm} setWfForm={setWfForm} />

      <WorkflowPermissionFields wfForm={wfForm} setWfForm={setWfForm} />

      {wfForm.scope === "division" && (
        <label className="form-field">
          <span className="lbl">Who approves changes</span>
          <select
            value={wfForm.approver_mode}
            onChange={(e) =>
              setWfForm((f) => ({ ...f, approver_mode: e.target.value as WorkflowAgent["approver_mode"] }))
            }
          >
            <option value="division_admin">A division admin</option>
            <option value="space_member">Anyone in the space</option>
          </select>
        </label>
      )}

      <div className="form-row-2">
        <label className="form-field">
          <span className="lbl">Schedule (cron, optional)</span>
          <input
            value={wfForm.cron_expr}
            onChange={(e) => setWfForm((f) => ({ ...f, cron_expr: e.target.value }))}
            placeholder="0 8 * * 1-5"
          />
        </label>
        <label className="form-field">
          <span className="lbl">Or when this happens (optional)</span>
          <input
            value={wfForm.event_pattern}
            onChange={(e) => setWfForm((f) => ({ ...f, event_pattern: e.target.value }))}
            placeholder="room.file_uploaded, engagement_letter.*"
          />
        </label>
      </div>

      {editing && triggersOf(EMPTY_WORKFLOW, editing.triggers).length > 0 && (
        <p className="lbl">Its other schedules and events are not shown here and stay as they are.</p>
      )}

      {wfForm.event_pattern.trim() && <WorkflowEventFields wfForm={wfForm} setWfForm={setWfForm} />}
    </Modal>
  );
}

type NewSourceModalProps = {
  isPlatformAdmin: boolean;
  srcForm: typeof EMPTY_SOURCE;
  setSrcForm: Dispatch<SetStateAction<typeof EMPTY_SOURCE>>;
  srcModalOpen: boolean;
  setSrcModalOpen: Dispatch<SetStateAction<boolean>>;
  selectableSourceDivisions: string[];
  selectableSourceSpaces: Space[];
  srcSaving: boolean;
  handleCreateSource: (e: React.FormEvent) => Promise<void>;
};

type SourceAuthFieldsProps = {
  srcForm: typeof EMPTY_SOURCE;
  setSrcForm: Dispatch<SetStateAction<typeof EMPTY_SOURCE>>;
};

function SourceAuthFields({ srcForm, setSrcForm }: SourceAuthFieldsProps) {
  return (
    <div className="form-row-2">
      <label className="form-field">
        <span className="lbl">Webhook Authentication</span>
        <select
          value={srcForm.auth_mode}
          onChange={(e) =>
            setSrcForm((f) => ({ ...f, auth_mode: e.target.value as "hmac_sha256" | "bearer_secret" }))
          }
        >
          <option value="hmac_sha256">HMAC-SHA256 Signature</option>
          <option value="bearer_secret">Bearer Secret Header</option>
        </select>
      </label>
      <label className="form-field">
        <span className="lbl">Signature Header Name</span>
        <input
          value={srcForm.signature_header}
          onChange={(e) => setSrcForm((f) => ({ ...f, signature_header: e.target.value }))}
          placeholder="X-Conclave-Signature or Stripe-Signature"
        />
      </label>
    </div>
  );
}

type SourceScopeFieldsProps = {
  isPlatformAdmin: boolean;
  srcForm: typeof EMPTY_SOURCE;
  setSrcForm: Dispatch<SetStateAction<typeof EMPTY_SOURCE>>;
  selectableSourceDivisions: string[];
  selectableSourceSpaces: Space[];
};

function SourceScopeFields({
  isPlatformAdmin,
  srcForm,
  setSrcForm,
  selectableSourceDivisions,
  selectableSourceSpaces,
}: SourceScopeFieldsProps) {
  return (
    <div className="form-row-2">
      <label className="form-field">
        <span className="lbl">Division Scope</span>
        <select
          value={srcForm.division_id}
          onChange={(e) => setSrcForm((f) => ({ ...f, division_id: e.target.value, allowed_spaces: [] }))}
        >
          {isPlatformAdmin && <option value="">Firm-wide (all divisions)</option>}
          {selectableSourceDivisions.map((d) => (
            <option key={d} value={d}>
              Division: {d}
            </option>
          ))}
        </select>
      </label>
      <label className="form-field">
        <span className="lbl">Restrict to Rooms (optional)</span>
        <div
          style={{
            maxHeight: 90,
            overflowY: "auto",
            border: "1px solid var(--line)",
            borderRadius: 8,
            padding: "6px 8px",
            display: "flex",
            flexDirection: "column",
            gap: 4,
          }}
        >
          {selectableSourceSpaces.length === 0 ? (
            <span className="lbl" style={{ fontSize: 11.5 }}>
              All rooms in selected division
            </span>
          ) : (
            selectableSourceSpaces.map((sp) => (
              <label
                key={sp.space_id}
                style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 12 }}
              >
                <input
                  type="checkbox"
                  checked={srcForm.allowed_spaces.includes(sp.space_id)}
                  onChange={(e) =>
                    setSrcForm((f) => ({
                      ...f,
                      allowed_spaces: e.target.checked
                        ? [...f.allowed_spaces, sp.space_id]
                        : f.allowed_spaces.filter((id) => id !== sp.space_id),
                    }))
                  }
                />
                <span>{sp.name}</span>
              </label>
            ))
          )}
        </div>
      </label>
    </div>
  );
}

function NewSourceModal({
  isPlatformAdmin,
  srcForm,
  setSrcForm,
  srcModalOpen,
  setSrcModalOpen,
  selectableSourceDivisions,
  selectableSourceSpaces,
  srcSaving,
  handleCreateSource,
}: NewSourceModalProps) {
  return (
    <Modal
      open={srcModalOpen}
      onOpenChange={setSrcModalOpen}
      title="New event source"
      formId="src-create-form"
      onSubmit={(e) => void handleCreateSource(e)}
      footer={
        <>
          <Button variant="outline" onClick={() => setSrcModalOpen(false)}>
            Cancel
          </Button>
          <Button type="submit" variant="accent" disabled={srcSaving}>
            {srcSaving ? "Saving…" : "Save Event Source"}
          </Button>
        </>
      }
    >
      <div className="form-row-2">
        <label className="form-field">
          <span className="lbl">Source ID (optional slug)</span>
          <input
            value={srcForm.source_id}
            onChange={(e) => setSrcForm((f) => ({ ...f, source_id: e.target.value }))}
            placeholder="docusign_deals"
          />
        </label>
        <label className="form-field">
          <span className="lbl">Display name *</span>
          <input
            required
            value={srcForm.display_name}
            onChange={(e) => setSrcForm((f) => ({ ...f, display_name: e.target.value }))}
            placeholder="DocuSign Engagement Letters"
          />
        </label>
      </div>

      <SourceAuthFields srcForm={srcForm} setSrcForm={setSrcForm} />

      <label className="form-field">
        <span className="lbl">Timestamp Header (optional, replay window)</span>
        <input
          value={srcForm.timestamp_header}
          onChange={(e) => setSrcForm((f) => ({ ...f, timestamp_header: e.target.value }))}
          placeholder="e.g. X-Conclave-Timestamp"
        />
      </label>

      <SourceScopeFields
        isPlatformAdmin={isPlatformAdmin}
        srcForm={srcForm}
        setSrcForm={setSrcForm}
        selectableSourceDivisions={selectableSourceDivisions}
        selectableSourceSpaces={selectableSourceSpaces}
      />

      <label className="form-field">
        <span className="lbl">Signing / Bearer Secret (AES-256-GCM write-only, min 8 chars) *</span>
        <input
          required
          type="password"
          autoComplete="new-password"
          minLength={8}
          value={srcForm.secret}
          onChange={(e) => setSrcForm((f) => ({ ...f, secret: e.target.value }))}
          placeholder="Paste webhook signing secret…"
        />
      </label>

      <div className="form-row-2">
        <label className="form-field">
          <span className="lbl">JSON path for event type</span>
          <input
            value={srcForm.event_type_path}
            onChange={(e) => setSrcForm((f) => ({ ...f, event_type_path: e.target.value }))}
            placeholder="e.g. event or meta.type"
          />
        </label>
        <label className="form-field">
          <span className="lbl">Default event type</span>
          <input
            value={srcForm.default_event_type}
            onChange={(e) => setSrcForm((f) => ({ ...f, default_event_type: e.target.value }))}
            placeholder="engagement_letter.signed"
          />
        </label>
      </div>

      <div className="form-row-2">
        <label className="form-field">
          <span className="lbl">JSON path for subject / entity</span>
          <input
            value={srcForm.subject_path}
            onChange={(e) => setSrcForm((f) => ({ ...f, subject_path: e.target.value }))}
            placeholder="e.g. data.deal_name"
          />
        </label>
        <label className="form-field">
          <span className="lbl">JSON path for idempotency key</span>
          <input
            value={srcForm.idempotency_path}
            onChange={(e) => setSrcForm((f) => ({ ...f, idempotency_path: e.target.value }))}
            placeholder="e.g. event_id"
          />
        </label>
      </div>
    </Modal>
  );
}

function useWorkflowData(
  me: Person,
  focusWorkflowId: string | undefined,
): {
  loading: boolean;
  sources: EventSource[];
  busEvents: BusEvent[];
  loadAll: () => Promise<void>;
  tab: WorkflowsTab;
  setTab: Dispatch<SetStateAction<WorkflowsTab>>;
  activeAgents: WorkflowAgent[];
  templates: WorkflowAgent[];
  inspectState: WorkflowStateEntry[];
  inspectWf: WorkflowAgent | null;
  setInspectWf: Dispatch<SetStateAction<WorkflowAgent | null>>;
  inspectRuns: WorkflowRun[];
  openInspect: (wf: WorkflowAgent) => Promise<void>;
} {
  const [loading, setLoading] = useState(true);
  const [workflows, setWorkflows] = useState<WorkflowAgent[]>([]);
  const [sources, setSources] = useState<EventSource[]>([]);
  const [busEvents, setBusEvents] = useState<BusEvent[]>([]);
  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [wfs, srcs, evs] = await Promise.all([
        api.workflows(),
        api.eventSources().catch(() => []),
        api.busEvents({ limit: 30 }).catch(() => []),
      ]);
      setWorkflows(wfs);
      setSources(srcs);
      setBusEvents(evs);
    } catch (err) {
      toast.error((err as Error).message || "Could not load workflows");
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => {
    void loadAll();
  }, [loadAll, me.principal_id]);
  const found = Boolean(focusWorkflowId) && workflows.some((w) => w.workflow_id === focusWorkflowId);
  const [tab, setTab] = useState<WorkflowsTab>("agents");
  useEffect(() => {
    if (!found || !focusWorkflowId) return;
    setTab("agents");
    document
      .querySelector(`[data-workflow-id="${CSS.escape(focusWorkflowId)}"]`)
      ?.scrollIntoView({ block: "center" });
  }, [found, focusWorkflowId]);
  const activeAgents = useMemo(() => workflows.filter((w) => w.scope !== "template"), [workflows]);
  const templates = useMemo(() => workflows.filter((w) => w.scope === "template"), [workflows]);
  const [inspectState, setInspectState] = useState<WorkflowStateEntry[]>([]);
  const [inspectWf, setInspectWf] = useState<WorkflowAgent | null>(null);
  const [inspectRuns, setInspectRuns] = useState<WorkflowRun[]>([]);
  const openInspect = async (wf: WorkflowAgent) => {
    setInspectWf(wf);
    setInspectRuns([]);
    setInspectState([]);
    try {
      const [runs, st] = await Promise.all([
        api.workflowRuns(wf.workflow_id, 20),
        api.workflowState(wf.workflow_id),
      ]);
      setInspectRuns(runs);
      setInspectState(st);
    } catch (err) {
      toast.error((err as Error).message || "Could not load workflow details");
    }
  };
  return {
    loading,
    sources,
    busEvents,
    loadAll,
    tab,
    setTab,
    activeAgents,
    templates,
    inspectState,
    inspectWf,
    setInspectWf,
    inspectRuns,
    openInspect,
  };
}

export function WorkflowsView({ me, spaces, focusWorkflowId, onOpenSpace }: WorkflowsViewProps) {
  const isPlatformAdmin = can(me, "automations.manage");
  const adminDivisions = useMemo(() => new Set(divisionsWith(me, "automations.manage")), [me]);
  const canManageAdmin = isPlatformAdmin || adminDivisions.size > 0;
  const spaceName = (id?: string | null) => spaces.find((s) => s.space_id === id)?.name || id || "";
  const [editing, setEditing] = useState<WorkflowAgent | null>(null);
  const [wfModalOpen, setWfModalOpen] = useState(false);
  const [wfForm, setWfForm] = useState(EMPTY_WORKFLOW);
  const openNewWorkflow = () => {
    if (editing) setWfForm(EMPTY_WORKFLOW);
    setEditing(null);
    setWfModalOpen(true);
  };
  const openEditWorkflow = (wf: WorkflowAgent) => {
    setWfForm(formOf(wf));
    setEditing(wf);
    setWfModalOpen(true);
  };
  const {
    defaultAdminDiv,
    srcForm,
    setSrcForm,
    srcModalOpen,
    setSrcModalOpen,
    openNewSourceModal,
    selectableSourceDivisions,
    selectableSourceSpaces,
    memberSpaces,
    divisionSpaces,
  } = useSourceForm(spaces, isPlatformAdmin, adminDivisions);
  const {
    loading,
    sources,
    busEvents,
    loadAll,
    tab,
    setTab,
    activeAgents,
    templates,
    inspectState,
    inspectWf,
    setInspectWf,
    inspectRuns,
    openInspect,
  } = useWorkflowData(me, focusWorkflowId);
  const {
    busyId,
    handleToggleEnabled,
    handleRunNow,
    handleDeleteWorkflow,
    handleInstantiate,
    wfSaving,
    handleSaveWorkflow,
    srcSaving,
    handleCreateSource,
    copyIngestUrl,
  } = useWorkflowActions({
    onOpenSpace,
    isPlatformAdmin,
    setWfModalOpen,
    wfForm,
    setWfForm,
    editing,
    defaultAdminDiv,
    srcForm,
    setSrcModalOpen,
    divisionSpaces,
    loadAll,
    setTab,
    inspectWf,
    setInspectWf,
  });
  return (
    <Page
      hub="workflows"
      testId="workflows-view"
      actions={
        <RefreshButton
          canManageAdmin={canManageAdmin}
          openNewWorkflow={openNewWorkflow}
          openNewSourceModal={openNewSourceModal}
          loading={loading}
          loadAll={loadAll}
          tab={tab}
        />
      }
    >
      <WorkflowSectionTabs
        sources={sources}
        tab={tab}
        setTab={setTab}
        activeAgents={activeAgents}
        templates={templates}
      />

      {tab === "agents" && (
        <WorkflowList
          spaces={spaces}
          focusWorkflowId={focusWorkflowId}
          openNewWorkflow={openNewWorkflow}
          openEditWorkflow={openEditWorkflow}
          activeAgents={activeAgents}
          openInspect={openInspect}
          busyId={busyId}
          handleToggleEnabled={handleToggleEnabled}
          handleRunNow={handleRunNow}
          handleDeleteWorkflow={handleDeleteWorkflow}
        />
      )}

      {tab === "templates" && (
        <WorkflowTemplateList
          openEditWorkflow={openEditWorkflow}
          templates={templates}
          busyId={busyId}
          handleInstantiate={handleInstantiate}
        />
      )}

      {tab === "events" && (
        <EventSourcesPanel
          canManageAdmin={canManageAdmin}
          sources={sources}
          busEvents={busEvents}
          loadAll={loadAll}
          copyIngestUrl={copyIngestUrl}
        />
      )}

      <WorkflowRunsModal
        spaces={spaces}
        onOpenSpace={onOpenSpace}
        inspectWf={inspectWf}
        setInspectWf={setInspectWf}
        inspectRuns={inspectRuns}
        inspectState={inspectState}
      />

      <WorkflowEditorModal
        canManageAdmin={canManageAdmin}
        spaceName={spaceName}
        wfModalOpen={wfModalOpen}
        setWfModalOpen={setWfModalOpen}
        wfForm={wfForm}
        setWfForm={setWfForm}
        editing={editing}
        memberSpaces={memberSpaces}
        divisionSpaces={divisionSpaces}
        wfSaving={wfSaving}
        handleSaveWorkflow={handleSaveWorkflow}
      />

      <NewSourceModal
        isPlatformAdmin={isPlatformAdmin}
        srcForm={srcForm}
        setSrcForm={setSrcForm}
        srcModalOpen={srcModalOpen}
        setSrcModalOpen={setSrcModalOpen}
        selectableSourceDivisions={selectableSourceDivisions}
        selectableSourceSpaces={selectableSourceSpaces}
        srcSaving={srcSaving}
        handleCreateSource={handleCreateSource}
      />
    </Page>
  );
}
