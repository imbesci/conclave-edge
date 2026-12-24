import {
  AlertTriangle,
  Copy,
  FlaskConical,
  Pause,
  Pencil,
  Play,
  Plus,
  Search,
  ShieldCheck,
  Trash2,
  X,
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";

import {
  api,
  type ApprovalPolicy,
  type Division,
  type PlatformConfig,
  type Space,
} from "@/lib/api";
import { cn, humanToolName } from "@/lib/utils";
import { Badge, Button } from "../ui/primitives";

type StageDraft = {
  role: "requester" | "peer" | "division_admin" | "compliance";
  division_id?: string;
};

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

const TOOL_PRESETS = [
  "actions.email_send",
  "actions.*",
  "store1.export",
  "docs.export",
  "sandbox.export",
  "sandbox.exec",
];

const PAGE_SIZE = 30;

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

function canManagePolicy(
  p: ApprovalPolicy,
  isPlatform: boolean,
  isCompliance: boolean,
  adminDivisions: string[],
): boolean {
  if (isPlatform) return true;
  if (p.owner_tier === "compliance") return isCompliance;
  if (p.owner_tier === "division") {
    return Boolean(p.division_id && adminDivisions.includes(p.division_id));
  }
  return false;
}

function formatArgRulesBadges(rules?: Record<string, any>): string[] {
  if (!rules || typeof rules !== "object") return [];
  const out: string[] = [];
  for (const [k, v] of Object.entries(rules)) {
    if (k === "min_recipients") out.push(`Recipients ≥ ${v}`);
    else if (k === "max_recipients") out.push(`Recipients ≤ ${v}`);
    else if (k === "external_only" || k === "external_recipient_only") {
      if (v) out.push("External recipients");
    } else if (k === "min_amount") out.push(`Amount ≥ ${v}`);
    else out.push(`${k}: ${typeof v === "object" ? JSON.stringify(v) : String(v)}`);
  }
  return out;
}

export function AdminApprovalsTab({
  policies,
  divisions,
  spaces,
  platform,
  isPlatform,
  isCompliance,
  adminDivisions,
  onChanged,
}: AdminApprovalsTabProps) {
  const [statusFilter, setStatusFilter] = useState<"active" | "paused" | "all">("active");
  const [tierFilter, setTierFilter] = useState<"all" | "platform" | "compliance" | "division">("all");
  const [divFilter, setDivFilter] = useState<string>("all");
  const [search, setSearch] = useState("");
  const [visibleLimit, setVisibleLimit] = useState(PAGE_SIZE);

  const [notice, setNotice] = useState<string | null>(null);
  // Two-step inline delete confirmation
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  // Create / Edit modal
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<ApprovalPolicy | null>(null);
  const [saving, setSaving] = useState(false);

  // MEDIUM-1: Never default to "platform" for a division-only admin even while divisions load
  const defaultTier: "platform" | "compliance" | "division" = isPlatform
    ? "platform"
    : isCompliance
      ? "compliance"
      : "division";

  const [form, setForm] = useState<PolicyFormState>({
    name: "",
    description: "",
    owner_tier: defaultTier,
    division_id: adminDivisions[0] ?? "",
    space_kind: "",
    space_id: "",
    tool_pattern: "actions.email_send",
    require_when_untrusted_only: false,
    label_groups: "",
    arg_rules_json: "{}",
    ttl_minutes: "",
    stages: [{ role: "requester" }],
    enabled: true,
  });

  // Policy Simulator modal
  const [simOpen, setSimOpen] = useState(false);
  const [simTool, setSimTool] = useState("actions.email_send");
  const [simSpaceKind, setSimSpaceKind] = useState<"personal" | "private" | "division">("private");
  const [simDivision, setSimDivision] = useState("");
  const [simUntrusted, setSimUntrusted] = useState(false);
  const [simLabels, setSimLabels] = useState("");
  const [simArgsJson, setSimArgsJson] = useState("{}");
  const [simRunning, setSimRunning] = useState(false);
  const [simResult, setSimResult] = useState<{
    required: boolean;
    matched_policies: { policy_id: string; name: string; owner_tier: string }[];
    stages: { role: string; division_id?: string }[];
  } | null>(null);

  // Reset pagination when filters change
  useEffect(() => {
    setVisibleLimit(PAGE_SIZE);
  }, [statusFilter, tierFilter, divFilter, search]);

  const counts = useMemo(() => {
    let active = 0;
    let paused = 0;
    for (const p of policies) {
      if (p.enabled) active++;
      else paused++;
    }
    return { active, paused, all: policies.length };
  }, [policies]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return policies.filter((p) => {
      if (statusFilter === "active" && !p.enabled) return false;
      if (statusFilter === "paused" && p.enabled) return false;
      if (tierFilter !== "all" && p.owner_tier !== tierFilter) return false;
      if (divFilter !== "all") {
        if (divFilter === "__firmwide__") {
          if (p.division_id) return false;
        } else if (p.division_id !== divFilter) {
          return false;
        }
      }
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        p.description.toLowerCase().includes(q) ||
        p.tool_pattern.toLowerCase().includes(q) ||
        (p.division_id ?? "").toLowerCase().includes(q)
      );
    });
  }, [policies, statusFilter, tierFilter, divFilter, search]);

  const shown = filtered.slice(0, visibleLimit);

  const openCreate = () => {
    setEditing(null);
    setForm({
      name: "",
      description: "",
      owner_tier: defaultTier,
      division_id:
        defaultTier === "division"
          ? adminDivisions[0] ?? divisions[0]?.division_id ?? ""
          : "",
      space_kind: "",
      space_id: "",
      tool_pattern: "actions.email_send",
      require_when_untrusted_only: false,
      label_groups: "",
      arg_rules_json: "{}",
      ttl_minutes: "",
      stages: [
        {
          role:
            defaultTier === "compliance"
              ? "compliance"
              : defaultTier === "division"
                ? "division_admin"
                : "requester",
          ...(defaultTier === "division" && (adminDivisions[0] || divisions[0]?.division_id)
            ? { division_id: adminDivisions[0] ?? divisions[0]?.division_id }
            : {}),
        },
      ],
      enabled: true,
    });
    setModalOpen(true);
  };

  const openEdit = (p: ApprovalPolicy, duplicate = false) => {
    setEditing(duplicate ? null : p);
    const manageableTier =
      duplicate && !isPlatform && p.owner_tier === "platform" ? defaultTier : p.owner_tier;
    setForm({
      policy_id: duplicate ? undefined : p.policy_id,
      name: duplicate ? `${p.name} (copy)` : p.name,
      description: p.description || "",
      owner_tier: manageableTier,
      division_id: p.division_id ?? (manageableTier === "division" ? adminDivisions[0] ?? "" : ""),
      space_kind: p.space_kind ?? "",
      space_id: p.space_id ?? "",
      tool_pattern: p.tool_pattern,
      require_when_untrusted_only: Boolean(p.require_when_untrusted_only),
      label_groups: (p.label_groups ?? []).join(", "),
      arg_rules_json: JSON.stringify(p.arg_rules ?? {}, null, 2),
      ttl_minutes: p.ttl_minutes ? String(p.ttl_minutes) : "",
      stages: (p.stages?.length ? p.stages : [{ role: "requester" as const }]).map(
        (s): StageDraft => ({
          role: s.role,
          ...("division_id" in s && s.division_id ? { division_id: s.division_id } : {}),
        }),
      ),
      enabled: p.enabled,
    });
    setModalOpen(true);
  };

  const openSimulatorFor = (p?: ApprovalPolicy) => {
    setSimResult(null);
    if (p) {
      setSimTool(p.tool_pattern.replace("*", "email_send"));
      setSimSpaceKind(p.space_kind || "private");
      setSimDivision(p.division_id || "");
      setSimUntrusted(Boolean(p.require_when_untrusted_only));
      setSimLabels((p.label_groups ?? []).join(", "));
    }
    setSimOpen(true);
  };

  const savePolicy = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.name.trim() || !form.tool_pattern.trim() || saving) return;
    let parsedArgRules: Record<string, any> = {};
    try {
      const txt = form.arg_rules_json.trim();
      parsedArgRules = txt ? JSON.parse(txt) : {};
    } catch {
      toast.error("Argument rules must be valid JSON");
      return;
    }
    setSaving(true);
    try {
      const parsedTtl = form.ttl_minutes.trim() ? Number(form.ttl_minutes.trim()) : null;
      await api.saveApprovalPolicy({
        ...(form.policy_id ? { policy_id: form.policy_id } : {}),
        name: form.name.trim(),
        description: form.description.trim(),
        owner_tier: form.owner_tier,
        division_id: form.division_id || null,
        space_kind: form.space_kind || null,
        space_id: form.space_id || null,
        tool_pattern: form.tool_pattern.trim(),
        require_when_untrusted_only: form.require_when_untrusted_only,
        label_groups: form.label_groups
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean),
        arg_rules: parsedArgRules,
        ...(parsedTtl && Number.isFinite(parsedTtl) && parsedTtl > 0
          ? { ttl_minutes: Math.round(parsedTtl) }
          : {}),
        stages: form.stages.map((st) => ({
          role: st.role,
          ...(st.role === "division_admin" && st.division_id
            ? { division_id: st.division_id }
            : {}),
        })),
        enabled: form.enabled,
      });
      const msg = editing ? `Approval rule saved (${form.name.trim()})` : `Approval rule saved (${form.name.trim()})`;
      setNotice(msg);
      toast.success(msg);
      setModalOpen(false);
      onChanged();
    } catch (err) {
      toast.error((err as Error).message || "Could not save approval rule");
    } finally {
      setSaving(false);
    }
  };

  const toggleEnabled = async (p: ApprovalPolicy) => {
    setBusyId(p.policy_id);
    try {
      await api.toggleApprovalPolicy(p.policy_id, !p.enabled);
      const msg = p.enabled ? `Paused "${p.name}"` : `Enabled "${p.name}"`;
      setNotice(msg);
      toast.success(msg);
      onChanged();
    } catch (err) {
      toast.error((err as Error).message || "Could not update policy");
    } finally {
      setBusyId(null);
    }
  };

  const deletePolicy = async (p: ApprovalPolicy) => {
    setBusyId(p.policy_id);
    try {
      await api.deleteApprovalPolicy(p.policy_id);
      toast.success(`Deleted "${p.name}"`);
      setConfirmDeleteId(null);
      onChanged();
    } catch (err) {
      toast.error((err as Error).message || "Could not delete policy");
    } finally {
      setBusyId(null);
    }
  };

  const runSimulation = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!simTool.trim() || simRunning) return;
    let parsedArgs: Record<string, any> = {};
    try {
      parsedArgs = simArgsJson.trim() ? JSON.parse(simArgsJson) : {};
    } catch {
      toast.error("Tool arguments must be valid JSON");
      return;
    }
    setSimRunning(true);
    try {
      const res = await api.simulateApproval({
        tool: simTool.trim(),
        space_kind: simSpaceKind,
        division_id: simDivision || null,
        untrusted: simUntrusted,
        label_groups: simLabels
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean),
        args: parsedArgs,
      });
      setSimResult(res);
    } catch (err) {
      toast.error((err as Error).message || "Simulation failed");
    } finally {
      setSimRunning(false);
    }
  };

  // Static check if simulated tool is currently blocked by Platform kill-switches
  const simKillSwitchWarning = useMemo(() => {
    if (!platform || !simTool.trim()) return null;
    const tool = simTool.trim();
    const srv = tool.split(".")[0] ?? "";
    if (platform.actions_frozen && srv === "actions") {
      return "Platform kill-switch active: ALL actions.* tools are currently frozen before approval rules even run.";
    }
    if ((platform.disabled_servers ?? []).includes(srv)) {
      return `Server "${srv}" is currently disabled at the Platform layer.`;
    }
    for (const pat of platform.disabled_tools ?? []) {
      const re = new RegExp(`^${pat.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*")}$`);
      if (re.test(tool)) {
        return `Tool "${tool}" matches blocked Platform pattern "${pat}".`;
      }
    }
    return null;
  }, [platform, simTool]);

  const plainEnglishPreview = useMemo(() => {
    const scopeText = form.space_id
      ? `in space ${form.space_id}`
      : form.division_id
        ? `in division ${form.division_id}`
        : "firmwide";
    const kindText = form.space_kind ? ` (${form.space_kind} spaces only)` : "";
    const triggerText = form.require_when_untrusted_only
      ? "when agent context contains untrusted / external data"
      : "on every call";
    const stageText = form.stages
      .map(
        (s, i) =>
          `${i + 1}. ${s.role}${s.role === "division_admin" && s.division_id ? ` (${s.division_id})` : ""}`,
      )
      .join(" → ");
    return `Whenever an agent invokes ${form.tool_pattern || "<tool>"} ${scopeText}${kindText} ${triggerText}, require sign-off by: ${stageText || "none"}.`;
  }, [form]);

  return (
    <div
      data-testid="conclave-admin-approvals-tab"
      style={{ display: "flex", flexDirection: "column", gap: 12 }}
    >
      {/* 4-Layer Enforcement Explainer */}
      {notice && (
        <div className="admin-notice-bar">
          <span>{notice}</span>
          <Button size="sm" variant="ghost" onClick={() => setNotice(null)}>
            Dismiss
          </Button>
        </div>
      )}
      <details className="admin-pipeline-box">
        <summary>
          <ShieldCheck size={14} className="text-blue-500" />
          <span>How Conclave evaluates policies (4-layer enforcement pipeline)</span>
          <span className="lbl" style={{ marginLeft: "auto" }}>
            Click to expand
          </span>
        </summary>
        <div className="admin-pipeline-steps">
          <div className="admin-pipeline-step">
            <strong>1. Platform Kill-Switches</strong>
            <span className="lbl">
              Frozen actions, disabled servers, and blocked tool patterns hard-deny immediately.
            </span>
          </div>
          <div className="admin-pipeline-step">
            <strong>2. Division &amp; Space IFC</strong>
            <span className="lbl">
              Division tool ceilings, admission barriers, and member label intersections narrow what
              agents can see.
            </span>
          </div>
          <div className="admin-pipeline-step">
            <strong>3. Approval Rules (this tab)</strong>
            <span className="lbl">
              All matching <b>Active</b> rules merge their approval stages in strict order. Paused
              rules are ignored.
            </span>
          </div>
          <div className="admin-pipeline-step">
            <strong>4. Export DLP &amp; WORM Audit</strong>
            <span className="lbl">
              Outbound exports are checked against the DLP deny regex and recorded in SHA-256 WORM
              audit batches.
            </span>
          </div>
        </div>
      </details>

      {/* Toolbar */}
      <div className="admin-toolbar">
        <div className="admin-seg" role="tablist" aria-label="Filter approval rules by status">
          <button
            type="button"
            className={cn("admin-seg-btn", statusFilter === "active" && "is-active")}
            onClick={() => setStatusFilter("active")}
          >
            Active <span className="admin-tab-count">{counts.active}</span>
          </button>
          <button
            type="button"
            className={cn("admin-seg-btn", statusFilter === "paused" && "is-active")}
            onClick={() => setStatusFilter("paused")}
          >
            Paused <span className="admin-tab-count">{counts.paused}</span>
          </button>
          <button
            type="button"
            className={cn("admin-seg-btn", statusFilter === "all" && "is-active")}
            onClick={() => setStatusFilter("all")}
          >
            All <span className="admin-tab-count">{counts.all}</span>
          </button>
        </div>

        <div className="admin-search-wrap">
          <Search
            size={13}
            className="nav-search-icon"
            style={{ position: "absolute", top: "50%", transform: "translateY(-50%)", color: "var(--muted-text)" }}
          />
          <input
            className="admin-search-input"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filter by name or tool…"
            aria-label="Search approval policies"
          />
          {search && (
            <button
              type="button"
              className="admin-search-clear"
              aria-label="Clear search"
              onClick={() => setSearch("")}
            >
              <X size={12} />
            </button>
          )}
        </div>

        <select
          className="admin-select-compact"
          aria-label="Filter by policy tier"
          value={tierFilter}
          onChange={(e) => setTierFilter(e.target.value as any)}
        >
          <option value="all">All tiers</option>
          <option value="platform">Platform</option>
          <option value="compliance">Compliance</option>
          <option value="division">Division</option>
        </select>

        <select
          className="admin-select-compact"
          aria-label="Filter by division"
          value={divFilter}
          onChange={(e) => setDivFilter(e.target.value)}
        >
          <option value="all">All divisions</option>
          <option value="__firmwide__">Firmwide only</option>
          {divisions.map((d) => (
            <option key={d.division_id} value={d.division_id}>
              {d.display_name}
            </option>
          ))}
        </select>

        <div className="admin-toolbar-actions">
          <Button size="sm" variant="outline" onClick={() => openSimulatorFor()}>
            <FlaskConical size={13} /> Test policy
          </Button>
          {(isPlatform || isCompliance || adminDivisions.length > 0) && (
            <Button size="sm" variant="accent" onClick={openCreate}>
              <Plus size={13} /> New approval rule
            </Button>
          )}
        </div>
      </div>

      {/* Policy cards */}
      {shown.length === 0 ? (
        <div className="admin-empty">
          <ShieldCheck size={22} />
          <strong>
            {statusFilter === "active" && counts.active === 0
              ? "No active approval rules"
              : "No rules match these filters"}
          </strong>
          <span className="lbl">
            {statusFilter === "active" && counts.paused > 0
              ? `${counts.paused} paused rule(s) are hidden. Switch to Paused or All to inspect them.`
              : "Adjust your search/tier filters or create a new approval rule."}
          </span>
        </div>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          {shown.map((p) => {
            const manageable = canManagePolicy(p, isPlatform, isCompliance, adminDivisions);
            const isConfirmingDel = confirmDeleteId === p.policy_id;
            const isBusy = busyId === p.policy_id;
            const argRuleEntries = Object.entries(p.arg_rules ?? {});

            return (
              <article
                key={p.policy_id}
                className={cn(
                  "policy-card",
                  !p.enabled && "is-paused",
                  p.owner_tier === "compliance" && "tier-compliance",
                  p.owner_tier === "platform" && "tier-platform",
                )}
              >
                <div className="policy-card-head">
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <div className="policy-title-row">
                      <span className="policy-title">{p.name}</span>
                      <Badge variant={p.enabled ? "success" : "secondary"}>
                        {p.enabled ? "Active" : "Paused"}
                      </Badge>
                      <Badge
                        variant="outline"
                        className={
                          p.owner_tier === "compliance" ? "tier-badge-compliance" : undefined
                        }
                      >
                        {p.owner_tier}
                      </Badge>
                      <Badge variant="outline">v{p.version}</Badge>
                      {p.division_id && <Badge variant="outline">{p.division_id}</Badge>}
                      {p.space_kind && <Badge variant="secondary">{p.space_kind} spaces</Badge>}
                    </div>
                    {p.description && (
                      <div className="lbl" style={{ marginTop: 4 }}>
                        {p.description}
                      </div>
                    )}
                  </div>

                  <div className="policy-actions">
                    <Button
                      size="sm"
                      variant="ghost"
                      title="Test this rule in the policy simulator"
                      onClick={() => openSimulatorFor(p)}
                    >
                      <FlaskConical size={12} /> Test
                    </Button>
                    {manageable && (
                      <>
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={isBusy}
                          onClick={() => void toggleEnabled(p)}
                        >
                          {p.enabled ? <Pause size={12} /> : <Play size={12} />}
                          {p.enabled ? "Pause" : "Enable"}
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => openEdit(p, false)}
                        >
                          <Pencil size={12} /> Edit
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          title="Duplicate rule"
                          onClick={() => openEdit(p, true)}
                        >
                          <Copy size={12} />
                        </Button>
                        {isConfirmingDel ? (
                          <>
                            <Button
                              size="sm"
                              variant="destructive"
                              disabled={isBusy}
                              onClick={() => void deletePolicy(p)}
                            >
                              Confirm delete
                            </Button>
                            <Button
                              size="sm"
                              variant="ghost"
                              onClick={() => setConfirmDeleteId(null)}
                            >
                              Cancel
                            </Button>
                          </>
                        ) : (
                          <Button
                            size="sm"
                            variant="ghost"
                            aria-label={`Delete ${p.name}`}
                            onClick={() => setConfirmDeleteId(p.policy_id)}
                          >
                            <Trash2 size={12} />
                          </Button>
                        )}
                      </>
                    )}
                  </div>
                </div>

                <div className="policy-meta-grid">
                  <div className="policy-kv">
                    <span className="policy-k">Tool</span>
                    <span className="tool-tag">
                      {p.tool_pattern}
                      <span className="lbl">({humanToolName(p.tool_pattern)})</span>
                    </span>
                  </div>

                  <div className="policy-kv">
                    <span className="policy-k">Trigger</span>
                    <span>
                      {p.require_when_untrusted_only ? "Untrusted context only" : "Always"}
                    </span>
                  </div>

                  {p.ttl_minutes ? (
                    <div className="policy-kv">
                      <span className="policy-k">Expiry TTL</span>
                      <Badge variant="outline">{p.ttl_minutes} min</Badge>
                    </div>
                  ) : null}

                  {(p.label_groups?.length ?? 0) > 0 && (
                    <div className="policy-kv">
                      <span className="policy-k">Labels</span>
                      {p.label_groups.map((g) => (
                        <Badge key={g} variant="outline">
                          {g}
                        </Badge>
                      ))}
                    </div>
                  )}

                  {argRuleEntries.length > 0 && (
                    <div className="policy-kv">
                      <span className="policy-k">Args</span>
                      {formatArgRulesBadges(p.arg_rules).map((b, i) => (
                        <Badge key={i} variant="secondary">
                          {b}
                        </Badge>
                      ))}
                    </div>
                  )}

                  <div className="policy-kv">
                    <span className="policy-k">Stages</span>
                    <div className="stage-chain">
                      {p.stages.map((st, idx) => (
                        <span key={idx} className="stage-node">
                          <span className="stage-num">{idx + 1}</span>
                          {st.role}
                          {st.division_id ? ` (${st.division_id})` : ""}
                        </span>
                      ))}
                    </div>
                  </div>
                </div>
              </article>
            );
          })}

          {filtered.length > visibleLimit && (
            <div style={{ display: "flex", justifyContent: "center", paddingTop: 4 }}>
              <Button
                variant="outline"
                size="sm"
                onClick={() => setVisibleLimit((n) => n + PAGE_SIZE)}
              >
                Show more ({filtered.length - visibleLimit} remaining)
              </Button>
            </div>
          )}
        </div>
      )}

      {/* Create / Edit Rule Modal */}
      {modalOpen && (
        <div
          className="overlay"
          role="dialog"
          aria-modal="true"
          aria-label="Approval rule editor"
          onClick={() => setModalOpen(false)}
        >
          <div className="admin-modal" onClick={(e) => e.stopPropagation()}>
            <div className="admin-modal-head">
              <h2>{editing ? `Edit rule · ${editing.name}` : "New Approval Rule"}</h2>
              <Button size="icon" variant="ghost" onClick={() => setModalOpen(false)}>
                <X size={15} />
              </Button>
            </div>
            <form
              id="policy-editor-form"
              className="admin-modal-body"
              onSubmit={(e) => void savePolicy(e)}
            >
              <div className="admin-preview-box">
                <strong>Plain-English preview:</strong> {plainEnglishPreview}
              </div>

              <div className="form-row-2">
                <label className="form-field">
                  <span className="lbl">Rule name *</span>
                  <input
                    required
                    value={form.name}
                    onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
                    placeholder="e.g. Dual-approve external email sends"
                  />
                </label>
                <label className="form-field">
                  <span className="lbl">Owner tier</span>
                  <select
                    value={form.owner_tier}
                    onChange={(e) => {
                      const nextTier = e.target.value as PolicyFormState["owner_tier"];
                      setForm((f) => ({
                        ...f,
                        owner_tier: nextTier,
                        division_id:
                          nextTier === "division"
                            ? f.division_id || adminDivisions[0] || divisions[0]?.division_id || ""
                            : f.division_id,
                      }));
                    }}
                  >
                    {isPlatform && <option value="platform">Platform</option>}
                    {(isPlatform || isCompliance) && <option value="compliance">Compliance</option>}
                    {(isPlatform || adminDivisions.length > 0) && (
                      <option value="division">Division</option>
                    )}
                  </select>
                </label>
              </div>

              <label className="form-field">
                <span className="lbl">Description</span>
                <input
                  value={form.description}
                  onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))}
                  placeholder="Why this guardrail exists…"
                />
              </label>

              <div className="admin-fieldset">
                <div className="admin-fieldset-title">Trigger &amp; Scope</div>
                <label className="form-field">
                  <span className="lbl">Tool pattern * (supports * wildcard)</span>
                  <input
                    required
                    value={form.tool_pattern}
                    onChange={(e) => setForm((f) => ({ ...f, tool_pattern: e.target.value }))}
                    placeholder="actions.email_send"
                  />
                </label>
                <div style={{ display: "flex", flexWrap: "wrap", gap: 5 }}>
                  {TOOL_PRESETS.map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      className={cn(
                        "toggle-chip",
                        form.tool_pattern === preset && "is-selected",
                      )}
                      onClick={() => setForm((f) => ({ ...f, tool_pattern: preset }))}
                    >
                      {preset}
                    </button>
                  ))}
                </div>

                <div className="form-row-3">
                  <label className="form-field">
                    <span className="lbl">Division scope</span>
                    <select
                      value={form.division_id}
                      onChange={(e) => setForm((f) => ({ ...f, division_id: e.target.value }))}
                    >
                      {form.owner_tier !== "division" && <option value="">Firmwide</option>}
                      {divisions
                        .filter(
                          (d) =>
                            isPlatform ||
                            isCompliance ||
                            adminDivisions.includes(d.division_id),
                        )
                        .map((d) => (
                          <option key={d.division_id} value={d.division_id}>
                            {d.display_name}
                          </option>
                        ))}
                    </select>
                  </label>
                  <label className="form-field">
                    <span className="lbl">Space kind</span>
                    <select
                      value={form.space_kind}
                      onChange={(e) =>
                        setForm((f) => ({ ...f, space_kind: e.target.value as any }))
                      }
                    >
                      <option value="">Any space kind</option>
                      <option value="personal">Personal</option>
                      <option value="private">Private</option>
                      <option value="division">Division</option>
                    </select>
                  </label>
                  <label className="form-field">
                    <span className="lbl">Specific space (optional)</span>
                    <select
                      value={form.space_id}
                      onChange={(e) => setForm((f) => ({ ...f, space_id: e.target.value }))}
                    >
                      <option value="">Any space</option>
                      {spaces.map((s) => (
                        <option key={s.space_id} value={s.space_id}>
                          {s.name}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>

                <div className="form-row-2">
                  <label className="form-field">
                    <span className="lbl">Label groups (comma-separated, optional)</span>
                    <input
                      value={form.label_groups}
                      onChange={(e) => setForm((f) => ({ ...f, label_groups: e.target.value }))}
                      placeholder="e.g. mnpi, deal-orion"
                    />
                  </label>
                  <label
                    className="lbl"
                    style={{ display: "inline-flex", alignItems: "center", gap: 6, marginTop: 18 }}
                  >
                    <input
                      type="checkbox"
                      checked={form.require_when_untrusted_only}
                      onChange={(e) =>
                        setForm((f) => ({
                          ...f,
                          require_when_untrusted_only: e.target.checked,
                        }))
                      }
                    />
                    Only require when untrusted data is in context (FIDES)
                  </label>
                </div>

                <div className="form-row-2">
                  <label className="form-field">
                    <span className="lbl">Argument rules JSON (optional)</span>
                    <textarea
                      rows={2}
                      value={form.arg_rules_json}
                      onChange={(e) => setForm((f) => ({ ...f, arg_rules_json: e.target.value }))}
                      style={{ fontFamily: "var(--font-mono)", fontSize: 12 }}
                    />
                  </label>
                  <label className="form-field">
                    <span className="lbl">Approval expiry TTL in minutes (optional)</span>
                    <input
                      type="number"
                      min={1}
                      max={43200}
                      value={form.ttl_minutes}
                      onChange={(e) => setForm((f) => ({ ...f, ttl_minutes: e.target.value }))}
                      placeholder="e.g. 60 (leave blank for no expiry)"
                    />
                  </label>
                </div>
              </div>

              <div className="admin-fieldset">
                <div
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                  }}
                >
                  <span className="admin-fieldset-title">
                    Approval Stages ({form.stages.length})
                  </span>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() =>
                      setForm((f) => ({
                        ...f,
                        stages: [...f.stages, { role: "compliance" }],
                      }))
                    }
                  >
                    <Plus size={12} /> Add stage
                  </Button>
                </div>

                {form.stages.map((st, idx) => (
                  <div
                    key={idx}
                    style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}
                  >
                    <span className="stage-num">{idx + 1}</span>
                    <select
                      className="admin-select-compact"
                      value={st.role}
                      onChange={(e) =>
                        setForm((f) => ({
                          ...f,
                          stages: f.stages.map((s, i) =>
                            i === idx
                              ? {
                                  role: e.target.value as StageDraft["role"],
                                  ...(e.target.value === "division_admin"
                                    ? { division_id: s.division_id || divisions[0]?.division_id }
                                    : {}),
                                }
                              : s,
                          ),
                        }))
                      }
                    >
                      <option value="requester">Requester (human-in-the-loop)</option>
                      <option value="peer">Peer (4-eyes room member)</option>
                      <option value="division_admin">Division Admin</option>
                      <option value="compliance">Compliance Officer</option>
                    </select>
                    {st.role === "division_admin" && (
                      <select
                        className="admin-select-compact"
                        value={st.division_id ?? ""}
                        onChange={(e) =>
                          setForm((f) => ({
                            ...f,
                            stages: f.stages.map((s, i) =>
                              i === idx ? { ...s, division_id: e.target.value } : s,
                            ),
                          }))
                        }
                      >
                        {divisions.map((d) => (
                          <option key={d.division_id} value={d.division_id}>
                            {d.display_name}
                          </option>
                        ))}
                      </select>
                    )}
                    {form.stages.length > 1 && (
                      <button
                        type="button"
                        className="icon-tiny"
                        aria-label="Remove stage"
                        onClick={() =>
                          setForm((f) => ({
                            ...f,
                            stages: f.stages.filter((_, i) => i !== idx),
                          }))
                        }
                      >
                        <Trash2 size={12} />
                      </button>
                    )}
                  </div>
                ))}

                <label className="lbl" style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                  <input
                    type="checkbox"
                    checked={form.enabled}
                    onChange={(e) => setForm((f) => ({ ...f, enabled: e.target.checked }))}
                  />
                  Rule enabled immediately upon save
                </label>
              </div>
            </form>
            <div className="admin-modal-foot">
              <Button variant="outline" onClick={() => setModalOpen(false)}>
                Cancel
              </Button>
              <Button
                type="submit"
                form="policy-editor-form"
                variant="accent"
                disabled={saving}
              >
                {saving ? "Saving…" : editing ? "Save changes" : "Save approval rule"}
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* Policy Simulator Modal */}
      {simOpen && (
        <div
          className="overlay"
          role="dialog"
          aria-modal="true"
          aria-label="Policy simulator"
          onClick={() => setSimOpen(false)}
        >
          <div className="admin-modal" onClick={(e) => e.stopPropagation()}>
            <div className="admin-modal-head">
              <h2>
                <FlaskConical size={16} style={{ display: "inline", marginRight: 6 }} />
                Approval Policy Simulator
              </h2>
              <Button size="icon" variant="ghost" onClick={() => setSimOpen(false)}>
                <X size={15} />
              </Button>
            </div>
            <form
              id="policy-sim-form"
              className="admin-modal-body"
              onSubmit={(e) => void runSimulation(e)}
            >
              {simKillSwitchWarning && (
                <div className="admin-alert-bar">
                  <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                    <AlertTriangle size={14} />
                    {simKillSwitchWarning}
                  </span>
                </div>
              )}

              <div className="form-row-2">
                <label className="form-field">
                  <span className="lbl">Tool call *</span>
                  <input
                    required
                    value={simTool}
                    onChange={(e) => setSimTool(e.target.value)}
                    placeholder="actions.email_send"
                  />
                </label>
                <label className="form-field">
                  <span className="lbl">Space kind</span>
                  <select
                    value={simSpaceKind}
                    onChange={(e) => setSimSpaceKind(e.target.value as any)}
                  >
                    <option value="personal">Personal</option>
                    <option value="private">Private</option>
                    <option value="division">Division</option>
                  </select>
                </label>
              </div>

              <div className="form-row-2">
                <label className="form-field">
                  <span className="lbl">Division</span>
                  <select
                    value={simDivision}
                    onChange={(e) => setSimDivision(e.target.value)}
                  >
                    <option value="">None / Firmwide</option>
                    {divisions.map((d) => (
                      <option key={d.division_id} value={d.division_id}>
                        {d.display_name}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="form-field">
                  <span className="lbl">Context labels (comma-separated)</span>
                  <input
                    value={simLabels}
                    onChange={(e) => setSimLabels(e.target.value)}
                    placeholder="e.g. mnpi, credit"
                  />
                </label>
              </div>

              <label className="lbl" style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                <input
                  type="checkbox"
                  checked={simUntrusted}
                  onChange={(e) => setSimUntrusted(e.target.checked)}
                />
                Simulate untrusted / external data in context (FIDES taint)
              </label>

              <label className="form-field">
                <span className="lbl">Tool arguments JSON</span>
                <textarea
                  rows={2}
                  value={simArgsJson}
                  onChange={(e) => setSimArgsJson(e.target.value)}
                  style={{ fontFamily: "var(--font-mono)", fontSize: 12 }}
                />
              </label>

              {simResult && (
                <div
                  className={simResult.required ? "admin-preview-box" : "admin-notice-bar"}
                  style={{ flexDirection: "column", alignItems: "flex-start", gap: 6 }}
                >
                  <strong>
                    {simResult.required
                      ? `Approval REQUIRED (${simResult.matched_policies.length} matching rule${simResult.matched_policies.length === 1 ? "" : "s"})`
                      : "No approval required — tool executes directly"}
                  </strong>
                  {simResult.matched_policies.length > 0 && (
                    <div style={{ display: "flex", flexWrap: "wrap", gap: 5 }}>
                      {simResult.matched_policies.map((m) => (
                        <Badge key={m.policy_id} variant="outline">
                          {m.name} ({m.owner_tier})
                        </Badge>
                      ))}
                    </div>
                  )}
                  {simResult.stages.length > 0 && (
                    <div className="stage-chain">
                      {simResult.stages.map((st, idx) => (
                        <span key={idx} className="stage-node">
                          <span className="stage-num">{idx + 1}</span>
                          {st.role}
                          {st.division_id ? ` (${st.division_id})` : ""}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </form>
            <div className="admin-modal-foot">
              <Button variant="outline" onClick={() => setSimOpen(false)}>
                Close
              </Button>
              <Button
                type="submit"
                form="policy-sim-form"
                variant="accent"
                disabled={simRunning}
              >
                {simRunning ? "Simulating…" : "Run simulation"}
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
