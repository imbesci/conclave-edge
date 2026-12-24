import {
  AlertTriangle,
  Building2,
  CalendarClock,
  Link2,
  RefreshCw,
  ShieldCheck,
  SlidersHorizontal,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";

import {
  api,
  getCachedAdmin,
  getCacheEpoch,
  setCachedAdmin,
  type ApprovalPolicy,
  type ChannelBinding,
  type ConnectorConfig,
  type Division,
  type Person,
  type PlatformConfig,
  type Playbook,
  type ProviderSecretStatus,
  type ScheduleStatus,
  type Space,
} from "@/lib/api";
import { cn } from "@/lib/utils";
import { Badge, Button } from "../ui/primitives";
import { CitationDrawer, type CitationTarget } from "../viewers/CitationDrawer";
import { DiffDrawer, type DiffRequest } from "../viewers/DiffDrawer";
import { LineageModal } from "../viewers/LineageModal";
import { AdminApprovalsTab } from "./AdminApprovalsTab";
import { AdminBridgesTab } from "./AdminBridgesTab";
import { AdminDivisionsTab } from "./AdminDivisionsTab";
import { AdminPlatformTab } from "./AdminPlatformTab";
import { AdminPlaybooksTab } from "./AdminPlaybooksTab";
import { ModelQualityTab } from "../verification/ModelQualityTab";
import "./admin.css";

type AdminTab = "approvals" | "playbooks" | "bridges" | "divisions" | "platform" | "quality";

type AdminViewProps = {
  me: Person;
  spaces: Space[];
  initialTab?: AdminTab;
  onTabChange?: (tab: AdminTab) => void;
  onSpacesChanged: () => void;
};

export function AdminView({
  me,
  spaces,
  initialTab = "approvals",
  onTabChange,
  onSpacesChanged,
}: AdminViewProps) {
  const cached = getCachedAdmin();

  const roles = me.roles ?? [];
  const isPlatform = roles.some((r) => r.role === "platform_admin");
  const isCompliance = Boolean(
    me.is_compliance || roles.some((r) => r.role === "compliance_admin"),
  );
  const adminDivisions = useMemo(
    () => roles.filter((r) => r.role === "division_admin").map((r) => r.scope_id),
    [roles],
  );
  const canViewPlatform = isPlatform || isCompliance;

  const [tab, setTabState] = useState<AdminTab>(initialTab);
  const setTab = useCallback(
    (next: AdminTab) => {
      setTabState(next);
      onTabChange?.(next);
    },
    [onTabChange],
  );
  useEffect(() => {
    setTabState(initialTab);
  }, [initialTab]);
  const [refreshing, setRefreshing] = useState(false);
  const [loadErrors, setLoadErrors] = useState<string[]>([]);
  const [policies, setPolicies] = useState<ApprovalPolicy[]>(cached?.policies ?? []);
  const [playbooks, setPlaybooks] = useState<Playbook[]>(cached?.playbooks ?? []);
  const [schedules, setSchedules] = useState<ScheduleStatus[]>(cached?.schedules ?? []);
  const [divisions, setDivisions] = useState<Division[]>(cached?.divisions ?? []);
  const [platform, setPlatform] = useState<PlatformConfig | undefined>(cached?.platform);
  const [platformHistory, setPlatformHistory] = useState<PlatformConfig[]>(
    cached?.platformHistory ?? [],
  );
  const [connectors, setConnectors] = useState<ConnectorConfig[]>(cached?.connectors ?? []);
  const [bindings, setBindings] = useState<ChannelBinding[]>(cached?.bindings ?? []);
  const [adminDivSpaces, setAdminDivSpaces] = useState<Space[]>(cached?.adminDivSpaces ?? []);
  const [secrets, setSecrets] = useState<Record<string, ProviderSecretStatus> | undefined>(
    cached?.secrets,
  );

  // Modals opened from Playbook run diffs
  const [diffReq, setDiffReq] = useState<DiffRequest | null>(null);
  const [citation, setCitation] = useState<CitationTarget | null>(null);
  const [lineageId, setLineageId] = useState<string | null>(null);

  const loadAll = useCallback(async () => {
    setRefreshing(true);
    const ep = getCacheEpoch();
    try {
      const results = await Promise.allSettled([
        api.approvalPolicies(),
        api.playbooks(),
        api.schedules(),
        api.divisions(),
        canViewPlatform ? api.platformConfig() : Promise.resolve(undefined),
        canViewPlatform ? api.platformConfigHistory() : Promise.resolve([]),
        canViewPlatform ? api.connectors() : Promise.resolve([]),
        api.channelBindings(),
        api.adminDivisionSpaces(),
        isPlatform ? api.providerSecrets() : Promise.resolve(undefined),
      ]);
      const labels = [
        "Approval rules",
        "Playbooks",
        "Schedules",
        "Divisions",
        "Platform config",
        "Platform history",
        "Connectors",
        "Channel bridges",
        "Division spaces",
        "Provider secrets",
      ];
      const failed: string[] = [];
      results.forEach((r, idx) => {
        if (r.status === "rejected") failed.push(labels[idx]!);
      });
      setLoadErrors(failed);

      const prevCache = getCachedAdmin();
      const nextPolicies =
        results[0].status === "fulfilled" ? results[0].value : (prevCache?.policies ?? []);
      const nextPlaybooks =
        results[1].status === "fulfilled" ? results[1].value : (prevCache?.playbooks ?? []);
      const nextSchedules =
        results[2].status === "fulfilled" ? results[2].value : (prevCache?.schedules ?? []);
      const nextDivisions =
        results[3].status === "fulfilled" ? results[3].value : (prevCache?.divisions ?? []);
      const nextPlatform =
        results[4].status === "fulfilled" ? results[4].value : prevCache?.platform;
      const nextPlatformHistory =
        results[5].status === "fulfilled" ? results[5].value : (prevCache?.platformHistory ?? []);
      const nextConnectors =
        results[6].status === "fulfilled" ? results[6].value : (prevCache?.connectors ?? []);
      const nextBindings =
        results[7].status === "fulfilled" ? results[7].value : (prevCache?.bindings ?? []);
      const nextDivSpaces =
        results[8].status === "fulfilled" ? results[8].value : (prevCache?.adminDivSpaces ?? []);
      const nextSecrets =
        results[9].status === "fulfilled" ? results[9].value : prevCache?.secrets;

      if (results[0].status === "fulfilled") setPolicies(nextPolicies);
      if (results[1].status === "fulfilled") setPlaybooks(nextPlaybooks);
      if (results[2].status === "fulfilled") setSchedules(nextSchedules);
      if (results[3].status === "fulfilled") setDivisions(nextDivisions);
      if (results[4].status === "fulfilled") setPlatform(nextPlatform);
      if (results[5].status === "fulfilled") setPlatformHistory(nextPlatformHistory);
      if (results[6].status === "fulfilled") setConnectors(nextConnectors);
      if (results[7].status === "fulfilled") setBindings(nextBindings);
      if (results[8].status === "fulfilled") setAdminDivSpaces(nextDivSpaces);
      if (results[9].status === "fulfilled") setSecrets(nextSecrets);

      if (failed.length === 0) {
        setCachedAdmin(
          {
            policies: nextPolicies,
            playbooks: nextPlaybooks,
            schedules: nextSchedules,
            divisions: nextDivisions,
            platform: nextPlatform,
            platformHistory: nextPlatformHistory,
            connectors: nextConnectors,
            bindings: nextBindings,
            adminDivSpaces: nextDivSpaces,
            secrets: nextSecrets,
          },
          ep,
        );
      }
    } finally {
      setRefreshing(false);
    }
  }, [canViewPlatform, isPlatform]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const activePolicies = policies.filter((p) => p.enabled).length;
  const activePlaybooks = playbooks.filter(
    (pb) => !pb.schedule_cron || pb.schedule_enabled,
  ).length;
  const activeBridges = bindings.filter((b) => b.enabled).length;
  const activeSafeguards = useMemo(() => {
    const items: string[] = [];
    if (platform?.actions_frozen) items.push("ALL actions.* frozen");
    if (platform?.disabled_servers?.length) {
      items.push(`${platform.disabled_servers.length} server(s) disabled`);
    }
    if (platform?.disabled_tools?.length) {
      const n = platform.disabled_tools.length;
      items.push(`${n} blocked tool pattern${n === 1 ? "" : "s"}`);
    }
    if (platform?.export_deny_regex?.trim()) {
      items.push("Export DLP regex active");
    }
    return items;
  }, [platform]);

  const allSpacesForSelectors = useMemo(() => {
    const map = new Map<string, Space>();
    for (const s of spaces) map.set(s.space_id, s);
    for (const s of adminDivSpaces) map.set(s.space_id, s);
    return [...map.values()];
  }, [spaces, adminDivSpaces]);

  return (
    <div className="page-view" data-testid="conclave-admin">
      <div className="admin-shell" style={{ margin: "0 auto" }}>
        {/* Header */}
        <header className="page-head" style={{ marginBottom: 0 }}>
          <div>
            <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
              <SlidersHorizontal size={18} />
              <h1 style={{ margin: 0 }}>Admin &amp; Policy Console</h1>
            </div>
            <div className="admin-role-row">
              {isPlatform && <Badge variant="accent">Platform Admin</Badge>}
              {isCompliance && (
                <Badge variant="outline" className="tier-badge-compliance">
                  Compliance Admin
                </Badge>
              )}
              {adminDivisions.map((d) => (
                <Badge key={d} variant="secondary">
                  Division Admin: {d}
                </Badge>
              ))}
              {platform?.lead_model && (
                <span className="lbl">
                  Default model: <code>{platform.lead_model}</code>
                </span>
              )}
            </div>
          </div>

          <Button
            size="sm"
            variant="outline"
            disabled={refreshing}
            onClick={() => void loadAll()}
          >
            <RefreshCw size={13} className={refreshing ? "animate-spin" : undefined} />
            Refresh
          </Button>
        </header>

        {/* Load Error Banner (never present failed policy loads as "no safeguards") */}
        {loadErrors.length > 0 && (
          <div className="admin-alert-bar" role="alert">
            <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
              <AlertTriangle size={15} />
              <strong>Could not load:</strong>
              <span>{loadErrors.join(", ")} — showing last known data.</span>
            </div>
            <Button size="sm" variant="outline" onClick={() => void loadAll()}>
              Retry
            </Button>
          </div>
        )}

        {/* Active Safeguards Banner */}
        {activeSafeguards.length > 0 && (
          <div
            className={cn(
              "admin-alert-bar",
              !platform?.actions_frozen && "warn-tone",
            )}
          >
            <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
              <AlertTriangle size={15} />
              <strong>Active Platform Safeguards:</strong>
              <span>{activeSafeguards.join(" · ")}</span>
            </div>
            {canViewPlatform && tab !== "platform" && (
              <Button
                size="sm"
                variant="outline"
                onClick={() => setTab("platform")}
              >
                Review guardrails
              </Button>
            )}
          </div>
        )}

        {/* Posture KPI Grid */}
        <div className="admin-kpi-grid">
          <button
            type="button"
            className={cn("admin-kpi", tab === "approvals" && "is-active")}
            onClick={() => setTab("approvals")}
          >
            <span className="admin-kpi-top">
              Approval Rules <ShieldCheck size={13} />
            </span>
            <span className="admin-kpi-val">{activePolicies} active</span>
            <span className="admin-kpi-sub">
              {policies.length - activePolicies} paused · {policies.length} total
            </span>
          </button>

          <button
            type="button"
            className={cn("admin-kpi", tab === "playbooks" && "is-active")}
            onClick={() => setTab("playbooks")}
          >
            <span className="admin-kpi-top">
              Playbooks <CalendarClock size={13} />
            </span>
            <span className="admin-kpi-val">{activePlaybooks} active</span>
            <span className="admin-kpi-sub">
              {playbooks.length - activePlaybooks} paused · {schedules.length} schedule(s)
            </span>
          </button>

          <button
            type="button"
            className={cn("admin-kpi", tab === "bridges" && "is-active")}
            onClick={() => setTab("bridges")}
          >
            <span className="admin-kpi-top">
              Channel Bridges <Link2 size={13} />
            </span>
            <span className="admin-kpi-val">{activeBridges} active</span>
            <span className="admin-kpi-sub">
              {bindings.length} configured (Teams &amp; Slack)
            </span>
          </button>

          <button
            type="button"
            className={cn("admin-kpi", tab === "divisions" && "is-active")}
            onClick={() => setTab("divisions")}
          >
            <span className="admin-kpi-top">
              Divisions &amp; Spaces <Building2 size={13} />
            </span>
            <span className="admin-kpi-val">{divisions.length} divisions</span>
            <span className="admin-kpi-sub">{adminDivSpaces.length} governed space(s)</span>
          </button>

          {canViewPlatform && (
            <button
              type="button"
              className={cn(
                "admin-kpi",
                tab === "platform" && "is-active",
                platform?.actions_frozen
                  ? "is-danger"
                  : activeSafeguards.length > 0
                    ? "is-warn"
                    : undefined,
              )}
              onClick={() => setTab("platform")}
            >
              <span className="admin-kpi-top">
                Guardrails &amp; Models <SlidersHorizontal size={13} />
              </span>
              <span className="admin-kpi-val">
                {platform?.actions_frozen
                  ? "Frozen"
                  : activeSafeguards.length > 0
                    ? `${activeSafeguards.length} active`
                    : "Normal"}
              </span>
              <span className="admin-kpi-sub">
                {connectors.length} MCP connector(s) · v{platform?.version ?? 1}
              </span>
            </button>
          )}
        </div>

        {/* Tab Bar */}
        <div className="admin-tab-bar" role="tablist" aria-label="Admin configuration sections">
          <div className="tab-strip" style={{ display: "flex", gap: 4, flexWrap: "wrap" }}>
            <button
              type="button"
              role="tab"
              aria-selected={tab === "approvals"}
              className={cn("admin-tab-btn", tab === "approvals" && "is-active")}
              onClick={() => setTab("approvals")}
            >
              Approval Rules <span className="admin-tab-count">{activePolicies}</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === "playbooks"}
              className={cn("admin-tab-btn", tab === "playbooks" && "is-active")}
              onClick={() => setTab("playbooks")}
            >
              Playbooks <span className="admin-tab-count">{activePlaybooks}</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === "bridges"}
              className={cn("admin-tab-btn", tab === "bridges" && "is-active")}
              onClick={() => setTab("bridges")}
            >
              Channel Bridges <span className="admin-tab-count">{activeBridges}</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === "divisions"}
              className={cn("admin-tab-btn", tab === "divisions" && "is-active")}
              onClick={() => setTab("divisions")}
            >
              Divisions &amp; Spaces <span className="admin-tab-count">{divisions.length}</span>
            </button>
            {canViewPlatform && (
              <button
                type="button"
                role="tab"
                aria-selected={tab === "platform"}
                className={cn("admin-tab-btn", tab === "platform" && "is-active")}
                onClick={() => setTab("platform")}
              >
                Platform &amp; Guardrails
              </button>
            )}
            {isPlatform && (
              <button
                type="button"
                role="tab"
                aria-selected={tab === "quality"}
                className={cn("admin-tab-btn", tab === "quality" && "is-active")}
                onClick={() => setTab("quality")}
              >
                Model quality
              </button>
            )}
          </div>
        </div>

        {/* Mounted hidden panels so in-flight mutations & one-time HMAC secrets survive tab switches */}
        <div hidden={tab !== "approvals"}>
          <AdminApprovalsTab
            policies={policies}
            divisions={divisions}
            spaces={allSpacesForSelectors}
            platform={platform}
            isPlatform={isPlatform}
            isCompliance={isCompliance}
            adminDivisions={adminDivisions}
            onChanged={() => void loadAll()}
          />
        </div>

        <div hidden={tab !== "playbooks"}>
          <AdminPlaybooksTab
            playbooks={playbooks}
            schedules={schedules}
            divisions={divisions}
            spaces={allSpacesForSelectors}
            isPlatform={isPlatform}
            adminDivisions={adminDivisions}
            onChanged={() => void loadAll()}
            onOpenDiff={setDiffReq}
          />
        </div>

        <div hidden={tab !== "bridges"}>
          <AdminBridgesTab
            bindings={bindings}
            spaces={allSpacesForSelectors}
            canViewPlatform={canViewPlatform}
            onChanged={() => void loadAll()}
          />
        </div>

        <div hidden={tab !== "divisions"}>
          <AdminDivisionsTab
            divisions={divisions}
            divisionSpaces={adminDivSpaces}
            isPlatform={isPlatform}
            adminDivisions={adminDivisions}
            onChanged={() => {
              void loadAll();
              onSpacesChanged();
            }}
          />
        </div>

        {canViewPlatform && (
          <div hidden={tab !== "platform"}>
            <AdminPlatformTab
              platform={platform}
              platformHistory={platformHistory}
              connectors={connectors}
              divisions={divisions}
              spaces={allSpacesForSelectors}
              secrets={secrets}
              isPlatform={isPlatform}
              onChanged={() => void loadAll()}
            />
          </div>
        )}

        {isPlatform && tab === "quality" && <ModelQualityTab />}
      </div>

      {citation && (
        <div className="drawer-overlay-host" onClick={() => setCitation(null)}>
          <div onClick={(e) => e.stopPropagation()} style={{ display: "flex", height: "100%" }}>
            <CitationDrawer target={citation} onClose={() => setCitation(null)} />
          </div>
        </div>
      )}
      {diffReq && (
        <DiffDrawer
          request={diffReq}
          onClose={() => setDiffReq(null)}
          onInspectCitation={(t) => {
            setDiffReq(null);
            setCitation({ source: t.source, messageId: t.messageId, taskId: t.taskId });
          }}
        />
      )}
      {lineageId && (
        <LineageModal messageId={lineageId} onClose={() => setLineageId(null)} />
      )}
    </div>
  );
}
