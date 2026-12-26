import {
  Check,
  Clock,
  Power,
  Plus,
  Search,
  Settings2,
  ShieldAlert,
  Sliders,
  Trash2,
  X,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";

import type { Division, Space } from "@/lib/api";
import { confirmDialog } from "@/lib/confirm";
import {
  featureFlagsApi,
  type FeatureApprovalPolicy,
  type FeatureCatalogResponse,
  type FeatureChangeRequest,
  type FeatureFlagItem,
  type FeatureTarget,
  type FeatureTargetKind,
  type PrivateRoomPolicy,
} from "@/lib/feature-flags";
import { cn, dateTime } from "@/lib/utils";
import { Badge, Button } from "../ui/primitives";

type AdminFeaturesTabProps = {
  divisions: Division[];
  spaces: Space[];
  onChanged?: () => void;
};

const CATEGORY_LABELS: Record<string, string> = {
  all: "All",
  workspaces: "Workspaces",
  automations: "Automations",
  room_tools: "In-room & docs",
  integrations: "Integrations",
  ai_controls: "AI controls",
};

function targetLabel(t: FeatureTarget): string {
  if (t.label) return t.label;
  if (t.kind === "owner") return "Feature owner";
  return `${t.kind}:${t.id ?? ""}`;
}

function summarizeRequest(req: FeatureChangeRequest): string {
  const ds = req.desired_state || {};
  if (req.action === "lift_kill") return "Lift emergency kill switch";
  if (req.action === "enable") return "Enable globally";
  if (req.action === "disable") return "Disable globally";
  if (req.action === "set_rule") return `${ds.effect === "deny" ? "Deny" : "Allow"} ${ds.scope_kind}:${ds.scope_id}`;
  if (req.action === "remove_rule") return `Remove ${ds.scope_kind}:${ds.scope_id} rule`;
  return req.action;
}

export function AdminFeaturesTab({ divisions, spaces, onChanged }: AdminFeaturesTabProps) {
  const [catalog, setCatalog] = useState<FeatureCatalogResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState("all");

  // Modals
  const [ruleModal, setRuleModal] = useState<FeatureFlagItem | null>(null);
  const [govModal, setGovModal] = useState<FeatureFlagItem | null>(null);
  const [killModal, setKillModal] = useState<FeatureFlagItem | null>(null);

  const load = useCallback(async () => {
    try {
      const data = await featureFlagsApi.catalog();
      setCatalog(data);
    } catch (err) {
      toast.error((err as Error).message || "Could not load feature flags");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const filteredFeatures = useMemo(() => {
    if (!catalog) return [];
    const q = search.trim().toLowerCase();
    return catalog.features.filter((f) => {
      if (category !== "all" && f.category !== category) return false;
      if (!q) return true;
      return (
        f.feature_key.toLowerCase().includes(q) ||
        f.display_name.toLowerCase().includes(q) ||
        f.description.toLowerCase().includes(q)
      );
    });
  }, [catalog, category, search]);

  const pendingRequests = useMemo(
    () => (catalog?.requests ?? []).filter((r) => r.status === "pending" || r.status === "scheduled"),
    [catalog],
  );
  const recentRequests = useMemo(
    () => (catalog?.requests ?? []).filter((r) => r.status !== "pending" && r.status !== "scheduled").slice(0, 15),
    [catalog],
  );

  const setFirmPrivateRoomPolicy = async (policy: PrivateRoomPolicy) => {
    if (!catalog?.can_govern) return;
    setBusyKey("__settings__");
    try {
      await featureFlagsApi.updateSettings(policy);
      toast.success(
        policy === "intersection"
          ? "Private rooms now require every member to have a feature enabled"
          : "Private rooms now follow the acting user's feature flags",
      );
      await load();
      onChanged?.();
    } catch (err) {
      toast.error((err as Error).message || "Could not save private room policy");
    } finally {
      setBusyKey(null);
    }
  };

  const executeKillSwitch = async (f: FeatureFlagItem, nextKilled: boolean, reason: string) => {
    setBusyKey(f.feature_key);
    try {
      const res = await featureFlagsApi.kill(f.feature_key, nextKilled, reason);
      if (res.workflow_warning) toast.warning(res.workflow_warning);
      if (res.applied) {
        toast.success(nextKilled ? `Kill switch activated for ${f.display_name}` : `Kill switch lifted for ${f.display_name}`);
      } else {
        toast.success(`Submitted approval request to lift kill switch for ${f.display_name}`);
      }
      await load();
      onChanged?.();
    } catch (err) {
      toast.error((err as Error).message || "Could not toggle kill switch");
    } finally {
      setBusyKey(null);
    }
  };

  const toggleKillSwitch = async (f: FeatureFlagItem) => {
    if (!f.kill_switched) {
      setKillModal(f);
      return;
    }
    const ok = await confirmDialog({
      title: `Lift kill switch for "${f.display_name}"?`,
      body: "If this feature requires approval stages, a Temporal approval request will be started.",
      confirm: "Lift kill switch",
    });
    if (!ok) return;
    await executeKillSwitch(f, false, "Lift emergency kill switch");
  };

  const quickToggleGlobal = async (f: FeatureFlagItem) => {
    const action = f.default_enabled ? "disable" : "enable";
    if (action === "disable") {
      const ok = await confirmDialog({
        title: `Disable "${f.display_name}" globally?`,
        body: "This immediately hides the feature across the firm (unless overridden by a narrower Allow rule).",
        confirm: "Disable globally",
        danger: true,
      });
      if (!ok) return;
    }
    setBusyKey(f.feature_key);
    try {
      const res = await featureFlagsApi.createRequest({
        feature_key: f.feature_key,
        action,
        reason: `${action === "enable" ? "Enable" : "Disable"} ${f.display_name} globally`,
      });
      if (res.workflow_warning) toast.warning(res.workflow_warning);
      if (res.applied) {
        toast.success(`${f.display_name} ${action === "enable" ? "enabled" : "disabled"} immediately`);
      } else {
        toast.success(`Approval workflow started to ${action} ${f.display_name}`);
      }
      await load();
      onChanged?.();
    } catch (err) {
      toast.error((err as Error).message || "Could not submit feature change");
    } finally {
      setBusyKey(null);
    }
  };

  const removeRule = async (f: FeatureFlagItem, scopeKind: FeatureFlagItem["rules"][number]["scope_kind"], scopeId: string) => {
    setBusyKey(`${f.feature_key}:${scopeKind}:${scopeId}`);
    try {
      const res = await featureFlagsApi.createRequest({
        feature_key: f.feature_key,
        action: "remove_rule",
        scope_kind: scopeKind,
        scope_id: scopeId,
        reason: `Remove ${scopeKind}:${scopeId} override`,
      });
      toast.success(res.applied ? "Override removed immediately" : "Approval workflow started to remove override");
      await load();
      onChanged?.();
    } catch (err) {
      toast.error((err as Error).message || "Could not remove rule");
    } finally {
      setBusyKey(null);
    }
  };

  const decideRequest = async (req: FeatureChangeRequest, allow: boolean) => {
    setBusyKey(req.request_id);
    try {
      const res = await featureFlagsApi.decideRequest(req.request_id, allow);
      if (!allow) toast.success("Request declined");
      else if (res.applied) toast.success(`Approved & applied to ${req.feature_name || req.feature_key}`);
      else toast.success("Stage approved — advanced to next approver");
      await load();
      onChanged?.();
    } catch (err) {
      toast.error((err as Error).message || "Could not record decision");
    } finally {
      setBusyKey(null);
    }
  };

  const cancelRequest = async (req: FeatureChangeRequest) => {
    setBusyKey(req.request_id);
    try {
      await featureFlagsApi.cancelRequest(req.request_id);
      toast.success("Request cancelled");
      await load();
    } catch (err) {
      toast.error((err as Error).message || "Could not cancel request");
    } finally {
      setBusyKey(null);
    }
  };

  if (loading && !catalog) {
    return <div className="lbl">Loading feature flags…</div>;
  }
  if (!catalog) {
    return <div className="alert-box">Could not load feature flag catalog.</div>;
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }} data-testid="admin-features-tab">
      {/* Firm-wide customizable private-room policy */}
      <div className="policy-card">
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, flexWrap: "wrap", minWidth: 0 }}>
          <div style={{ minWidth: 0, flex: "1 1 240px" }}>
            <strong style={{ fontSize: 13.5, display: "flex", alignItems: "center", gap: 6 }}>
              <Sliders size={14} /> Private rooms with mixed entitlements
            </strong>
            <p className="lbl" style={{ margin: "3px 0 0" }}>
              Choose how in-room features behave when room members have different flags. Can also be overridden per feature.
            </p>
          </div>
          <div className="seg" role="group" aria-label="Private room mixed-entitlement policy" style={{ maxWidth: "100%" }}>
            <button
              type="button"
              className={cn(catalog.settings.private_room_policy === "acting_user" && "on")}
              disabled={!catalog.can_govern || busyKey === "__settings__"}
              onClick={() => void setFirmPrivateRoomPolicy("acting_user")}
            >
              Acting user&apos;s flags
            </button>
            <button
              type="button"
              className={cn(catalog.settings.private_room_policy === "intersection" && "on")}
              disabled={!catalog.can_govern || busyKey === "__settings__"}
              onClick={() => void setFirmPrivateRoomPolicy("intersection")}
            >
              Room intersection (all members)
            </button>
          </div>
        </div>
      </div>

      {/* Pending Temporal approval requests */}
      {pendingRequests.length > 0 && (
        <div className="policy-card" style={{ borderColor: "var(--warn-line)" }}>
          <strong style={{ fontSize: 13.5, display: "flex", alignItems: "center", gap: 6 }}>
            <Clock size={14} /> Pending & scheduled approvals ({pendingRequests.length})
          </strong>
          <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            {pendingRequests.map((req) => (
              <div
                key={req.request_id}
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: 10,
                  flexWrap: "wrap",
                  padding: "8px 10px",
                  borderRadius: 8,
                  background: "var(--surface-subtle)",
                }}
              >
                <div style={{ display: "flex", flexDirection: "column", gap: 3, minWidth: 0 }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                    <strong style={{ fontSize: 13 }}>{req.feature_name || req.feature_key}</strong>
                    <Badge variant="outline">{summarizeRequest(req)}</Badge>
                    <Badge variant={req.status === "scheduled" ? "secondary" : "warning"}>{req.status}</Badge>
                    {req.workflow_id && <span className="lbl">Temporal</span>}
                  </div>
                  <span className="lbl">
                    By {req.requested_by_name || req.requested_by} · {dateTime(req.created_at)}
                    {req.stages.length > 0 && ` · Stage ${Math.min(req.current_stage + 1, req.stages.length)}/${req.stages.length}`}
                    {req.expires_at && ` · Time-boxed until ${dateTime(req.expires_at)}`}
                    {req.reason ? ` · "${req.reason}"` : ""}
                  </span>
                </div>
                <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                  {req.can_decide && req.status === "pending" && (
                    <>
                      <Button
                        size="sm"
                        variant="accent"
                        disabled={busyKey === req.request_id}
                        onClick={() => void decideRequest(req, true)}
                      >
                        <Check size={12} /> Approve
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={busyKey === req.request_id}
                        onClick={() => void decideRequest(req, false)}
                      >
                        <X size={12} /> Decline
                      </Button>
                    </>
                  )}
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={busyKey === req.request_id}
                    onClick={() => void cancelRequest(req)}
                  >
                    Cancel
                  </Button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Search & Category Filter */}
      <div className="admin-toolbar">
        <div className="admin-search-wrap">
          <Search size={13} className="nav-search-icon" style={{ position: "absolute", top: 10, color: "var(--muted-text)" }} />
          <input
            className="admin-search-input"
            placeholder="Filter features…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          {search && (
            <button type="button" className="admin-search-clear" onClick={() => setSearch("")} aria-label="Clear filter">
              <X size={12} />
            </button>
          )}
        </div>
        <div className="seg" role="group" aria-label="Feature category">
          {Object.entries(CATEGORY_LABELS).map(([id, label]) => (
            <button
              key={id}
              type="button"
              className={cn(category === id && "on")}
              onClick={() => setCategory(id)}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {/* Feature List */}
      <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        {filteredFeatures.map((f) => {
          const isBusy = busyKey === f.feature_key;
          const stageSummary =
            f.approval_policy.enable_stages.length === 0
              ? "Direct toggle (no approval)"
              : f.approval_policy.enable_stages.map(targetLabel).join(" → ");
          return (
            <div
              key={f.feature_key}
              className="policy-card"
              data-testid={`feature-row-${f.feature_key}`}
              style={f.kill_switched ? { borderColor: "var(--alert-line)" } : undefined}
            >
              <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: 12, flexWrap: "wrap" }}>
                <div style={{ display: "flex", flexDirection: "column", gap: 4, flex: "1 1 320px" }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                    <strong style={{ fontSize: 13.5 }}>{f.display_name}</strong>
                    <code style={{ fontSize: 11, color: "var(--muted-text)" }}>{f.feature_key}</code>
                    {f.kill_switched ? (
                      <Badge variant="destructive">Kill-switched</Badge>
                    ) : f.default_enabled ? (
                      <Badge variant="success">Default ON</Badge>
                    ) : (
                      <Badge variant="outline">Default OFF</Badge>
                    )}
                    {f.private_room_policy && (
                      <Badge variant="secondary">
                        Rooms: {f.private_room_policy === "intersection" ? "Intersection" : "Acting user"}
                      </Badge>
                    )}
                  </div>
                  <p className="lbl" style={{ margin: 0 }}>{f.description}</p>
                  <div className="lbl" style={{ display: "flex", flexWrap: "wrap", gap: 10, marginTop: 2 }}>
                    <span>Owners: {f.owners.map(targetLabel).join(", ") || "None"}</span>
                    <span>· Approval: {stageSummary}</span>
                    {f.kill_switched && f.kill_reason && (
                      <span style={{ color: "var(--alert-ink)" }}>· Killed: {f.kill_reason}</span>
                    )}
                  </div>
                </div>

                <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={isBusy}
                    onClick={() => void quickToggleGlobal(f)}
                  >
                    <Power size={12} /> {f.default_enabled ? "Disable globally" : "Enable globally"}
                  </Button>
                  <Button size="sm" variant="outline" onClick={() => setRuleModal(f)}>
                    <Plus size={12} /> Scoped rule
                  </Button>
                  {catalog.can_govern && (
                    <Button size="sm" variant="ghost" onClick={() => setGovModal(f)} title="Configure owners & approval workflow">
                      <Settings2 size={13} /> Owners & rules
                    </Button>
                  )}
                  {f.can_kill && (
                    <Button
                      size="sm"
                      variant={f.kill_switched ? "accent" : "ghost"}
                      disabled={isBusy}
                      onClick={() => void toggleKillSwitch(f)}
                      title={f.kill_switched ? "Lift emergency kill switch" : "Instant emergency kill switch"}
                    >
                      <ShieldAlert size={13} /> {f.kill_switched ? "Lift kill" : "Kill"}
                    </Button>
                  )}
                </div>
              </div>

              {/* Active scoped overrides */}
              {f.rules.length > 0 && (
                <div style={{ display: "flex", flexWrap: "wrap", gap: 6, paddingTop: 4, borderTop: "1px solid var(--line)" }}>
                  {f.rules.map((r) => (
                    <span
                      key={r.rule_id}
                      style={{
                        display: "inline-flex",
                        alignItems: "center",
                        gap: 6,
                        padding: "3px 8px",
                        borderRadius: 999,
                        fontSize: 12,
                        background: r.effect === "deny" ? "var(--alert-bg)" : "var(--surface-subtle)",
                        border: "1px solid var(--line)",
                      }}
                    >
                      <strong>{r.effect === "deny" ? "Deny" : "Allow"}</strong>
                      <span>{r.scope_kind}:{r.scope_id}</span>
                      {r.expires_at && <span className="lbl">until {dateTime(r.expires_at)}</span>}
                      <button
                        type="button"
                        className="icon-tiny"
                        aria-label={`Remove ${r.scope_kind}:${r.scope_id} rule`}
                        disabled={busyKey === `${f.feature_key}:${r.scope_kind}:${r.scope_id}`}
                        onClick={() => void removeRule(f, r.scope_kind, r.scope_id)}
                      >
                        <Trash2 size={11} />
                      </button>
                    </span>
                  ))}
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* Recent history */}
      {recentRequests.length > 0 && (
        <details className="admin-pipeline-box">
          <summary>Recent feature change history ({recentRequests.length})</summary>
          <div style={{ display: "flex", flexDirection: "column", gap: 6, marginTop: 8 }}>
            {recentRequests.map((r) => (
              <div key={r.request_id} style={{ display: "flex", justifyContent: "space-between", gap: 8, flexWrap: "wrap" }}>
                <span>
                  <strong>{r.feature_name || r.feature_key}</strong> — {summarizeRequest(r)}
                  {r.reverted_at ? " (reverted)" : ""}
                </span>
                <span className="lbl">
                  {r.status} · {r.requested_by} · {dateTime(r.created_at)}
                </span>
              </div>
            ))}
          </div>
        </details>
      )}

      {/* Scoped Rule / Change Request Modal */}
      {ruleModal && (
        <RuleRequestModal
          feature={ruleModal}
          divisions={divisions}
          spaces={spaces}
          groups={catalog.groups}
          onClose={() => setRuleModal(null)}
          onDone={() => {
            setRuleModal(null);
            void load();
            onChanged?.();
          }}
        />
      )}

      {/* Governance (Owners & Approval Workflow) Modal */}
      {govModal && (
        <GovernanceModal
          feature={govModal}
          roles={catalog.roles}
          groups={catalog.groups}
          onClose={() => setGovModal(null)}
          onDone={() => {
            setGovModal(null);
            void load();
            onChanged?.();
          }}
        />
      )}

      {/* In-app Emergency Kill Switch Modal (H5) */}
      {killModal && (
        <KillSwitchModal
          feature={killModal}
          onClose={() => setKillModal(null)}
          onConfirm={(reason) => {
            const target = killModal;
            setKillModal(null);
            void executeKillSwitch(target, true, reason);
          }}
        />
      )}
    </div>
  );
}

function KillSwitchModal({
  feature,
  onClose,
  onConfirm,
}: {
  feature: FeatureFlagItem;
  onClose: () => void;
  onConfirm: (reason: string) => void;
}) {
  const [reason, setReason] = useState("");
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <div className="overlay" role="dialog" aria-modal="true" aria-label={`Emergency kill switch for ${feature.display_name}`}>
      <form
        className="policy-card"
        style={{ width: "min(440px, 92vw)", gap: 12 }}
        onSubmit={(e) => {
          e.preventDefault();
          onConfirm(reason);
        }}
      >
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <strong style={{ display: "flex", alignItems: "center", gap: 6, color: "var(--alert-ink)" }}>
            <ShieldAlert size={15} /> Emergency kill switch: {feature.display_name}
          </strong>
          <button type="button" className="icon-tiny" onClick={onClose} aria-label="Close">
            <X size={15} />
          </button>
        </div>
        <p className="lbl" style={{ margin: 0 }}>
          Immediately disables this feature for everyone across the firm, overriding all scoped allow rules.
        </p>
        <label className="lbl" style={{ display: "flex", flexDirection: "column", gap: 4 }}>
          Reason (optional, recorded in audit log)
          <input
            autoFocus
            className="admin-search-input"
            style={{ paddingLeft: 10 }}
            placeholder="e.g. Incident response, compliance hold…"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
          />
        </label>
        <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
          <Button type="button" variant="ghost" onClick={onClose}>Cancel</Button>
          <Button type="submit" variant="destructive">Activate kill switch</Button>
        </div>
      </form>
    </div>
  );
}

function RuleRequestModal({
  feature,
  divisions,
  spaces,
  groups,
  onClose,
  onDone,
}: {
  feature: FeatureFlagItem;
  divisions: Division[];
  spaces: Space[];
  groups: { group_id: string; display_name: string }[];
  onClose: () => void;
  onDone: () => void;
}) {
  const [scopeKind, setScopeKind] = useState<"division" | "space" | "group" | "user" | "global">("division");
  const [scopeId, setScopeId] = useState(divisions[0]?.division_id ?? "");
  const [effect, setEffect] = useState<"allow" | "deny">("allow");
  const [reason, setReason] = useState("");
  const [scheduledFor, setScheduledFor] = useState("");
  const [expiresHours, setExpiresHours] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (scopeKind !== "global" && !scopeId.trim()) {
      toast.error("Choose a target scope");
      return;
    }
    setSaving(true);
    try {
      const schedMs = scheduledFor ? Date.parse(scheduledFor) : NaN;
      const scheduled_for = Number.isFinite(schedMs) ? new Date(schedMs).toISOString() : undefined;
      const baseMs = Number.isFinite(schedMs) && schedMs > Date.now() ? schedMs : Date.now();
      const hrs = Number(expiresHours);
      const expires_at =
        Number.isFinite(hrs) && hrs > 0 ? new Date(baseMs + hrs * 3600_000).toISOString() : undefined;
      const res = await featureFlagsApi.createRequest({
        feature_key: feature.feature_key,
        action: "set_rule",
        scope_kind: scopeKind,
        scope_id: scopeKind === "global" ? "*" : scopeId.trim(),
        effect,
        reason,
        scheduled_for,
        expires_at,
      });
      if (res.workflow_warning) toast.warning(res.workflow_warning);
      toast.success(
        res.applied
          ? `Rule applied immediately for ${feature.display_name}`
          : `Temporal approval workflow started for ${feature.display_name}`,
      );
      onDone();
    } catch (err) {
      toast.error((err as Error).message || "Could not submit rule");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="overlay" role="dialog" aria-modal="true" aria-label={`Add scoped rule for ${feature.display_name}`}>
      <form className="policy-card" style={{ width: "min(480px, 92vw)", gap: 12 }} onSubmit={(e) => void submit(e)}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <strong>Scoped rule: {feature.display_name}</strong>
          <button type="button" className="icon-tiny" onClick={onClose} aria-label="Close">
            <X size={15} />
          </button>
        </div>

        <label className="lbl" style={{ display: "flex", flexDirection: "column", gap: 4 }}>
          Effect
          <select className="admin-search-input" style={{ paddingLeft: 10 }} value={effect} onChange={(e) => setEffect(e.target.value as "allow" | "deny")}>
            <option value="allow">Allow</option>
            <option value="deny">Deny</option>
          </select>
        </label>

        <label className="lbl" style={{ display: "flex", flexDirection: "column", gap: 4 }}>
          Scope
          <select
            className="admin-search-input"
            style={{ paddingLeft: 10 }}
            value={scopeKind}
            onChange={(e) => {
              const next = e.target.value as typeof scopeKind;
              setScopeKind(next);
              if (next === "division") setScopeId(divisions[0]?.division_id ?? "");
              else if (next === "space") setScopeId(spaces[0]?.space_id ?? "");
              else if (next === "group") setScopeId(groups[0]?.group_id ?? "");
              else if (next === "global") setScopeId("*");
              else setScopeId("");
            }}
          >
            <option value="division">Division</option>
            <option value="space">Space / room</option>
            <option value="group">ACG / Entra group</option>
            <option value="user">Specific user</option>
            <option value="global">Global (firm-wide)</option>
          </select>
        </label>

        {scopeKind === "division" && (
          <label className="lbl" style={{ display: "flex", flexDirection: "column", gap: 4 }}>
            Division
            <select className="admin-search-input" style={{ paddingLeft: 10 }} value={scopeId} onChange={(e) => setScopeId(e.target.value)}>
              {divisions.map((d) => (
                <option key={d.division_id} value={d.division_id}>{d.display_name}</option>
              ))}
            </select>
          </label>
        )}
        {scopeKind === "space" && (
          <label className="lbl" style={{ display: "flex", flexDirection: "column", gap: 4 }}>
            Space
            <select className="admin-search-input" style={{ paddingLeft: 10 }} value={scopeId} onChange={(e) => setScopeId(e.target.value)}>
              {spaces.map((s) => (
                <option key={s.space_id} value={s.space_id}>{s.name} ({s.kind})</option>
              ))}
            </select>
          </label>
        )}
        {scopeKind === "group" && (
          <label className="lbl" style={{ display: "flex", flexDirection: "column", gap: 4 }}>
            Group
            <select className="admin-search-input" style={{ paddingLeft: 10 }} value={scopeId} onChange={(e) => setScopeId(e.target.value)}>
              {groups.map((g) => (
                <option key={g.group_id} value={g.group_id}>{g.display_name} ({g.group_id})</option>
              ))}
            </select>
          </label>
        )}
        {scopeKind === "user" && (
          <label className="lbl" style={{ display: "flex", flexDirection: "column", gap: 4 }}>
            User ID
            <input
              className="admin-search-input"
              style={{ paddingLeft: 10 }}
              placeholder="e.g. ana"
              value={scopeId}
              onChange={(e) => setScopeId(e.target.value)}
            />
          </label>
        )}

        <label className="lbl" style={{ display: "flex", flexDirection: "column", gap: 4 }}>
          Optional scheduled go-live (local time — leave blank for immediate)
          <input
            type="datetime-local"
            className="admin-search-input"
            style={{ paddingLeft: 10 }}
            value={scheduledFor}
            onChange={(e) => setScheduledFor(e.target.value)}
          />
        </label>

        <label className="lbl" style={{ display: "flex", flexDirection: "column", gap: 4 }}>
          Optional time-box duration (hours — Temporal auto-reverts when elapsed)
          <input
            type="number"
            min="1"
            max="8760"
            className="admin-search-input"
            style={{ paddingLeft: 10 }}
            placeholder="Leave blank for permanent"
            value={expiresHours}
            onChange={(e) => setExpiresHours(e.target.value)}
          />
        </label>

        <label className="lbl" style={{ display: "flex", flexDirection: "column", gap: 4 }}>
          Justification
          <input
            className="admin-search-input"
            style={{ paddingLeft: 10 }}
            placeholder="Why is this change needed?"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
          />
        </label>

        <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
          <Button type="button" variant="ghost" onClick={onClose}>Cancel</Button>
          <Button type="submit" variant="accent" disabled={saving}>
            {saving ? "Submitting…" : "Submit"}
          </Button>
        </div>
      </form>
    </div>
  );
}

function GovernanceModal({
  feature,
  roles,
  groups,
  onClose,
  onDone,
}: {
  feature: FeatureFlagItem;
  roles: { role_id: string; name: string; built_in: boolean }[];
  groups: { group_id: string; display_name: string }[];
  onClose: () => void;
  onDone: () => void;
}) {
  const [owners, setOwners] = useState<FeatureTarget[]>(feature.owners);
  const [stages, setStages] = useState<FeatureTarget[]>(feature.approval_policy.enable_stages);
  const [disableNeedsApproval, setDisableNeedsApproval] = useState(feature.approval_policy.disable_requires_approval);
  const [allowSelfApprove, setAllowSelfApprove] = useState(feature.approval_policy.allow_owner_self_approve);
  const [reminderHours, setReminderHours] = useState(String(feature.approval_policy.reminder_hours ?? 24));
  const [ttlHours, setTtlHours] = useState(String(feature.approval_policy.ttl_hours ?? 168));
  const [privateRoomPolicy, setPrivateRoomPolicy] = useState<"inherit" | PrivateRoomPolicy>(
    feature.private_room_policy ?? "inherit",
  );
  const [newOwnerKind, setNewOwnerKind] = useState<Exclude<FeatureTargetKind, "owner">>("role");
  const [newOwnerId, setNewOwnerId] = useState(roles[0]?.role_id ?? "platform_admin");
  const [newStageKind, setNewStageKind] = useState<FeatureTargetKind>("role");
  const [newStageId, setNewStageId] = useState("compliance_admin");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const addOwner = () => {
    if (!newOwnerId.trim()) return;
    setOwners((prev) => [...prev, { kind: newOwnerKind, id: newOwnerId.trim() }]);
  };

  const addStage = () => {
    if (stages.length >= 4) return;
    if (newStageKind === "owner") {
      setStages((prev) => [...prev, { kind: "owner", label: "Feature owner" }]);
      return;
    }
    if (!newStageId.trim()) return;
    setStages((prev) => [...prev, { kind: newStageKind, id: newStageId.trim() }]);
  };

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!owners.length) {
      toast.error("At least one feature owner is required");
      return;
    }
    setSaving(true);
    try {
      const approval_policy: FeatureApprovalPolicy = {
        enable_stages: stages,
        disable_requires_approval: disableNeedsApproval,
        allow_owner_self_approve: allowSelfApprove,
        reminder_hours: Math.max(1, Number(reminderHours) || 24),
        ttl_hours: Math.max(1, Number(ttlHours) || 168),
      };
      await featureFlagsApi.updateGovernance(feature.feature_key, {
        owners,
        approval_policy,
        private_room_policy: privateRoomPolicy,
      });
      toast.success(`Updated ownership & approval rules for ${feature.display_name}`);
      onDone();
    } catch (err) {
      toast.error((err as Error).message || "Could not save governance");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="overlay" role="dialog" aria-modal="true" aria-label={`Governance for ${feature.display_name}`}>
      <form className="policy-card" style={{ width: "min(560px, 94vw)", maxHeight: "88vh", overflowY: "auto", gap: 12 }} onSubmit={(e) => void save(e)}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <strong>Owners & approval workflow: {feature.display_name}</strong>
          <button type="button" className="icon-tiny" onClick={onClose} aria-label="Close">
            <X size={15} />
          </button>
        </div>

        {/* Owners */}
        <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
          <strong style={{ fontSize: 12.5 }}>Feature owners</strong>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
            {owners.map((o, idx) => (
              <span key={`${o.kind}:${o.id}:${idx}`} className="admin-tab-count" style={{ display: "inline-flex", alignItems: "center", gap: 4, padding: "3px 8px" }}>
                {targetLabel(o)}
                <button type="button" className="icon-tiny" onClick={() => setOwners((p) => p.filter((_, i) => i !== idx))}>
                  <X size={10} />
                </button>
              </span>
            ))}
          </div>
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
            <select
              className="admin-search-input"
              style={{ width: 130, paddingLeft: 8 }}
              value={newOwnerKind}
              onChange={(e) => {
                const k = e.target.value as Exclude<FeatureTargetKind, "owner">;
                setNewOwnerKind(k);
                if (k === "role") setNewOwnerId(roles[0]?.role_id ?? "platform_admin");
                else if (k === "group") setNewOwnerId(groups[0]?.group_id ?? "");
                else setNewOwnerId("");
              }}
            >
              <option value="role">Role</option>
              <option value="user">User</option>
              <option value="group">Group</option>
              <option value="permission">Permission</option>
            </select>
            {newOwnerKind === "role" ? (
              <select className="admin-search-input" style={{ flex: 1, paddingLeft: 8 }} value={newOwnerId} onChange={(e) => setNewOwnerId(e.target.value)}>
                {roles.map((r) => (
                  <option key={r.role_id} value={r.role_id}>{r.name}</option>
                ))}
              </select>
            ) : newOwnerKind === "group" ? (
              <select className="admin-search-input" style={{ flex: 1, paddingLeft: 8 }} value={newOwnerId} onChange={(e) => setNewOwnerId(e.target.value)}>
                {groups.map((g) => (
                  <option key={g.group_id} value={g.group_id}>{g.display_name}</option>
                ))}
              </select>
            ) : (
              <input
                className="admin-search-input"
                style={{ flex: 1, paddingLeft: 8 }}
                placeholder={newOwnerKind === "user" ? "principal_id (e.g. ana)" : "permission id"}
                value={newOwnerId}
                onChange={(e) => setNewOwnerId(e.target.value)}
              />
            )}
            <Button type="button" size="sm" variant="outline" onClick={addOwner}>Add owner</Button>
          </div>
        </div>

        {/* Approval stages */}
        <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
          <strong style={{ fontSize: 12.5 }}>Temporal approval stages (for enabling / widening)</strong>
          {stages.length === 0 ? (
            <span className="lbl">No approval stages — owners can toggle directly.</span>
          ) : (
            <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
              {stages.map((st, idx) => (
                <span key={`${st.kind}:${st.id}:${idx}`} className="admin-tab-count" style={{ display: "inline-flex", alignItems: "center", gap: 4, padding: "3px 8px" }}>
                  {idx + 1}. {targetLabel(st)}
                  <button type="button" className="icon-tiny" onClick={() => setStages((p) => p.filter((_, i) => i !== idx))}>
                    <X size={10} />
                  </button>
                </span>
              ))}
            </div>
          )}
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
            <select
              className="admin-search-input"
              style={{ width: 130, paddingLeft: 8 }}
              value={newStageKind}
              onChange={(e) => {
                const k = e.target.value as FeatureTargetKind;
                setNewStageKind(k);
                if (k === "role") setNewStageId(roles[0]?.role_id ?? "compliance_admin");
                else if (k === "group") setNewStageId(groups[0]?.group_id ?? "");
                else setNewStageId("");
              }}
            >
              <option value="owner">Feature owner</option>
              <option value="role">Role</option>
              <option value="user">User</option>
              <option value="group">Group</option>
              <option value="permission">Permission</option>
            </select>
            {newStageKind === "role" && (
              <select className="admin-search-input" style={{ flex: 1, paddingLeft: 8 }} value={newStageId} onChange={(e) => setNewStageId(e.target.value)}>
                {roles.map((r) => (
                  <option key={r.role_id} value={r.role_id}>{r.name}</option>
                ))}
              </select>
            )}
            {newStageKind === "group" && (
              <select className="admin-search-input" style={{ flex: 1, paddingLeft: 8 }} value={newStageId} onChange={(e) => setNewStageId(e.target.value)}>
                {groups.map((g) => (
                  <option key={g.group_id} value={g.group_id}>{g.display_name}</option>
                ))}
              </select>
            )}
            {(newStageKind === "user" || newStageKind === "permission") && (
              <input
                className="admin-search-input"
                style={{ flex: 1, paddingLeft: 8 }}
                placeholder={newStageKind === "user" ? "principal_id" : "permission id"}
                value={newStageId}
                onChange={(e) => setNewStageId(e.target.value)}
              />
            )}
            <Button type="button" size="sm" variant="outline" disabled={stages.length >= 4} onClick={addStage}>Add stage</Button>
          </div>
        </div>

        <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 13 }}>
          <input type="checkbox" checked={disableNeedsApproval} onChange={(e) => setDisableNeedsApproval(e.target.checked)} />
          Require approval workflow when disabling (emergency kill switch always remains immediate)
        </label>
        <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 13 }}>
          <input type="checkbox" checked={allowSelfApprove} onChange={(e) => setAllowSelfApprove(e.target.checked)} />
          Allow feature owner to self-approve single-stage requests
        </label>

        <div className="form-row-2">
          <label className="lbl" style={{ display: "flex", flexDirection: "column", gap: 4 }}>
            Reminder every (hours)
            <input type="number" min="1" max="720" className="admin-search-input" style={{ paddingLeft: 8 }} value={reminderHours} onChange={(e) => setReminderHours(e.target.value)} />
          </label>
          <label className="lbl" style={{ display: "flex", flexDirection: "column", gap: 4 }}>
            Expire request after (hours)
            <input type="number" min="1" max="2160" className="admin-search-input" style={{ paddingLeft: 8 }} value={ttlHours} onChange={(e) => setTtlHours(e.target.value)} />
          </label>
        </div>

        <label className="lbl" style={{ display: "flex", flexDirection: "column", gap: 4 }}>
          Private room mixed-entitlement policy (override for this feature)
          <select
            className="admin-search-input"
            style={{ paddingLeft: 8 }}
            value={privateRoomPolicy}
            onChange={(e) => setPrivateRoomPolicy(e.target.value as "inherit" | PrivateRoomPolicy)}
          >
            <option value="inherit">Inherit firm default</option>
            <option value="acting_user">Acting user&apos;s flags</option>
            <option value="intersection">Room intersection (all members)</option>
          </select>
        </label>

        <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
          <Button type="button" variant="ghost" onClick={onClose}>Cancel</Button>
          <Button type="submit" variant="accent" disabled={saving}>
            {saving ? "Saving…" : "Save governance"}
          </Button>
        </div>
      </form>
    </div>
  );
}
