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
  X,
  Zap,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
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
import { confirmDialog } from "@/lib/confirm";
import { Badge, Button } from "../ui/primitives";

type WorkflowsViewProps = {
  me: Person;
  spaces: Space[];
};

type WorkflowsTab = "agents" | "templates" | "events";

const WRITE_POLICY_LABELS: Record<WorkflowAgent["write_policy"], string> = {
  read_only: "Read-only",
  propose_writes: "Read / Write (Approval-gated)",
  auto_internal: "Auto internal writes (Clean only)",
};

export function WorkflowsView({ me, spaces }: WorkflowsViewProps) {
  const isPlatformAdmin = Boolean(me.roles?.some((r) => r.role === "platform_admin"));
  const adminDivisions = useMemo(
    () =>
      new Set(
        (me.roles ?? [])
          .filter((r) => r.role === "division_admin")
          .map((r) => r.scope_id),
      ),
    [me.roles],
  );
  const canManageAdmin = isPlatformAdmin || adminDivisions.size > 0;

  const [tab, setTab] = useState<WorkflowsTab>("agents");
  const [workflows, setWorkflows] = useState<WorkflowAgent[]>([]);
  const [sources, setSources] = useState<EventSource[]>([]);
  const [busEvents, setBusEvents] = useState<BusEvent[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);

  // Inspect runs & state drawer
  const [inspectWf, setInspectWf] = useState<WorkflowAgent | null>(null);
  const [inspectRuns, setInspectRuns] = useState<WorkflowRun[]>([]);
  const [inspectState, setInspectState] = useState<WorkflowStateEntry[]>([]);

  // Create/Edit Workflow Modal
  const [wfModalOpen, setWfModalOpen] = useState(false);
  const [wfSaving, setWfSaving] = useState(false);
  const [wfForm, setWfForm] = useState({
    name: "",
    description: "",
    scope: "user" as "user" | "space" | "division" | "template",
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
  });

  // Create Event Source Modal
  const defaultAdminDiv = useMemo(() => [...adminDivisions][0] ?? "", [adminDivisions]);
  const [srcModalOpen, setSrcModalOpen] = useState(false);
  const [srcSaving, setSrcSaving] = useState(false);
  const [srcForm, setSrcForm] = useState({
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
  });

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
    return spaces.filter(
      (s) => !s.archived_at && s.kind !== "personal" && (!div || s.division_id === div),
    );
  }, [spaces, srcForm.division_id, isPlatformAdmin, defaultAdminDiv]);

  const memberSpaces = useMemo(
    () => spaces.filter((s) => s.member && !s.archived_at),
    [spaces],
  );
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

  const activeAgents = useMemo(() => workflows.filter((w) => w.scope !== "template"), [workflows]);
  const templates = useMemo(() => workflows.filter((w) => w.scope === "template"), [workflows]);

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
      await api.runWorkflow(wf.workflow_id);
      toast.success(`Started run for ${wf.name}`);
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

  const handleCreateWorkflow = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!wfForm.name.trim() || wfSaving) return;
    setWfSaving(true);
    try {
      const triggers: WorkflowTrigger[] = [];
      if (wfForm.cron_expr.trim()) {
        triggers.push({
          kind: "cron",
          cron_expr: wfForm.cron_expr.trim(),
          timezone: wfForm.timezone.trim() || "America/New_York",
        });
      }
      if (wfForm.event_pattern.trim()) {
        triggers.push({
          kind: "event",
          event_pattern: wfForm.event_pattern.trim(),
          source_filter: wfForm.source_filter.trim(),
          debounce_seconds: Math.max(0, Number(wfForm.debounce_seconds) || 0),
        });
      }
      const chosenDivSpace = divisionSpaces.find((s) => s.space_id === wfForm.space_id);
      await api.createWorkflow({
        name: wfForm.name.trim(),
        description: wfForm.description.trim(),
        scope: wfForm.scope,
        space_id:
          wfForm.scope === "template"
            ? undefined
            : wfForm.space_id || undefined,
        division_id:
          wfForm.scope === "division"
            ? (wfForm.division_id || chosenDivSpace?.division_id || undefined)
            : undefined,
        instructions: wfForm.instructions,
        write_policy: wfForm.write_policy,
        approver_mode:
          wfForm.scope === "division"
            ? (wfForm.approver_mode === "owner" ? "division_admin" : wfForm.approver_mode)
            : "owner",
        output_mode: wfForm.output_mode,
        triggers,
      });
      toast.success(`Created workflow agent "${wfForm.name.trim()}"`);
      setWfModalOpen(false);
      await loadAll();
    } catch (err) {
      toast.error((err as Error).message || "Could not create workflow agent");
    } finally {
      setWfSaving(false);
    }
  };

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
        ? (srcForm.division_id.trim() || null)
        : (srcForm.division_id.trim() || defaultAdminDiv || null);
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

  const copyIngestUrl = (sourceId: string) => {
    const url = `${window.location.origin}/api/events/ingest/${encodeURIComponent(sourceId)}`;
    void navigator.clipboard.writeText(url).then(
      () => toast.success("Copied webhook ingest URL"),
      () => toast.info(url),
    );
  };

  return (
    <div className="page-view" data-testid="workflows-view">
      <div className="page-inner" style={{ maxWidth: 960, display: "flex", flexDirection: "column", gap: 16 }}>
        <header style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: 12, flexWrap: "wrap" }}>
          <div>
            <h1 style={{ fontSize: 20, fontWeight: 650, letterSpacing: "-0.02em", margin: 0, display: "flex", alignItems: "center", gap: 8 }}>
              <Workflow size={19} /> Autonomous Workflows &amp; Event Bus
            </h1>
            <p className="lbl" style={{ margin: "4px 0 0" }}>
              Persistent user-level, room-level, and division-level read/write agents triggered by schedules or any external/internal event.
            </p>
          </div>
          <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
            <Button variant="outline" size="sm" disabled={loading} onClick={() => void loadAll()}>
              <RefreshCw size={12} className={loading ? "animate-spin" : undefined} /> Refresh
            </Button>
            {tab === "events" && canManageAdmin ? (
              <Button variant="accent" size="sm" onClick={openNewSourceModal}>
                <Plus size={13} /> New Event Source
              </Button>
            ) : (
              <Button variant="accent" size="sm" onClick={() => setWfModalOpen(true)}>
                <Plus size={13} /> New Workflow Agent
              </Button>
            )}
          </div>
        </header>

        {/* Navigation tabs */}
        <div
          role="tablist"
          aria-label="Workflow sections"
          style={{ display: "flex", gap: 6, flexWrap: "wrap", borderBottom: "1px solid var(--line)", paddingBottom: 8 }}
        >
          {(
            [
              { value: "agents" as const, label: "Workflow Agents", icon: <Workflow size={13} />, count: activeAgents.length },
              { value: "templates" as const, label: "Templates", icon: <Sparkles size={13} />, count: templates.length },
              { value: "events" as const, label: "Event Sources & Bus", icon: <Webhook size={13} />, count: sources.length },
            ]
          ).map((item) => (
            <Button
              key={item.value}
              role="tab"
              aria-selected={tab === item.value}
              size="sm"
              variant={tab === item.value ? "accent" : "outline"}
              onClick={() => setTab(item.value)}
            >
              {item.icon} {item.label} <span className="lbl" style={{ opacity: 0.8 }}>({item.count})</span>
            </Button>
          ))}
        </div>

        {/* Tab 1: Active Workflow Agents */}
        {tab === "agents" && (
          <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
            {activeAgents.length === 0 ? (
              <div className="policy-card" style={{ textAlign: "center", padding: "32px 20px" }}>
                <div style={{ fontWeight: 600, fontSize: 14, marginBottom: 6 }}>
                  No autonomous workflow agents yet
                </div>
                <p className="lbl" style={{ margin: "0 auto 14px", maxWidth: 460 }}>
                  Create a personal Keep Warm agent, a Competitor Watch digest agent, or a division-level event-driven workflow that reacts to webhooks and uploaded files.
                </p>
                <Button variant="accent" size="sm" onClick={() => setWfModalOpen(true)}>
                  <Plus size={13} /> Create your first workflow agent
                </Button>
              </div>
            ) : (
              activeAgents.map((wf) => {
                const sp = spaces.find((s) => s.space_id === wf.space_id);
                return (
                  <div key={wf.workflow_id} className="policy-card" style={{ gap: 10 }}>
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 12, flexWrap: "wrap" }}>
                      <div>
                        <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                          <strong style={{ fontSize: 15 }}>{wf.name}</strong>
                          <Badge variant={wf.enabled ? "success" : "default"}>
                            {wf.enabled ? "Active" : "Paused"}
                          </Badge>
                          <Badge variant="default">
                            {wf.scope === "user"
                              ? "Personal"
                              : wf.scope === "space"
                                ? "Room"
                                : "Division"}
                          </Badge>
                          <Badge variant="default">
                            <Shield size={10} style={{ marginRight: 3 }} />
                            {WRITE_POLICY_LABELS[wf.write_policy]}
                          </Badge>
                          <Badge variant="default">Output: {wf.output_mode}</Badge>
                        </div>
                        {wf.description && (
                          <div className="lbl" style={{ marginTop: 4 }}>{wf.description}</div>
                        )}
                        <div className="lbl" style={{ marginTop: 4, fontSize: 12 }}>
                          Target: <strong>{sp?.name || wf.space_id || "Personal"}</strong> · Runs as{" "}
                          <code>{wf.run_as === "space_service" ? "division service (human-approved writes)" : wf.owner_principal_id}</code>
                        </div>
                      </div>
                      <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                        <Button
                          size="sm"
                          variant="accent"
                          disabled={busyId === wf.workflow_id}
                          onClick={() => void handleRunNow(wf)}
                        >
                          <Play size={12} /> Run now
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => void openInspect(wf)}
                        >
                          <Activity size={12} /> Runs &amp; Memory
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={busyId === wf.workflow_id}
                          onClick={() => void handleToggleEnabled(wf)}
                        >
                          {wf.enabled ? "Pause" : "Resume"}
                        </Button>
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
              })
            )}
          </div>
        )}

        {/* Tab 2: Reusable Templates */}
        {tab === "templates" && (
          <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
            {templates.length === 0 ? (
              <div className="policy-card">
                <span className="lbl">
                  No workflow templates published yet. Admins can create reusable templates via &ldquo;New Workflow Agent&rdquo; with scope set to Template.
                </span>
              </div>
            ) : (
              templates.map((tpl) => (
                <div key={tpl.workflow_id} className="policy-card" style={{ gap: 8 }}>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
                    <div>
                      <strong style={{ fontSize: 15 }}>{tpl.name}</strong>
                      {tpl.description && <div className="lbl">{tpl.description}</div>}
                    </div>
                    <div style={{ display: "flex", gap: 8 }}>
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
        )}

        {/* Tab 3: Source-Agnostic Event Sources & Bus Stream */}
        {tab === "events" && (
          <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
            <section className="policy-card" style={{ gap: 10 }}>
              <div className="admin-section-head">
                <h2 className="admin-section-title">
                  <Webhook size={15} /> Webhook &amp; Event Sources
                </h2>
              </div>
              {sources.length === 0 ? (
                <div className="lbl">
                  No external webhook sources configured yet. Any system (Outlook, DealCloud, DocuSign, Datasite VDR, RSS/News, Custom HTTP) can post signed JSON to Conclave.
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
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                      <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                        <strong>{src.display_name}</strong>
                        <code style={{ fontSize: 12 }}>{src.source_id}</code>
                        <Badge variant={src.has_secret ? "success" : "warning"}>
                          {src.auth_mode} · {src.has_secret ? `secret ${src.secret_hint || "set"}` : "secret missing"}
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
                      POST <code>{window.location.origin}/api/events/ingest/{src.source_id}</code> · Header:{" "}
                      <code>{src.signature_header}</code>
                    </div>
                  </div>
                ))
              )}
            </section>

            <section className="policy-card" style={{ gap: 8 }}>
              <div className="admin-section-head">
                <h2 className="admin-section-title">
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
        )}
      </div>

      {/* Runs & Persistent Memory Modal */}
      {inspectWf && (
        <div className="overlay" role="dialog" aria-modal="true" onClick={() => setInspectWf(null)}>
          <div className="admin-modal" style={{ maxWidth: 680 }} onClick={(e) => e.stopPropagation()}>
            <div className="admin-modal-head">
              <h2>{inspectWf.name} · Runs &amp; Persistent Memory</h2>
              <Button size="icon" variant="ghost" onClick={() => setInspectWf(null)}>
                <X size={15} />
              </Button>
            </div>
            <div className="admin-modal-body" style={{ display: "flex", flexDirection: "column", gap: 14 }}>
              <div>
                <h3 style={{ fontSize: 13.5, fontWeight: 650, margin: "0 0 8px", display: "flex", alignItems: "center", gap: 6 }}>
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
                <h3 style={{ fontSize: 13.5, fontWeight: 650, margin: "0 0 8px", display: "flex", alignItems: "center", gap: 6 }}>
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
                            <Badge variant={r.status === "done" ? "success" : r.status === "failed" ? "warning" : "default"}>
                              {r.status}
                            </Badge>{" "}
                            <span className="lbl">{r.trigger_kind}</span>
                          </span>
                          <span className="lbl">{new Date(r.started_at).toLocaleString()}</span>
                        </div>
                        {r.summary && <div style={{ marginTop: 4 }}>{r.summary}</div>}
                        {r.error && <div className="lbl" style={{ marginTop: 4, color: "var(--danger)" }}>{r.error}</div>}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
            <div className="admin-modal-foot">
              <Button variant="outline" onClick={() => setInspectWf(null)}>
                Close
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* Create Workflow Agent Modal */}
      {wfModalOpen && (
        <div className="overlay" role="dialog" aria-modal="true" onClick={() => setWfModalOpen(false)}>
          <div className="admin-modal" style={{ maxWidth: 640 }} onClick={(e) => e.stopPropagation()}>
            <div className="admin-modal-head">
              <h2>New Autonomous Workflow Agent</h2>
              <Button size="icon" variant="ghost" onClick={() => setWfModalOpen(false)}>
                <X size={15} />
              </Button>
            </div>
            <form id="wf-create-form" className="admin-modal-body" onSubmit={(e) => void handleCreateWorkflow(e)}>
              <div className="form-row-2">
                <label className="form-field">
                  <span className="lbl">Agent name *</span>
                  <input
                    required
                    value={wfForm.name}
                    onChange={(e) => setWfForm((f) => ({ ...f, name: e.target.value }))}
                    placeholder="e.g. Keep Warm Agent, Competitor Watch"
                  />
                </label>
                <label className="form-field">
                  <span className="lbl">Scope</span>
                  <select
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
                    <option value="user">Personal (runs as you in your Personal space)</option>
                    <option value="space">Room (runs as you in a room you belong to)</option>
                    {canManageAdmin && (
                      <option value="division">Division (shared service agent with human-approved writes)</option>
                    )}
                    {canManageAdmin && <option value="template">Reusable Template</option>}
                  </select>
                </label>
              </div>

              {wfForm.scope === "space" && (
                <label className="form-field">
                  <span className="lbl">Target Room *</span>
                  <select
                    required
                    value={wfForm.space_id}
                    onChange={(e) => setWfForm((f) => ({ ...f, space_id: e.target.value }))}
                  >
                    <option value="">Select a room…</option>
                    {memberSpaces.map((s) => (
                      <option key={s.space_id} value={s.space_id}>
                        {s.name} ({s.kind})
                      </option>
                    ))}
                  </select>
                </label>
              )}

              {wfForm.scope === "division" && (
                <label className="form-field">
                  <span className="lbl">Target Division Room *</span>
                  <select
                    required
                    value={wfForm.space_id}
                    onChange={(e) => setWfForm((f) => ({ ...f, space_id: e.target.value }))}
                  >
                    <option value="">Select a division room…</option>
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
                  placeholder="Short summary of what this agent automates"
                />
              </label>

              <label className="form-field">
                <span className="lbl">Workflow Instructions</span>
                <textarea
                  rows={4}
                  value={wfForm.instructions}
                  onChange={(e) => setWfForm((f) => ({ ...f, instructions: e.target.value }))}
                  placeholder="Describe what to monitor, check, draft, or update across runs..."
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

              <div className="form-row-2">
                <label className="form-field">
                  <span className="lbl">Write policy</span>
                  <select
                    value={wfForm.write_policy}
                    onChange={(e) =>
                      setWfForm((f) => ({ ...f, write_policy: e.target.value as WorkflowAgent["write_policy"] }))
                    }
                  >
                    <option value="propose_writes">Read / Write (Human approval cards for external writes)</option>
                    <option value="read_only">Read-only (no writes allowed)</option>
                    <option value="auto_internal">Auto internal writes (clean internal broker_jwt only)</option>
                  </select>
                </label>
                <label className="form-field">
                  <span className="lbl">Output destination</span>
                  <select
                    value={wfForm.output_mode}
                    onChange={(e) =>
                      setWfForm((f) => ({ ...f, output_mode: e.target.value as WorkflowAgent["output_mode"] }))
                    }
                  >
                    <option value="room">Post in target room</option>
                    <option value="digest">Daily Digest feed (quiet)</option>
                    <option value="inbox">Inbox notification (quiet)</option>
                  </select>
                </label>
              </div>

              {wfForm.scope === "division" && (
                <label className="form-field">
                  <span className="lbl">Who approves proposed writes?</span>
                  <select
                    value={wfForm.approver_mode}
                    onChange={(e) =>
                      setWfForm((f) => ({ ...f, approver_mode: e.target.value as WorkflowAgent["approver_mode"] }))
                    }
                  >
                    <option value="division_admin">Division Admin (with action permission)</option>
                    <option value="space_member">Any active member of this room (with action permission)</option>
                  </select>
                </label>
              )}

              <div className="form-row-2">
                <label className="form-field">
                  <span className="lbl">Schedule (5-field cron, optional)</span>
                  <input
                    value={wfForm.cron_expr}
                    onChange={(e) => setWfForm((f) => ({ ...f, cron_expr: e.target.value }))}
                    placeholder="0 8 * * 1-5"
                  />
                </label>
                <label className="form-field">
                  <span className="lbl">Event trigger pattern (optional)</span>
                  <input
                    value={wfForm.event_pattern}
                    onChange={(e) => setWfForm((f) => ({ ...f, event_pattern: e.target.value }))}
                    placeholder="room.file_uploaded, engagement_letter.*"
                  />
                </label>
              </div>

              {wfForm.event_pattern.trim() && (
                <div className="form-row-2">
                  <label className="form-field">
                    <span className="lbl">Filter by source_id (optional)</span>
                    <input
                      value={wfForm.source_filter}
                      onChange={(e) => setWfForm((f) => ({ ...f, source_filter: e.target.value }))}
                      placeholder="internal or docusign_deals"
                    />
                  </label>
                  <label className="form-field">
                    <span className="lbl">Debounce batch window (seconds)</span>
                    <input
                      type="number"
                      min={0}
                      max={3600}
                      value={wfForm.debounce_seconds}
                      onChange={(e) => setWfForm((f) => ({ ...f, debounce_seconds: Number(e.target.value) || 0 }))}
                    />
                  </label>
                </div>
              )}
            </form>
            <div className="admin-modal-foot">
              <Button variant="outline" onClick={() => setWfModalOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" form="wf-create-form" variant="accent" disabled={wfSaving}>
                {wfSaving ? "Creating…" : "Create Workflow Agent"}
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* Create Event Source Modal */}
      {srcModalOpen && (
        <div className="overlay" role="dialog" aria-modal="true" onClick={() => setSrcModalOpen(false)}>
          <div className="admin-modal" style={{ maxWidth: 620 }} onClick={(e) => e.stopPropagation()}>
            <div className="admin-modal-head">
              <h2>Register Webhook Event Source</h2>
              <Button size="icon" variant="ghost" onClick={() => setSrcModalOpen(false)}>
                <X size={15} />
              </Button>
            </div>
            <form id="src-create-form" className="admin-modal-body" onSubmit={(e) => void handleCreateSource(e)}>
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

              <label className="form-field">
                <span className="lbl">Timestamp Header (optional, replay window)</span>
                <input
                  value={srcForm.timestamp_header}
                  onChange={(e) => setSrcForm((f) => ({ ...f, timestamp_header: e.target.value }))}
                  placeholder="e.g. X-Conclave-Timestamp"
                />
              </label>

              <div className="form-row-2">
                <label className="form-field">
                  <span className="lbl">Division Scope</span>
                  <select
                    value={srcForm.division_id}
                    onChange={(e) =>
                      setSrcForm((f) => ({ ...f, division_id: e.target.value, allowed_spaces: [] }))
                    }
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
                      <span className="lbl" style={{ fontSize: 11.5 }}>All rooms in selected division</span>
                    ) : (
                      selectableSourceSpaces.map((sp) => (
                        <label key={sp.space_id} style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 12 }}>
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
            </form>
            <div className="admin-modal-foot">
              <Button variant="outline" onClick={() => setSrcModalOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" form="src-create-form" variant="accent" disabled={srcSaving}>
                {srcSaving ? "Saving…" : "Save Event Source"}
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
