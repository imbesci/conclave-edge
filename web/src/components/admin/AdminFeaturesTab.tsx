import { Check, Clock, Plus, Power, Settings2, ShieldAlert, Sliders, Trash2, X } from "lucide-react";
import { type Dispatch, type SetStateAction, useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";

import { ApiError, type Division, type Space } from "@/lib/api";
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
import { Modal } from "../ui/Modal";
import { Badge, Button } from "../ui/primitives";
import { AdminCard, AdminDetailsBox, AdminField, AdminFilterBar, AdminToggle } from "./AdminPrimitives";

type AdminFeaturesTabProps = {
  divisions: Division[];
  spaces: Space[];
  onChanged?: () => void;
  onApprovalsChanged?: () => void;
};

const CATEGORY_LABELS: Record<string, string> = {
  all: "All",
  workspaces: "Workspaces",
  room_tools: "Documents & sandbox",
  automations: "Automations & briefings",
  ai_controls: "AI & quality",
  integrations: "Sign-off & integrations",
};

const targetLabel = (t: FeatureTarget) =>
  t.label || (t.kind === "owner" ? "Feature owner" : `${t.kind}:${t.id ?? ""}`);

function summarizeRequest(req: FeatureChangeRequest): string {
  const ds = req.desired_state || {};
  if (req.action === "lift_kill") return "Lift emergency kill switch";
  if (req.action === "enable") return "Enable globally";
  if (req.action === "disable") return "Disable globally";
  if (req.action === "set_rule")
    return `${ds.effect === "deny" ? "Deny" : "Allow"} ${ds.scope_kind}:${ds.scope_id}`;
  if (req.action === "remove_rule") return `Remove ${ds.scope_kind}:${ds.scope_id} rule`;
  return req.action;
}

function useFeatureFilters(catalog: FeatureCatalogResponse | null, reloadAll: () => Promise<void>) {
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const runBusy = async (
    key: string,
    fn: () => Promise<void>,
    errMsg: string,
    onStale?: () => Promise<void> | void,
  ) => {
    setBusyKey(key);
    try {
      await fn();
    } catch (err) {
      toast.error((err as Error).message || errMsg);
      if (onStale && err instanceof ApiError && (err.status === 403 || err.status === 409)) {
        await onStale();
      }
    } finally {
      setBusyKey(null);
    }
  };
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState("all");
  const filteredFeatures = useMemo(() => {
    if (!catalog) return [];
    const q = search.trim().toLowerCase();
    return catalog.features.filter(
      (f) =>
        (category === "all" || f.category === category) &&
        (!q || [f.feature_key, f.display_name, f.description].some((s) => s.toLowerCase().includes(q))),
    );
  }, [catalog, category, search]);
  const pendingRequests = useMemo(
    () => (catalog?.requests ?? []).filter((r) => r.status === "pending" || r.status === "scheduled"),
    [catalog],
  );
  const recentRequests = useMemo(
    () =>
      (catalog?.requests ?? [])
        .filter((r) => r.status !== "pending" && r.status !== "scheduled")
        .slice(0, 15),
    [catalog],
  );
  const setFirmPrivateRoomPolicy = (policy: PrivateRoomPolicy) => {
    if (!catalog?.can_govern) return;
    void runBusy(
      "__settings__",
      async () => {
        await featureFlagsApi.updateSettings(policy);
        toast.success(
          policy === "intersection"
            ? "Private rooms now require every member to have a feature enabled"
            : "Private rooms now follow the acting user's feature flags",
        );
        await reloadAll();
      },
      "Could not save private room policy",
    );
  };
  return {
    busyKey,
    runBusy,
    search,
    setSearch,
    category,
    setCategory,
    filteredFeatures,
    pendingRequests,
    recentRequests,
    setFirmPrivateRoomPolicy,
  };
}

function useKillSwitches(
  onApprovalsChanged: (() => void) | undefined,
  reloadAll: () => Promise<void>,
  runBusy: (
    key: string,
    fn: () => Promise<void>,
    errMsg: string,
    onStale?: () => Promise<void> | void,
  ) => Promise<void>,
) {
  const executeKillSwitch = (f: FeatureFlagItem, nextKilled: boolean, reason: string) =>
    runBusy(
      f.feature_key,
      async () => {
        const res = await featureFlagsApi.kill(f.feature_key, nextKilled, reason);
        toast.success(
          res.applied
            ? nextKilled
              ? `Kill switch activated for ${f.display_name}`
              : `Kill switch lifted for ${f.display_name}`
            : `Submitted approval request to lift kill switch for ${f.display_name}`,
        );
        await reloadAll();
      },
      "Could not toggle kill switch",
    );
  const [killModal, setKillModal] = useState<FeatureFlagItem | null>(null);
  const toggleKillSwitch = async (f: FeatureFlagItem) => {
    if (!f.kill_switched) return setKillModal(f);
    const ok = await confirmDialog({
      title: `Lift kill switch for "${f.display_name}"?`,
      body: "If this feature requires approval stages, a Temporal approval request will be started.",
      confirm: "Lift kill switch",
    });
    if (ok) await executeKillSwitch(f, false, "Lift emergency kill switch");
  };
  const quickToggleGlobal = async (f: FeatureFlagItem) => {
    const action = f.default_enabled ? "disable" : "enable";
    if (
      action === "disable" &&
      !(await confirmDialog({
        title: `Disable "${f.display_name}" globally?`,
        body: "This immediately hides the feature across the firm (unless overridden by a narrower Allow rule).",
        confirm: "Disable globally",
        danger: true,
      }))
    )
      return;
    await runBusy(
      f.feature_key,
      async () => {
        const res = await featureFlagsApi.createRequest({
          feature_key: f.feature_key,
          action,
          reason: `${action === "enable" ? "Enable" : "Disable"} ${f.display_name} globally`,
        });
        toast.success(
          res.applied
            ? `${f.display_name} ${action === "enable" ? "enabled" : "disabled"} immediately`
            : `Approval workflow started to ${action} ${f.display_name}`,
        );
        await reloadAll();
      },
      "Could not submit feature change",
    );
  };
  const removeRule = (
    f: FeatureFlagItem,
    scopeKind: FeatureFlagItem["rules"][number]["scope_kind"],
    scopeId: string,
  ) =>
    runBusy(
      `${f.feature_key}:${scopeKind}:${scopeId}`,
      async () => {
        const res = await featureFlagsApi.createRequest({
          feature_key: f.feature_key,
          action: "remove_rule",
          scope_kind: scopeKind,
          scope_id: scopeId,
          reason: `Remove ${scopeKind}:${scopeId} override`,
        });
        toast.success(
          res.applied ? "Override removed immediately" : "Approval workflow started to remove override",
        );
        await reloadAll();
      },
      "Could not remove rule",
    );
  const refreshStaleApproval = async () => {
    await reloadAll();
    onApprovalsChanged?.();
  };
  return {
    executeKillSwitch,
    killModal,
    setKillModal,
    toggleKillSwitch,
    quickToggleGlobal,
    removeRule,
    refreshStaleApproval,
  };
}

type PrivateRoomPolicyCardProps = {
  catalog: FeatureCatalogResponse;
  busyKey: string | null;
  setFirmPrivateRoomPolicy: (policy: PrivateRoomPolicy) => void;
};

function PrivateRoomPolicyCard({ catalog, busyKey, setFirmPrivateRoomPolicy }: PrivateRoomPolicyCardProps) {
  return (
    <AdminCard as="div">
      <div className="flex min-w-0 flex-wrap items-center justify-between gap-3">
        <div className="min-w-0 flex-[1_1_240px]">
          <strong className="flex items-center gap-1.5 text-[13.5px]">
            <Sliders size={14} /> Private rooms with mixed entitlements
          </strong>
          <p className="lbl mt-[3px] mb-0">
            Choose how in-room features behave when room members have different flags. Can also be overridden
            per feature.
          </p>
        </div>
        <div className="seg max-w-full" role="group" aria-label="Private room mixed-entitlement policy">
          {(["acting_user", "intersection"] as const).map((mode) => (
            <button
              key={mode}
              type="button"
              className={cn(catalog.settings.private_room_policy === mode && "on")}
              disabled={!catalog.can_govern || busyKey === "__settings__"}
              onClick={() => setFirmPrivateRoomPolicy(mode)}
            >
              {mode === "acting_user" ? (
                "Acting user's flags"
              ) : (
                <span>
                  Room intersection<span className="max-sm:hidden"> (all members)</span>
                </span>
              )}
            </button>
          ))}
        </div>
      </div>
    </AdminCard>
  );
}

type PendingFeatureApprovalsProps = {
  onApprovalsChanged: (() => void) | undefined;
  reloadAll: () => Promise<void>;
  busyKey: string | null;
  runBusy: (
    key: string,
    fn: () => Promise<void>,
    errMsg: string,
    onStale?: () => Promise<void> | void,
  ) => Promise<void>;
  pendingRequests: FeatureChangeRequest[];
  refreshStaleApproval: () => Promise<void>;
  decideRequest: (req: FeatureChangeRequest, allow: boolean) => Promise<void>;
};

function PendingFeatureApprovals({
  onApprovalsChanged,
  reloadAll,
  busyKey,
  runBusy,
  pendingRequests,
  refreshStaleApproval,
  decideRequest,
}: PendingFeatureApprovalsProps) {
  return (
    <AdminCard as="div" className="border-[var(--warn-line)]">
      <strong className="flex items-center gap-1.5 text-[13.5px]">
        <Clock size={14} /> Pending &amp; scheduled approvals ({pendingRequests.length})
      </strong>
      <div className="flex flex-col gap-2.5">
        {pendingRequests.map((req) => (
          <div
            key={req.request_id}
            className="flex flex-wrap items-center justify-between gap-2.5 rounded-lg bg-[var(--surface-subtle)] px-2.5 py-2"
          >
            <div className="flex min-w-0 flex-col gap-[3px]">
              <div className="flex flex-wrap items-center gap-1.5">
                <strong className="text-[13px]">{req.feature_name || req.feature_key}</strong>
                <Badge variant="outline">{summarizeRequest(req)}</Badge>
                <Badge variant={req.status === "scheduled" ? "secondary" : "warning"}>{req.status}</Badge>
              </div>
              <span className="lbl">
                By {req.requested_by_name || req.requested_by} · {dateTime(req.created_at)}
                {req.stages.length > 0 &&
                  ` · Stage ${Math.min(req.current_stage + 1, req.stages.length)}/${req.stages.length}`}
                {req.expires_at && ` · Time-boxed until ${dateTime(req.expires_at)}`}
                {req.reason ? ` · "${req.reason}"` : ""}
              </span>
            </div>
            <div className="flex items-center gap-1.5">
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
                onClick={() =>
                  void runBusy(
                    req.request_id,
                    async () => {
                      await featureFlagsApi.cancelRequest(req.request_id);
                      toast.success("Request cancelled");
                      await reloadAll();
                      onApprovalsChanged?.();
                    },
                    "Could not cancel request",
                    refreshStaleApproval,
                  )
                }
              >
                Cancel
              </Button>
            </div>
          </div>
        ))}
      </div>
    </AdminCard>
  );
}

type FeatureFilterBarProps = {
  search: string;
  setSearch: Dispatch<SetStateAction<string>>;
  category: string;
  setCategory: Dispatch<SetStateAction<string>>;
};

function FeatureFilterBar({ search, setSearch, category, setCategory }: FeatureFilterBarProps) {
  return (
    <AdminFilterBar
      search={search}
      onSearchChange={setSearch}
      searchPlaceholder="Filter features…"
      searchAriaLabel="Filter features"
      filters={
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
      }
    />
  );
}

type FeatureListProps = {
  catalog: FeatureCatalogResponse;
  busyKey: string | null;
  filteredFeatures: FeatureFlagItem[];
  toggleKillSwitch: (f: FeatureFlagItem) => Promise<void>;
  quickToggleGlobal: (f: FeatureFlagItem) => Promise<void>;
  removeRule: (
    f: FeatureFlagItem,
    scopeKind: FeatureFlagItem["rules"][number]["scope_kind"],
    scopeId: string,
  ) => Promise<void>;
  setRuleModal: Dispatch<SetStateAction<FeatureFlagItem | null>>;
  setGovModal: Dispatch<SetStateAction<FeatureFlagItem | null>>;
};

function FeatureList({
  catalog,
  busyKey,
  filteredFeatures,
  toggleKillSwitch,
  quickToggleGlobal,
  removeRule,
  setRuleModal,
  setGovModal,
}: FeatureListProps) {
  return (
    <div className="flex flex-col gap-2.5">
      {filteredFeatures.map((f) => {
        const isBusy = busyKey === f.feature_key;
        const stageSummary =
          f.approval_policy.enable_stages.length === 0
            ? "Direct toggle (no approval)"
            : f.approval_policy.enable_stages.map(targetLabel).join(" → ");
        return (
          <AdminCard
            key={f.feature_key}
            as="div"
            data-testid={`feature-row-${f.feature_key}`}
            className={cn(f.kill_switched && "border-[var(--alert-line)]")}
          >
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="flex flex-[1_1_320px] flex-col gap-1">
                <div className="flex flex-wrap items-center gap-2">
                  <strong className="text-[13.5px]">{f.display_name}</strong>
                  <code className="text-[11px] text-[var(--muted-text)]">{f.feature_key}</code>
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
                <p className="lbl m-0">{f.description}</p>
                <div className="lbl mt-0.5 flex flex-wrap gap-2.5">
                  <span>Owners: {f.owners.map(targetLabel).join(", ") || "None"}</span>
                  <span>· Approval: {stageSummary}</span>
                  {f.kill_switched && f.kill_reason && (
                    <span className="text-[var(--alert-ink)]">· Killed: {f.kill_reason}</span>
                  )}
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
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
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => setGovModal(f)}
                    title="Configure owners & approval workflow"
                  >
                    <Settings2 size={13} /> Owners &amp; rules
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
            {f.rules.length > 0 && (
              <div className="flex flex-wrap gap-1.5 border-t border-[var(--line)] pt-1.5">
                {f.rules.map((r) => (
                  <span
                    key={r.rule_id}
                    className={cn(
                      "inline-flex items-center gap-1.5 rounded-full border border-[var(--line)] px-2 py-[3px] text-[12px]",
                      r.effect === "deny" ? "bg-[var(--alert-bg)]" : "bg-[var(--surface-subtle)]",
                    )}
                  >
                    <strong>{r.effect === "deny" ? "Deny" : "Allow"}</strong>
                    <span>
                      {r.scope_kind}:{r.scope_id}
                    </span>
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
          </AdminCard>
        );
      })}
    </div>
  );
}

export function AdminFeaturesTab({
  divisions,
  spaces,
  onChanged,
  onApprovalsChanged,
}: AdminFeaturesTabProps) {
  const [catalog, setCatalog] = useState<FeatureCatalogResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const load = useCallback(async () => {
    try {
      setCatalog(await featureFlagsApi.catalog());
    } catch (err) {
      toast.error((err as Error).message || "Could not load feature flags");
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => void load(), [load]);
  const reloadAll = useCallback(async () => {
    await load();
    onChanged?.();
  }, [load, onChanged]);
  const {
    busyKey,
    runBusy,
    search,
    setSearch,
    category,
    setCategory,
    filteredFeatures,
    pendingRequests,
    recentRequests,
    setFirmPrivateRoomPolicy,
  } = useFeatureFilters(catalog, reloadAll);
  const {
    executeKillSwitch,
    killModal,
    setKillModal,
    toggleKillSwitch,
    quickToggleGlobal,
    removeRule,
    refreshStaleApproval,
  } = useKillSwitches(onApprovalsChanged, reloadAll, runBusy);
  const decideRequest = (req: FeatureChangeRequest, allow: boolean) =>
    runBusy(
      req.request_id,
      async () => {
        const res = await featureFlagsApi.decideRequest(req.request_id, allow);
        if (!allow) toast.success("Request declined");
        else if (res.applied) toast.success(`Approved & applied to ${req.feature_name || req.feature_key}`);
        else toast.success("Stage approved — advanced to next approver");
        await reloadAll();
        onApprovalsChanged?.();
      },
      "Could not record decision",
      refreshStaleApproval,
    );
  const [ruleModal, setRuleModal] = useState<FeatureFlagItem | null>(null);
  const [govModal, setGovModal] = useState<FeatureFlagItem | null>(null);
  if (loading && !catalog) return <div className="lbl">Loading feature flags…</div>;
  if (!catalog) return <div className="alert-box">Could not load feature flag catalog.</div>;
  return (
    <div className="flex flex-col gap-4" data-testid="admin-features-tab">
      <PrivateRoomPolicyCard
        catalog={catalog}
        busyKey={busyKey}
        setFirmPrivateRoomPolicy={setFirmPrivateRoomPolicy}
      />

      {pendingRequests.length > 0 && (
        <PendingFeatureApprovals
          onApprovalsChanged={onApprovalsChanged}
          reloadAll={reloadAll}
          busyKey={busyKey}
          runBusy={runBusy}
          pendingRequests={pendingRequests}
          refreshStaleApproval={refreshStaleApproval}
          decideRequest={decideRequest}
        />
      )}

      <FeatureFilterBar search={search} setSearch={setSearch} category={category} setCategory={setCategory} />

      <FeatureList
        catalog={catalog}
        busyKey={busyKey}
        filteredFeatures={filteredFeatures}
        toggleKillSwitch={toggleKillSwitch}
        quickToggleGlobal={quickToggleGlobal}
        removeRule={removeRule}
        setRuleModal={setRuleModal}
        setGovModal={setGovModal}
      />

      {recentRequests.length > 0 && (
        <AdminDetailsBox summary={`Recent feature change history (${recentRequests.length})`}>
          <div className="mt-2 flex flex-col gap-1.5">
            {recentRequests.map((r) => (
              <div key={r.request_id} className="flex flex-wrap justify-between gap-2">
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
        </AdminDetailsBox>
      )}

      {ruleModal && (
        <RuleRequestModal
          feature={ruleModal}
          divisions={divisions}
          spaces={spaces}
          groups={catalog.groups}
          onClose={() => setRuleModal(null)}
          onDone={() => {
            setRuleModal(null);
            void reloadAll();
          }}
        />
      )}
      {govModal && (
        <GovernanceModal
          feature={govModal}
          roles={catalog.roles}
          groups={catalog.groups}
          onClose={() => setGovModal(null)}
          onDone={() => {
            setGovModal(null);
            void reloadAll();
          }}
        />
      )}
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
  return (
    <Modal
      open
      size="sm"
      dismissOnOutside={false}
      onOpenChange={(v) => !v && onClose()}
      ariaLabel={`Emergency kill switch for ${feature.display_name}`}
      title={
        <span className="flex items-center gap-1.5 text-[var(--alert-ink)]">
          <ShieldAlert size={15} /> Emergency kill switch: {feature.display_name}
        </span>
      }
      onSubmit={(e) => {
        e.preventDefault();
        onConfirm(reason);
      }}
      footer={
        <>
          <Button type="button" variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" variant="destructive">
            Activate kill switch
          </Button>
        </>
      }
    >
      <p className="lbl m-0">
        Immediately disables this feature for everyone across the firm, overriding all scoped allow rules.
      </p>
      <AdminField label="Reason (optional, recorded in audit log)">
        <input
          autoFocus
          placeholder="e.g. Incident response, compliance hold…"
          value={reason}
          onChange={(e) => setReason(e.target.value)}
        />
      </AdminField>
    </Modal>
  );
}

type UseRuleRequestOptions = {
  feature: FeatureFlagItem;
  onDone: () => void;
  setSaving: Dispatch<SetStateAction<boolean>>;
  scopeKind: "space" | "division" | "global" | "user" | "group";
  scopeId: string;
  effect: "allow" | "deny";
  reason: string;
  scheduledFor: string;
  expiresHours: string;
};

function useRuleRequest({
  feature,
  onDone,
  setSaving,
  scopeKind,
  scopeId,
  effect,
  reason,
  scheduledFor,
  expiresHours,
}: UseRuleRequestOptions) {
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (scopeKind !== "global" && !scopeId.trim()) return void toast.error("Choose a target scope");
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
  return submit;
}

type RuleEffectFieldsProps = {
  divisions: Division[];
  spaces: Space[];
  groups: { group_id: string; display_name: string }[];
  scopeKind: "space" | "division" | "global" | "user" | "group";
  setScopeKind: Dispatch<SetStateAction<"space" | "division" | "global" | "user" | "group">>;
  setScopeId: Dispatch<SetStateAction<string>>;
  effect: "allow" | "deny";
  setEffect: Dispatch<SetStateAction<"allow" | "deny">>;
};

function RuleEffectFields({
  divisions,
  spaces,
  groups,
  scopeKind,
  setScopeKind,
  setScopeId,
  effect,
  setEffect,
}: RuleEffectFieldsProps) {
  return (
    <div className="form-row-2">
      <AdminField label="Effect">
        <select value={effect} onChange={(e) => setEffect(e.target.value as "allow" | "deny")}>
          <option value="allow">Allow</option>
          <option value="deny">Deny</option>
        </select>
      </AdminField>
      <AdminField label="Scope">
        <select
          value={scopeKind}
          onChange={(e) => {
            const next = e.target.value as typeof scopeKind;
            setScopeKind(next);
            setScopeId(
              next === "division"
                ? (divisions[0]?.division_id ?? "")
                : next === "space"
                  ? (spaces[0]?.space_id ?? "")
                  : next === "group"
                    ? (groups[0]?.group_id ?? "")
                    : next === "global"
                      ? "*"
                      : "",
            );
          }}
        >
          <option value="division">Division</option>
          <option value="space">Space / room</option>
          <option value="group">ACG / Entra group</option>
          <option value="user">Specific user</option>
          <option value="global">Global (firm-wide)</option>
        </select>
      </AdminField>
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
  const [saving, setSaving] = useState(false);
  const [scopeKind, setScopeKind] = useState<"division" | "space" | "group" | "user" | "global">("division");
  const [scopeId, setScopeId] = useState(divisions[0]?.division_id ?? "");
  const [effect, setEffect] = useState<"allow" | "deny">("allow");
  const [reason, setReason] = useState("");
  const [scheduledFor, setScheduledFor] = useState("");
  const [expiresHours, setExpiresHours] = useState("");
  const submit = useRuleRequest({
    feature,
    onDone,
    setSaving,
    scopeKind,
    scopeId,
    effect,
    reason,
    scheduledFor,
    expiresHours,
  });
  return (
    <Modal
      open
      size="md"
      dismissOnOutside={false}
      onOpenChange={(v) => !v && onClose()}
      ariaLabel={`Add scoped rule for ${feature.display_name}`}
      title={`Scoped rule: ${feature.display_name}`}
      onSubmit={(e) => void submit(e)}
      footer={
        <>
          <Button type="button" variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" variant="accent" disabled={saving}>
            {saving ? "Submitting…" : "Submit"}
          </Button>
        </>
      }
    >
      <RuleEffectFields
        divisions={divisions}
        spaces={spaces}
        groups={groups}
        scopeKind={scopeKind}
        setScopeKind={setScopeKind}
        setScopeId={setScopeId}
        effect={effect}
        setEffect={setEffect}
      />
      {scopeKind === "division" && (
        <AdminField label="Division">
          <select value={scopeId} onChange={(e) => setScopeId(e.target.value)}>
            {divisions.map((d) => (
              <option key={d.division_id} value={d.division_id}>
                {d.display_name}
              </option>
            ))}
          </select>
        </AdminField>
      )}
      {scopeKind === "space" && (
        <AdminField label="Space">
          <select value={scopeId} onChange={(e) => setScopeId(e.target.value)}>
            {spaces.map((s) => (
              <option key={s.space_id} value={s.space_id}>
                {s.name} ({s.kind})
              </option>
            ))}
          </select>
        </AdminField>
      )}
      {scopeKind === "group" && (
        <AdminField label="Group">
          <select value={scopeId} onChange={(e) => setScopeId(e.target.value)}>
            {groups.map((g) => (
              <option key={g.group_id} value={g.group_id}>
                {g.display_name} ({g.group_id})
              </option>
            ))}
          </select>
        </AdminField>
      )}
      {scopeKind === "user" && (
        <AdminField label="User ID">
          <input placeholder="e.g. ana" value={scopeId} onChange={(e) => setScopeId(e.target.value)} />
        </AdminField>
      )}
      <AdminField label="Optional scheduled go-live (local time — leave blank for immediate)">
        <input type="datetime-local" value={scheduledFor} onChange={(e) => setScheduledFor(e.target.value)} />
      </AdminField>
      <AdminField label="Optional time-box duration (hours — Temporal auto-reverts when elapsed)">
        <input
          type="number"
          min="1"
          max="8760"
          placeholder="Leave blank for permanent"
          value={expiresHours}
          onChange={(e) => setExpiresHours(e.target.value)}
        />
      </AdminField>
      <AdminField label="Justification">
        <input
          placeholder="Why is this change needed?"
          value={reason}
          onChange={(e) => setReason(e.target.value)}
        />
      </AdminField>
    </Modal>
  );
}

function TargetPicker({
  allowOwnerOption = false,
  defaultRoleId,
  roles,
  groups,
  addLabel,
  disabled,
  onAdd,
}: {
  allowOwnerOption?: boolean;
  defaultRoleId: string;
  roles: { role_id: string; name: string }[];
  groups: { group_id: string; display_name: string }[];
  addLabel: string;
  disabled?: boolean;
  onAdd: (t: FeatureTarget) => void;
}) {
  const [kind, setKind] = useState<FeatureTargetKind>("role");
  const [id, setId] = useState(defaultRoleId);
  const inputCls =
    "h-[34px] rounded-lg border border-[var(--input)] bg-[var(--card)] px-2 text-[13px] text-[var(--text)]";

  return (
    <div className="flex flex-wrap gap-1.5">
      <select
        className={cn(inputCls, "w-[130px]")}
        value={kind}
        onChange={(e) => {
          const k = e.target.value as FeatureTargetKind;
          setKind(k);
          setId(
            k === "role"
              ? (roles[0]?.role_id ?? defaultRoleId)
              : k === "group"
                ? (groups[0]?.group_id ?? "")
                : "",
          );
        }}
      >
        {allowOwnerOption && <option value="owner">Feature owner</option>}
        <option value="role">Role</option>
        <option value="user">User</option>
        <option value="group">Group</option>
        <option value="permission">Permission</option>
      </select>
      {kind === "role" && (
        <select className={cn(inputCls, "flex-1")} value={id} onChange={(e) => setId(e.target.value)}>
          {roles.map((r) => (
            <option key={r.role_id} value={r.role_id}>
              {r.name}
            </option>
          ))}
        </select>
      )}
      {kind === "group" && (
        <select className={cn(inputCls, "flex-1")} value={id} onChange={(e) => setId(e.target.value)}>
          {groups.map((g) => (
            <option key={g.group_id} value={g.group_id}>
              {g.display_name}
            </option>
          ))}
        </select>
      )}
      {(kind === "user" || kind === "permission") && (
        <input
          className={cn(inputCls, "flex-1")}
          placeholder={kind === "user" ? "principal_id (e.g. ana)" : "permission id"}
          value={id}
          onChange={(e) => setId(e.target.value)}
        />
      )}
      <Button
        type="button"
        size="sm"
        variant="outline"
        disabled={disabled}
        onClick={() => {
          if (kind === "owner") onAdd({ kind: "owner", label: "Feature owner" });
          else if (id.trim()) onAdd({ kind, id: id.trim() });
        }}
      >
        {addLabel}
      </Button>
    </div>
  );
}

type FeatureOwnersProps = {
  roles: { role_id: string; name: string; built_in: boolean }[];
  groups: { group_id: string; display_name: string }[];
  owners: FeatureTarget[];
  setOwners: Dispatch<SetStateAction<FeatureTarget[]>>;
  pillCls: "inline-flex items-center gap-1 rounded-full bg-[var(--surface-subtle)] px-2 py-[3px] text-[11px] font-semibold tabular-nums text-[var(--muted-text)]";
};

function FeatureOwners({ roles, groups, owners, setOwners, pillCls }: FeatureOwnersProps) {
  return (
    <div className="flex flex-col gap-1.5">
      <strong className="text-[12.5px]">Feature owners</strong>
      <div className="flex flex-wrap gap-1.5">
        {owners.map((o, idx) => (
          <span key={`${o.kind}:${o.id}:${idx}`} className={pillCls}>
            {targetLabel(o)}
            <button
              type="button"
              className="icon-tiny"
              onClick={() => setOwners((p) => p.filter((_, i) => i !== idx))}
            >
              <X size={10} />
            </button>
          </span>
        ))}
      </div>
      <TargetPicker
        defaultRoleId={roles[0]?.role_id ?? "platform_admin"}
        roles={roles}
        groups={groups}
        addLabel="Add owner"
        onAdd={(t) => setOwners((p) => [...p, t])}
      />
    </div>
  );
}

type ApprovalStagesFieldProps = {
  roles: { role_id: string; name: string; built_in: boolean }[];
  groups: { group_id: string; display_name: string }[];
  stages: FeatureTarget[];
  setStages: Dispatch<SetStateAction<FeatureTarget[]>>;
  pillCls: "inline-flex items-center gap-1 rounded-full bg-[var(--surface-subtle)] px-2 py-[3px] text-[11px] font-semibold tabular-nums text-[var(--muted-text)]";
};

function ApprovalStagesField({ roles, groups, stages, setStages, pillCls }: ApprovalStagesFieldProps) {
  return (
    <div className="flex flex-col gap-1.5">
      <strong className="text-[12.5px]">Temporal approval stages (for enabling / widening)</strong>
      {stages.length === 0 ? (
        <span className="lbl">No approval stages — owners can toggle directly.</span>
      ) : (
        <div className="flex flex-wrap gap-1.5">
          {stages.map((st, idx) => (
            <span key={`${st.kind}:${st.id}:${idx}`} className={pillCls}>
              {idx + 1}. {targetLabel(st)}
              <button
                type="button"
                className="icon-tiny"
                onClick={() => setStages((p) => p.filter((_, i) => i !== idx))}
              >
                <X size={10} />
              </button>
            </span>
          ))}
        </div>
      )}
      <TargetPicker
        allowOwnerOption
        defaultRoleId="compliance_admin"
        roles={roles}
        groups={groups}
        addLabel="Add stage"
        disabled={stages.length >= 4}
        onAdd={(t) => setStages((p) => (p.length >= 4 ? p : [...p, t]))}
      />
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
  const [saving, setSaving] = useState(false);
  const [owners, setOwners] = useState<FeatureTarget[]>(feature.owners);
  const [stages, setStages] = useState<FeatureTarget[]>(feature.approval_policy.enable_stages);
  const [disableNeedsApproval, setDisableNeedsApproval] = useState(
    feature.approval_policy.disable_requires_approval,
  );
  const [allowSelfApprove, setAllowSelfApprove] = useState(feature.approval_policy.allow_owner_self_approve);
  const [reminderHours, setReminderHours] = useState(String(feature.approval_policy.reminder_hours ?? 24));
  const [ttlHours, setTtlHours] = useState(String(feature.approval_policy.ttl_hours ?? 168));
  const [privateRoomPolicy, setPrivateRoomPolicy] = useState<"inherit" | PrivateRoomPolicy>(
    feature.private_room_policy ?? "inherit",
  );
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!owners.length) return void toast.error("At least one feature owner is required");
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
  const pillCls =
    "inline-flex items-center gap-1 rounded-full bg-[var(--surface-subtle)] px-2 py-[3px] text-[11px] font-semibold tabular-nums text-[var(--muted-text)]";
  return (
    <Modal
      open
      size="md"
      dismissOnOutside={false}
      onOpenChange={(v) => !v && onClose()}
      ariaLabel={`Governance for ${feature.display_name}`}
      title={`Owners & approval workflow: ${feature.display_name}`}
      onSubmit={(e) => void save(e)}
      footer={
        <>
          <Button type="button" variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" variant="accent" disabled={saving}>
            {saving ? "Saving…" : "Save governance"}
          </Button>
        </>
      }
    >
      <FeatureOwners roles={roles} groups={groups} owners={owners} setOwners={setOwners} pillCls={pillCls} />
      <ApprovalStagesField
        roles={roles}
        groups={groups}
        stages={stages}
        setStages={setStages}
        pillCls={pillCls}
      />
      <AdminToggle
        checked={disableNeedsApproval}
        onChange={setDisableNeedsApproval}
        label="Require approval workflow when disabling (emergency kill switch always remains immediate)"
      />
      <AdminToggle
        checked={allowSelfApprove}
        onChange={setAllowSelfApprove}
        label="Allow feature owner to self-approve single-stage requests"
      />
      <div className="form-row-2">
        <AdminField label="Reminder every (hours)">
          <input
            type="number"
            min="1"
            max="720"
            value={reminderHours}
            onChange={(e) => setReminderHours(e.target.value)}
          />
        </AdminField>
        <AdminField label="Expire request after (hours)">
          <input
            type="number"
            min="1"
            max="2160"
            value={ttlHours}
            onChange={(e) => setTtlHours(e.target.value)}
          />
        </AdminField>
      </div>
      <AdminField label="Private room mixed-entitlement policy (override for this feature)">
        <select
          value={privateRoomPolicy}
          onChange={(e) => setPrivateRoomPolicy(e.target.value as "inherit" | PrivateRoomPolicy)}
        >
          <option value="inherit">Inherit firm default</option>
          <option value="acting_user">Acting user&apos;s flags</option>
          <option value="intersection">Room intersection (all members)</option>
        </select>
      </AdminField>
    </Modal>
  );
}
