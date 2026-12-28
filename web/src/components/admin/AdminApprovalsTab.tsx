import { AlertTriangle, Copy, FlaskConical, Plus, ShieldCheck, Trash2 } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";

import { api, type ApprovalPolicy, type ApprovalRole, type Division, type PlatformConfig, type Space } from "@/lib/api";
import { cn, humanToolName, stageWords } from "@/lib/utils";
import { Menu, MenuItem } from "../ui/Menu";
import { Modal } from "../ui/Modal";
import { Badge, Button } from "../ui/primitives";
import {
  AdminAlertBanner, AdminCard, AdminCardHeader, AdminEmptyState, AdminField, AdminFieldset,
  AdminFilterBar, AdminMetaGrid, AdminMetaItem, AdminShowMore, AdminToggle, AdminToggleChip, ConfirmDeleteAction,
} from "./AdminPrimitives";

type StageDraft = ApprovalPolicy["stages"][number];
type PolicyFormState = {
  policy_id?: string;
  name: string;
  description: string;
  owner_tier: "platform" | "compliance" | "division";
  division_id: string;
  space_kind: "" | "personal" | "private" | "division";
  space_id: string;
  tool_pattern: string;
  require_when_untrusted_only: boolean;
  label_groups: string;
  arg_rules_json: string;
  ttl_minutes: string;
  stages: StageDraft[];
  enabled: boolean;
};

const TOOL_PRESETS = ["actions.email_send", "actions.*", "store1.export", "docs.export", "sandbox.export", "sandbox.exec",
  "conclave.start_session", "conclave.copy_to_room", "conclave.create_grid", "conclave.post_to_room"];
const PAGE_SIZE = 30;
const STAGE_NUM_CLS = "inline-flex h-[15px] w-[15px] items-center justify-center rounded-full bg-[var(--primary)] text-[10px] font-bold text-[var(--primary-foreground)]";

type AdminApprovalsTabProps = {
  policies: ApprovalPolicy[];
  divisions: Division[];
  spaces: Space[];
  platform?: PlatformConfig;
  isPlatform: boolean;
  isCompliance: boolean;
  adminDivisions: string[];
  onChanged: () => void;
};

const canManagePolicy = (p: ApprovalPolicy, isPlatform: boolean, isCompliance: boolean, adminDivisions: string[]) =>
  p.owner_tier === "platform" ? isPlatform : p.owner_tier === "compliance" ? isCompliance : isCompliance || Boolean(p.division_id && adminDivisions.includes(p.division_id));

function formatArgRulesBadges(rules?: Record<string, unknown>): string[] {
  if (!rules || typeof rules !== "object") return [];
  return Object.entries(rules).flatMap(([k, v]) => {
    if (k === "min_recipients") return [`Recipients ≥ ${v}`];
    if (k === "max_recipients") return [`Recipients ≤ ${v}`];
    if (k === "external_only" || k === "external_recipient_only") return v ? ["External recipients"] : [];
    if (k === "min_amount") return [`Amount ≥ ${v}`];
    return [`${k}: ${typeof v === "object" ? JSON.stringify(v) : String(v)}`];
  });
}

function duration(minutes: number): string {
  const [n, unit] = minutes % 1440 === 0 ? [minutes / 1440, "day"] : minutes % 60 === 0 ? [minutes / 60, "hour"] : [minutes, "minute"];
  return `${n} ${unit}${n === 1 ? "" : "s"}`;
}

export function AdminApprovalsTab({
  policies, divisions, spaces, platform, isPlatform, isCompliance, adminDivisions, onChanged,
}: AdminApprovalsTabProps) {
  const [statusFilter, setStatusFilter] = useState<"active" | "paused" | "all">("active");
  const [tierFilter, setTierFilter] = useState<"all" | "platform" | "compliance" | "division">("all");
  const [divFilter, setDivFilter] = useState("all");
  const [search, setSearch] = useState("");
  const [visibleLimit, setVisibleLimit] = useState(PAGE_SIZE);
  const [notice, setNotice] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<ApprovalPolicy | null>(null);
  const [saving, setSaving] = useState(false);

  const defaultTier: PolicyFormState["owner_tier"] = isPlatform ? "platform" : isCompliance ? "compliance" : "division";
  const [form, setForm] = useState<PolicyFormState>({
    name: "", description: "", owner_tier: defaultTier, division_id: adminDivisions[0] ?? "",
    space_kind: "", space_id: "", tool_pattern: "actions.email_send", require_when_untrusted_only: false,
    label_groups: "", arg_rules_json: "{}", ttl_minutes: "", stages: [{ role: "requester" }], enabled: true,
  });

  const [simOpen, setSimOpen] = useState(false);
  const [sim, setSim] = useState({
    tool: "actions.email_send", spaceKind: "private" as "personal" | "private" | "division",
    division: "", untrusted: false, labels: "", argsJson: "{}",
  });
  const [simRunning, setSimRunning] = useState(false);
  const [simResult, setSimResult] = useState<{
    required: boolean;
    matched_policies: { policy_id: string; name: string; owner_tier: string }[];
    stages: { role: string; division_id?: string; role_id?: string }[];
  } | null>(null);
  const [roles, setRoles] = useState<ApprovalRole[] | null>(null);
  const nameOfRole = (id?: string) => roles?.find((r) => r.role_id === id)?.name ?? id;
  useEffect(() => {
    api.approvalRoles().then(setRoles).catch(() => setRoles([]));
  }, []);

  useEffect(() => setVisibleLimit(PAGE_SIZE), [statusFilter, tierFilter, divFilter, search]);

  const counts = useMemo(() => {
    let active = 0, paused = 0;
    for (const p of policies) p.enabled ? active++ : paused++;
    return { active, paused, all: policies.length };
  }, [policies]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return policies.filter((p) => {
      if (statusFilter === "active" && !p.enabled) return false;
      if (statusFilter === "paused" && p.enabled) return false;
      if (tierFilter !== "all" && p.owner_tier !== tierFilter) return false;
      if (divFilter !== "all" && (divFilter === "__firmwide__" ? Boolean(p.division_id) : p.division_id !== divFilter)) return false;
      return !q || [p.name, p.description, p.tool_pattern, p.division_id ?? ""].some((s) => s.toLowerCase().includes(q));
    });
  }, [policies, statusFilter, tierFilter, divFilter, search]);

  const shown = filtered.slice(0, visibleLimit);

  const openCreate = () => {
    setEditing(null);
    const divId = adminDivisions[0] ?? divisions[0]?.division_id ?? "";
    setForm({
      name: "", description: "", owner_tier: defaultTier, division_id: defaultTier === "division" ? divId : "",
      space_kind: "", space_id: "", tool_pattern: "actions.email_send", require_when_untrusted_only: false,
      label_groups: "", arg_rules_json: "{}", ttl_minutes: "", enabled: true,
      stages: [{
        role: defaultTier === "compliance" ? "compliance" : defaultTier === "division" ? "division_admin" : "requester",
        ...(defaultTier === "division" && divId ? { division_id: divId } : {}),
      }],
    });
    setModalOpen(true);
  };

  const openEdit = (p: ApprovalPolicy, duplicate = false) => {
    setEditing(duplicate ? null : p);
    const manageableTier = duplicate && !isPlatform && p.owner_tier === "platform" ? defaultTier : p.owner_tier;
    setForm({
      policy_id: duplicate ? undefined : p.policy_id,
      name: duplicate ? `${p.name} (copy)` : p.name,
      description: p.description || "",
      owner_tier: manageableTier,
      division_id: p.division_id ?? (manageableTier === "division" ? (adminDivisions[0] ?? "") : ""),
      space_kind: p.space_kind ?? "",
      space_id: p.space_id ?? "",
      tool_pattern: p.tool_pattern,
      require_when_untrusted_only: Boolean(p.require_when_untrusted_only),
      label_groups: (p.label_groups ?? []).join(", "),
      arg_rules_json: JSON.stringify(p.arg_rules ?? {}, null, 2),
      ttl_minutes: p.ttl_minutes ? String(p.ttl_minutes) : "",
      stages: (p.stages?.length ? p.stages : [{ role: "requester" as const }]).map((s): StageDraft => ({
        role: s.role,
        ...(s.division_id ? { division_id: s.division_id } : {}),
        ...(s.role_id ? { role_id: s.role_id } : {}),
      })),
      enabled: p.enabled,
    });
    setModalOpen(true);
  };

  const openSimulatorFor = (p?: ApprovalPolicy) => {
    setSimResult(null);
    if (p) {
      setSim((s) => ({
        ...s, tool: p.tool_pattern.replace("*", "email_send"), spaceKind: p.space_kind || "private",
        division: p.division_id || "", untrusted: Boolean(p.require_when_untrusted_only),
        labels: (p.label_groups ?? []).join(", "),
      }));
    }
    setSimOpen(true);
  };

  const savePolicy = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.name.trim() || !form.tool_pattern.trim() || saving) return;
    if (form.stages.some((s) => s.role === "access_role" && !s.role_id)) return void toast.error("Choose which role has to approve");
    let parsedArgRules: Record<string, unknown> = {};
    try { parsedArgRules = form.arg_rules_json.trim() ? JSON.parse(form.arg_rules_json) : {}; }
    catch { return void toast.error("Argument rules must be valid JSON"); }
    setSaving(true);
    try {
      const parsedTtl = form.ttl_minutes.trim() ? Number(form.ttl_minutes.trim()) : null;
      await api.saveApprovalPolicy({
        ...(form.policy_id ? { policy_id: form.policy_id } : {}),
        name: form.name.trim(), description: form.description.trim(), owner_tier: form.owner_tier,
        division_id: form.division_id || null, space_kind: form.space_kind || null, space_id: form.space_id || null,
        tool_pattern: form.tool_pattern.trim(), require_when_untrusted_only: form.require_when_untrusted_only,
        label_groups: form.label_groups.split(",").map((s) => s.trim()).filter(Boolean),
        arg_rules: parsedArgRules,
        ...(parsedTtl && Number.isFinite(parsedTtl) && parsedTtl > 0 ? { ttl_minutes: Math.round(parsedTtl) } : {}),
        stages: form.stages.map((st) => ({
          role: st.role,
          ...((st.role === "division_admin" || st.role === "access_role") && st.division_id ? { division_id: st.division_id } : {}),
          ...(st.role === "access_role" ? { role_id: st.role_id } : {}),
        })),
        enabled: form.enabled,
      });
      const msg = `Approval rule saved (${form.name.trim()})`;
      setNotice(msg); toast.success(msg); setModalOpen(false); onChanged();
    } catch (err) { toast.error((err as Error).message || "Could not save approval rule"); }
    finally { setSaving(false); }
  };

  const toggleEnabled = async (p: ApprovalPolicy) => {
    setBusyId(p.policy_id);
    try {
      await api.toggleApprovalPolicy(p.policy_id, !p.enabled);
      const msg = p.enabled ? `Paused "${p.name}"` : `Enabled "${p.name}"`;
      setNotice(msg); toast.success(msg); onChanged();
    } catch (err) { toast.error((err as Error).message || "Could not update policy"); }
    finally { setBusyId(null); }
  };

  const deletePolicy = async (p: ApprovalPolicy) => {
    setBusyId(p.policy_id);
    try { await api.deleteApprovalPolicy(p.policy_id); toast.success(`Deleted "${p.name}"`); onChanged(); }
    catch (err) { toast.error((err as Error).message || "Could not delete policy"); }
    finally { setBusyId(null); }
  };

  const runSimulation = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!sim.tool.trim() || simRunning) return;
    let parsedArgs: Record<string, unknown> = {};
    try { parsedArgs = sim.argsJson.trim() ? JSON.parse(sim.argsJson) : {}; }
    catch { return void toast.error("Tool arguments must be valid JSON"); }
    setSimRunning(true);
    try {
      setSimResult(await api.simulateApproval({
        tool: sim.tool.trim(), space_kind: sim.spaceKind, division_id: sim.division || null, untrusted: sim.untrusted,
        label_groups: sim.labels.split(",").map((s) => s.trim()).filter(Boolean), args: parsedArgs,
      }));
    } catch (err) { toast.error((err as Error).message || "Simulation failed"); }
    finally { setSimRunning(false); }
  };

  const simKillSwitchWarning = useMemo(() => {
    if (!platform || !sim.tool.trim()) return null;
    const tool = sim.tool.trim();
    const srv = tool.split(".")[0] ?? "";
    if (platform.actions_frozen && srv === "actions") return "Platform kill-switch active: ALL actions.* tools are currently frozen before approval rules even run.";
    if ((platform.disabled_servers ?? []).includes(srv)) return `Server "${srv}" is currently disabled at the Platform layer.`;
    for (const pat of platform.disabled_tools ?? []) {
      const re = new RegExp(`^${pat.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*")}$`);
      if (re.test(tool)) return `Tool "${tool}" matches blocked Platform pattern "${pat}".`;
    }
    return null;
  }, [platform, sim.tool]);

  /** How many people hold a step's role where the rule applies. Unknown until the roles are loaded. */
  const heldBy = (st: StageDraft): number | undefined => {
    const holders = roles?.find((r) => r.role_id === st.role_id)?.holders;
    if (!holders) return undefined;
    const division = st.division_id || form.division_id;
    if (!division) return Object.values(holders).reduce((a, b) => a + b, 0);
    return (holders["*"] ?? 0) + (holders[division] ?? 0);
  };

  const plainEnglishPreview = useMemo(() => {
    const scopeText = form.space_id ? `in space ${form.space_id}` : form.division_id ? `in division ${form.division_id}` : "firmwide";
    const kindText = form.space_kind ? ` (${form.space_kind} spaces only)` : "";
    const triggerText = form.require_when_untrusted_only ? "when agent context contains untrusted / external data" : "on every call";
    const stageText = form.stages.map((s, i) => `${i + 1}. ${stageWords(s, nameOfRole(s.role_id))}`).join(" → ");
    return `Whenever an agent invokes ${form.tool_pattern || "<tool>"} ${scopeText}${kindText} ${triggerText}, require sign-off by: ${stageText || "none"}.`;
  }, [form, roles]);

  return (
    <div data-testid="conclave-admin-approvals-tab" className="flex flex-col gap-3">
      {notice && <AdminAlertBanner tone="success" onDismiss={() => setNotice(null)}>{notice}</AdminAlertBanner>}

      <AdminFilterBar
        status={statusFilter}
        onStatusChange={setStatusFilter}
        statusLabel="Filter approval rules by status"
        statusTabs={[
          { id: "active", label: "Active", count: counts.active },
          { id: "paused", label: "Paused", count: counts.paused },
          { id: "all", label: "All", count: counts.all },
        ]}
        search={search}
        onSearchChange={setSearch}
        searchPlaceholder="Search rules"
        searchAriaLabel="Search approval policies"
        filters={
          <>
            <select className="admin-select-compact" aria-label="Filter by policy tier" value={tierFilter} onChange={(e) => setTierFilter(e.target.value as typeof tierFilter)}>
              <option value="all">All tiers</option>
              <option value="platform">Platform</option>
              <option value="compliance">Compliance</option>
              <option value="division">Division</option>
            </select>
            <select className="admin-select-compact" aria-label="Filter by division" value={divFilter} onChange={(e) => setDivFilter(e.target.value)}>
              <option value="all">All divisions</option>
              <option value="__firmwide__">Firmwide only</option>
              {divisions.map((d) => <option key={d.division_id} value={d.division_id}>{d.display_name}</option>)}
            </select>
          </>
        }
        actions={
          <>
            <Button size="sm" variant="outline" onClick={() => openSimulatorFor()}>Test policy</Button>
            {(isPlatform || isCompliance || adminDivisions.length > 0) && (
              <Button size="sm" variant="accent" onClick={openCreate}><Plus size={13} /> New approval rule</Button>
            )}
          </>
        }
      />

      {shown.length === 0 ? (
        <AdminEmptyState
          icon={<ShieldCheck size={22} />}
          title={statusFilter === "active" && counts.active === 0 ? "No active approval rules" : "No rules match these filters"}
          description={
            statusFilter === "active" && counts.paused > 0
              ? `${counts.paused} paused rule(s) are hidden. Switch to Paused or All to inspect them.`
              : "Adjust your search/tier filters or create a new approval rule."
          }
        />
      ) : (
        <div className="flex flex-col gap-2.5">
          {shown.map((p) => {
            const manageable = canManagePolicy(p, isPlatform, isCompliance, adminDivisions);
            const isBusy = busyId === p.policy_id;
            const argBadges = formatArgRulesBadges(p.arg_rules);
            return (
              <AdminCard key={p.policy_id} paused={!p.enabled}>
                <AdminCardHeader
                  title={p.name}
                  badges={
                    <>
                      <span className={cn("state lbl", p.enabled && "is-ok")}>{p.enabled ? "Active" : "Paused"}</span>
                      <span className="lbl">
                        {[`${p.owner_tier[0]!.toUpperCase()}${p.owner_tier.slice(1)} rule`, p.division_id, p.space_kind && `${p.space_kind} spaces only`].filter(Boolean).join(" · ")}
                      </span>
                    </>
                  }
                  subtitle={p.description || undefined}
                  actions={
                    <>
                      <Button size="sm" variant="ghost" title="Test this rule in the policy simulator" onClick={() => openSimulatorFor(p)}>Test</Button>
                      {manageable && (
                        <>
                          <Button size="sm" variant="ghost" disabled={isBusy} onClick={() => void toggleEnabled(p)}>{p.enabled ? "Pause" : "Enable"}</Button>
                          <Button size="sm" variant="ghost" onClick={() => openEdit(p, false)}>Edit</Button>
                          <ConfirmDeleteAction
                            busy={isBusy}
                            onConfirm={() => deletePolicy(p)}
                            renderIdle={(arm) => (
                              <Menu label={`More for ${p.name}`} align="end">
                                <MenuItem icon={<Copy size={14} />} onClick={() => openEdit(p, true)}>Duplicate</MenuItem>
                                <MenuItem icon={<Trash2 size={14} />} aria-label={`Delete ${p.name}`} onClick={arm}>Delete</MenuItem>
                              </Menu>
                            )}
                          />
                        </>
                      )}
                    </>
                  }
                />
                <AdminMetaGrid>
                  <AdminMetaItem label="Tool"><span title={p.tool_pattern}>{humanToolName(p.tool_pattern)}</span></AdminMetaItem>
                  <AdminMetaItem label="When"><span>{p.require_when_untrusted_only ? "Only after reading untrusted content" : "Always"}</span></AdminMetaItem>
                  {p.ttl_minutes ? <AdminMetaItem label="Expires after"><span>{duration(p.ttl_minutes)}</span></AdminMetaItem> : null}
                  {(p.label_groups?.length ?? 0) > 0 && <AdminMetaItem label="Labels"><span>{p.label_groups.join(", ")}</span></AdminMetaItem>}
                  {argBadges.length > 0 && (
                    <AdminMetaItem label="Limits">
                      {argBadges.map((b, i) => <Badge key={i} variant="secondary">{b}</Badge>)}
                    </AdminMetaItem>
                  )}
                  <AdminMetaItem label="Approved by">
                    <span>{p.stages.map((st) => stageWords(st, nameOfRole(st.role_id))).join(", then ")}</span>
                  </AdminMetaItem>
                </AdminMetaGrid>
              </AdminCard>
            );
          })}
          <AdminShowMore remaining={filtered.length - visibleLimit} onMore={() => setVisibleLimit((n) => n + PAGE_SIZE)} />
        </div>
      )}

      <details className="page-more">
        <summary>How rules are applied</summary>
        <ol>
          <li>Anything the platform team froze or blocked is refused straight away.</li>
          <li>The division and the people in the space limit what an agent can see and use.</li>
          <li>Every active rule that matches adds its approvals, in order. Paused rules are skipped.</li>
          <li>Files leaving Conclave are checked for blocked content and written to the audit log.</li>
        </ol>
      </details>

      <Modal
        open={modalOpen}
        onOpenChange={setModalOpen}
        portal={false}
        className="admin-modal"
        title={editing ? `Edit rule · ${editing.name}` : "New Approval Rule"}
        ariaLabel="Approval rule editor"
        formId="policy-editor-form"
        onSubmit={(e) => void savePolicy(e)}
        footer={
          <>
            <Button variant="outline" onClick={() => setModalOpen(false)}>Cancel</Button>
            <Button type="submit" variant="accent" disabled={saving}>{saving ? "Saving…" : editing ? "Save changes" : "Save approval rule"}</Button>
          </>
        }
      >
        <AdminAlertBanner tone="info" className="text-[12.5px] leading-relaxed">
          <strong>Plain-English preview:</strong> {plainEnglishPreview}
        </AdminAlertBanner>
        <div className="form-row-2">
          <AdminField label="Rule name *">
            <input required value={form.name} onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))} placeholder="e.g. Dual-approve external email sends" />
          </AdminField>
          <AdminField label="Owner tier">
            <select
              value={form.owner_tier}
              onChange={(e) => {
                const nextTier = e.target.value as PolicyFormState["owner_tier"];
                setForm((f) => ({
                  ...f,
                  owner_tier: nextTier,
                  division_id: nextTier === "division" ? f.division_id || adminDivisions[0] || divisions[0]?.division_id || "" : f.division_id,
                  // A division's rule asks its own division, so where the role is held can't be chosen, or seen, there.
                  stages: nextTier === "division" ? f.stages.map((s) => (s.role === "access_role" ? { ...s, division_id: "" } : s)) : f.stages,
                }));
              }}
            >
              {isPlatform && <option value="platform">Platform</option>}
              {isCompliance && <option value="compliance">Compliance</option>}
              {(adminDivisions.length > 0 || form.owner_tier === "division") && <option value="division">Division</option>}
            </select>
          </AdminField>
        </div>
        <AdminField label="Description">
          <input value={form.description} onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))} placeholder="Why this guardrail exists…" />
        </AdminField>
        <AdminFieldset title="Trigger & Scope">
          <AdminField label="Tool pattern * (supports * wildcard)">
            <input required value={form.tool_pattern} onChange={(e) => setForm((f) => ({ ...f, tool_pattern: e.target.value }))} placeholder="actions.email_send" />
          </AdminField>
          <div className="flex flex-wrap gap-[5px]">
            {TOOL_PRESETS.map((preset) => (
              <AdminToggleChip key={preset} selected={form.tool_pattern === preset} onClick={() => setForm((f) => ({ ...f, tool_pattern: preset }))}>{preset}</AdminToggleChip>
            ))}
          </div>
          <div className="form-row-3">
            <AdminField label="Division scope">
              <select value={form.division_id} onChange={(e) => setForm((f) => ({ ...f, division_id: e.target.value }))}>
                {form.owner_tier !== "division" && <option value="">Firmwide</option>}
                {divisions.filter((d) => isPlatform || isCompliance || adminDivisions.includes(d.division_id) || d.division_id === form.division_id).map((d) => (
                  <option key={d.division_id} value={d.division_id}>{d.display_name}</option>
                ))}
              </select>
            </AdminField>
            <AdminField label="Space kind">
              <select value={form.space_kind} onChange={(e) => setForm((f) => ({ ...f, space_kind: e.target.value as PolicyFormState["space_kind"] }))}>
                <option value="">Any space kind</option>
                <option value="personal">Personal</option>
                <option value="private">Private</option>
                <option value="division">Division</option>
              </select>
            </AdminField>
            <AdminField label="Specific space (optional)">
              <select value={form.space_id} onChange={(e) => setForm((f) => ({ ...f, space_id: e.target.value }))}>
                <option value="">Any space</option>
                {spaces.map((s) => <option key={s.space_id} value={s.space_id}>{s.name}</option>)}
              </select>
            </AdminField>
          </div>
          <div className="form-row-2">
            <AdminField label="Label groups (comma-separated, optional)">
              <input value={form.label_groups} onChange={(e) => setForm((f) => ({ ...f, label_groups: e.target.value }))} placeholder="e.g. mnpi, deal-orion" />
            </AdminField>
            <AdminToggle className="mt-[18px]" checked={form.require_when_untrusted_only} onChange={(require_when_untrusted_only) => setForm((f) => ({ ...f, require_when_untrusted_only }))} label="Only require when untrusted data is in context (FIDES)" />
          </div>
          <div className="form-row-2">
            <AdminField label="Argument rules JSON (optional)">
              <textarea rows={2} className="font-mono text-[12px]" value={form.arg_rules_json} onChange={(e) => setForm((f) => ({ ...f, arg_rules_json: e.target.value }))} />
            </AdminField>
            <AdminField label="Approval expiry TTL in minutes (optional)">
              <input type="number" min={1} max={43200} value={form.ttl_minutes} onChange={(e) => setForm((f) => ({ ...f, ttl_minutes: e.target.value }))} placeholder="e.g. 60 (default: 4320 min / 72h)" />
            </AdminField>
          </div>
        </AdminFieldset>

        <AdminFieldset
          title={`Approval Stages (${form.stages.length})`}
          action={<Button size="sm" variant="outline" onClick={() => setForm((f) => ({ ...f, stages: [...f.stages, { role: "compliance" }] }))}><Plus size={12} /> Add stage</Button>}
        >
          {form.stages.map((st, idx) => (
            <div key={idx} className="flex flex-wrap items-center gap-2">
              <span className={STAGE_NUM_CLS}>{idx + 1}</span>
              <select
                className="admin-select-compact"
                value={st.role}
                onChange={(e) => setForm((f) => ({
                  ...f,
                  stages: f.stages.map((s, i) => i === idx ? { role: e.target.value as StageDraft["role"], ...(e.target.value === "division_admin" ? { division_id: s.division_id || divisions[0]?.division_id } : {}) } : s),
                }))}
              >
                <option value="requester">Requester (human-in-the-loop)</option>
                <option value="peer">Peer (4-eyes room member)</option>
                <option value="division_admin">Division Admin</option>
                <option value="compliance">Compliance Officer</option>
                <option value="access_role">Somebody with a role</option>
              </select>
              {st.role === "access_role" && (
                <>
                  <select
                    className="admin-select-compact" aria-label="Role that approves" value={st.role_id ?? ""}
                    onChange={(e) => setForm((f) => ({ ...f, stages: f.stages.map((s, i) => (i === idx ? { ...s, role_id: e.target.value } : s)) }))}
                  >
                    <option value="" disabled>Choose a role</option>
                    {(roles ?? []).map((r) => <option key={r.role_id} value={r.role_id}>{r.name}</option>)}
                  </select>
                  {form.owner_tier !== "division" && (
                    <select
                      className="admin-select-compact" aria-label="Division of the role" value={st.division_id ?? ""}
                      onChange={(e) => setForm((f) => ({ ...f, stages: f.stages.map((s, i) => (i === idx ? { ...s, division_id: e.target.value || undefined } : s)) }))}
                    >
                      <option value="">In the division it comes from</option>
                      {divisions.map((d) => <option key={d.division_id} value={d.division_id}>{d.display_name}</option>)}
                    </select>
                  )}
                  {st.role_id && heldBy(st) === 0 && <span className="lbl">Nobody holds this role there yet, so requests will be refused.</span>}
                </>
              )}
              {st.role === "division_admin" && (
                <select
                  className="admin-select-compact"
                  value={st.division_id ?? ""}
                  onChange={(e) => setForm((f) => ({ ...f, stages: f.stages.map((s, i) => (i === idx ? { ...s, division_id: e.target.value } : s)) }))}
                >
                  {divisions.map((d) => <option key={d.division_id} value={d.division_id}>{d.display_name}</option>)}
                </select>
              )}
              {form.stages.length > 1 && (
                <button type="button" className="icon-tiny" aria-label="Remove stage" onClick={() => setForm((f) => ({ ...f, stages: f.stages.filter((_, i) => i !== idx) }))}>
                  <Trash2 size={12} />
                </button>
              )}
            </div>
          ))}
          {form.stages.some((s) => s.role === "access_role") && (
            <p className="lbl">The person who asked always confirms first. Then somebody else with the role approves.</p>
          )}
          <AdminToggle checked={form.enabled} onChange={(enabled) => setForm((f) => ({ ...f, enabled }))} label="Rule enabled immediately upon save" />
        </AdminFieldset>
      </Modal>

      <Modal
        open={simOpen}
        onOpenChange={setSimOpen}
        portal={false}
        className="admin-modal"
        ariaLabel="Policy simulator"
        title={<><FlaskConical size={16} className="mr-1.5 inline" />Approval Policy Simulator</>}
        formId="policy-sim-form"
        onSubmit={(e) => void runSimulation(e)}
        footer={
          <>
            <Button variant="outline" onClick={() => setSimOpen(false)}>Close</Button>
            <Button type="submit" variant="accent" disabled={simRunning}>{simRunning ? "Simulating…" : "Run simulation"}</Button>
          </>
        }
      >
        {simKillSwitchWarning && (
          <AdminAlertBanner>
            <span className="inline-flex items-center gap-1.5"><AlertTriangle size={14} />{simKillSwitchWarning}</span>
          </AdminAlertBanner>
        )}
        <div className="form-row-2">
          <AdminField label="Tool call *">
            <input required value={sim.tool} onChange={(e) => setSim((s) => ({ ...s, tool: e.target.value }))} placeholder="actions.email_send" />
          </AdminField>
          <AdminField label="Space kind">
            <select value={sim.spaceKind} onChange={(e) => setSim((s) => ({ ...s, spaceKind: e.target.value as typeof sim.spaceKind }))}>
              <option value="personal">Personal</option>
              <option value="private">Private</option>
              <option value="division">Division</option>
            </select>
          </AdminField>
        </div>
        <div className="form-row-2">
          <AdminField label="Division">
            <select value={sim.division} onChange={(e) => setSim((s) => ({ ...s, division: e.target.value }))}>
              <option value="">None / Firmwide</option>
              {divisions.map((d) => <option key={d.division_id} value={d.division_id}>{d.display_name}</option>)}
            </select>
          </AdminField>
          <AdminField label="Context labels (comma-separated)">
            <input value={sim.labels} onChange={(e) => setSim((s) => ({ ...s, labels: e.target.value }))} placeholder="e.g. mnpi, credit" />
          </AdminField>
        </div>
        <AdminToggle checked={sim.untrusted} onChange={(untrusted) => setSim((s) => ({ ...s, untrusted }))} label="Simulate untrusted / external data in context (FIDES taint)" />
        <AdminField label="Tool arguments JSON">
          <textarea rows={2} className="font-mono text-[12px]" value={sim.argsJson} onChange={(e) => setSim((s) => ({ ...s, argsJson: e.target.value }))} />
        </AdminField>
        {simResult && (
          <AdminAlertBanner tone={simResult.required ? "info" : "success"} className="flex-col items-start gap-1.5">
            <div className="flex flex-col gap-1.5">
              <strong>
                {simResult.required
                  ? `Approval REQUIRED (${simResult.matched_policies.length} matching rule${simResult.matched_policies.length === 1 ? "" : "s"})`
                  : "No approval required — tool executes directly"}
              </strong>
              {simResult.matched_policies.length > 0 && (
                <div className="flex flex-wrap gap-[5px]">
                  {simResult.matched_policies.map((m) => <Badge key={m.policy_id} variant="outline">{m.name} ({m.owner_tier})</Badge>)}
                </div>
              )}
              {simResult.stages.length > 0 && (
                <div className="inline-flex flex-wrap items-center gap-[5px]">
                  {simResult.stages.map((st, idx) => (
                    <span key={idx} className="inline-flex items-center gap-[5px] rounded-md border border-[var(--line)] bg-[var(--surface-subtle)] px-2 py-0.5 text-[11.5px] font-medium text-[var(--text)]">
                      <span className={STAGE_NUM_CLS}>{idx + 1}</span>
                      {stageWords(st, nameOfRole(st.role_id))}
                    </span>
                  ))}
                </div>
              )}
            </div>
          </AdminAlertBanner>
        )}
      </Modal>
    </div>
  );
}
