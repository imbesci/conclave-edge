import { AlertTriangle, RefreshCw } from "lucide-react";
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
import { adminParts, can, divisionsFrom, seesPlatform } from "@/lib/access";
import { useFeatures } from "@/lib/feature-flags";
import type { AdminTab } from "@/lib/router";
import { cn } from "@/lib/utils";
import { Button } from "../ui/primitives";
import { CitationDrawer, type CitationTarget } from "../viewers/CitationDrawer";
import { DiffDrawer, type DiffRequest } from "../viewers/DiffDrawer";
import { LineageModal } from "../viewers/LineageModal";
import { AdminApprovalsTab } from "./AdminApprovalsTab";
import { AdminBridgesTab } from "./AdminBridgesTab";
import { AdminConnectorsTab } from "./AdminConnectorsTab";
import { AdminDivisionsTab } from "./AdminDivisionsTab";
import { AdminFeaturesTab } from "./AdminFeaturesTab";
import { AdminPlatformTab } from "./AdminPlatformTab";
import { AdminPlaybooksTab } from "./AdminPlaybooksTab";
import { AdminRolesTab } from "./AdminRolesTab";
import { AdminSpendTab } from "./AdminSpendTab";
import { ModelQualityTab } from "../verification/ModelQualityTab";
import "./admin.css";
import { Page, Tabs } from "../ui/Page";

/** What belongs together in Admin. A group with one part open to this person shows that part alone. */
const GROUPS: { id: string; label: string; tabs: { id: AdminTab; label: string }[] }[] = [
  { id: "access", label: "Access", tabs: [{ id: "roles", label: "Roles" }, { id: "divisions", label: "Divisions" }] },
  {
    id: "rules",
    label: "Rules",
    tabs: [{ id: "approvals", label: "Approval rules" }, { id: "playbooks", label: "Playbooks" }],
  },
  {
    id: "connections",
    label: "Connections",
    tabs: [{ id: "connectors", label: "Connectors" }, { id: "bridges", label: "Slack and Teams" }],
  },
  {
    id: "platform",
    label: "Platform",
    tabs: [
      { id: "platform", label: "Settings" },
      { id: "features", label: "Features" },
      { id: "quality", label: "Model quality" },
    ],
  },
  { id: "spend", label: "Spend", tabs: [{ id: "spend", label: "Spend" }] },
];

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
  initialTab = "roles",
  onTabChange,
  onSpacesChanged,
}: AdminViewProps) {
  const cached = getCachedAdmin();

  const canViewPlatform = seesPlatform(me);
  const mayManageKeys = can(me, "keys.manage");
  const features = useFeatures();
  const groups = useMemo(() => {
    const rawOpen: Record<AdminTab, boolean> = adminParts(me);
    const open: Record<AdminTab, boolean> = {
      ...rawOpen,
      playbooks: rawOpen.playbooks && features["automations.playbooks"] !== false,
      bridges: rawOpen.bridges && features["chat_bridges"] !== false,
      quality: rawOpen.quality && features["verification"] !== false,
    };
    return GROUPS.map((g) => ({ ...g, tabs: g.tabs.filter((t) => open[t.id]) })).filter((g) => g.tabs.length);
  }, [me, features]);

  const [chosenTab, setTabState] = useState<AdminTab>(initialTab);
  // A link to a tab this person can't use shows the first tab, not an empty page.
  const group = groups.find((g) => g.tabs.some((t) => t.id === chosenTab)) ?? groups[0];
  const tab = group?.tabs.some((t) => t.id === chosenTab) ? chosenTab : group?.tabs[0]?.id;
  const opens = (id: AdminTab) => groups.some((g) => g.tabs.some((t) => t.id === id));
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
        mayManageKeys ? api.providerSecrets() : Promise.resolve(undefined),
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
  }, [canViewPlatform, mayManageKeys]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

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
    <Page
      title="Admin"
      testId="conclave-admin"
      actions={
          <Button
            size="icon"
            variant="ghost"
            title="Refresh"
            aria-label="Refresh"
            disabled={refreshing}
            onClick={() => void loadAll()}
          >
            <RefreshCw size={14} className={refreshing ? "animate-spin" : undefined} />
          </Button>
      }
      tabs={
        <Tabs
          label="Admin configuration sections"
          value={group?.id ?? ""}
          onChange={(id) => setTab(groups.find((g) => g.id === id)!.tabs[0]!.id)}
          items={groups}
        />
      }
    >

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

        {group && group.tabs.length > 1 && (
          <div className="seg admin-parts" role="group" aria-label={group.label}>
            {group.tabs.map((t) => (
              <button
                key={t.id}
                type="button"
                className={cn(t.id === tab && "on")}
                aria-pressed={t.id === tab}
                onClick={() => setTab(t.id)}
              >
                {t.label}
              </button>
            ))}
          </div>
        )}

        {opens("roles") && (
          <div hidden={tab !== "roles"}>
            <AdminRolesTab me={me.principal_id} divisions={divisions} />
          </div>
        )}
        {tab === "spend" && <AdminSpendTab />}
        {opens("connectors") && (
          <div hidden={tab !== "connectors"}>
            <AdminConnectorsTab
              connectors={connectors}
              divisions={divisions}
              spaces={allSpacesForSelectors}
              mayEdit={can(me, "connectors.manage")}
              onChanged={() => void loadAll()}
            />
          </div>
        )}

        {/* Mounted hidden panels so in-flight mutations & one-time HMAC secrets survive tab switches */}
        {opens("approvals") && (
          <div hidden={tab !== "approvals"}>
            <AdminApprovalsTab
              policies={policies}
              divisions={divisions}
              spaces={allSpacesForSelectors}
              platform={platform}
              isPlatform={can(me, "policies.platform")}
              isCompliance={can(me, "policies.compliance")}
              adminDivisions={divisionsFrom(divisions, me, "policies.division")}
              onChanged={() => void loadAll()}
            />
          </div>
        )}

        {opens("playbooks") && (
          <div hidden={tab !== "playbooks"}>
            <AdminPlaybooksTab
              playbooks={playbooks}
              schedules={schedules}
              divisions={divisions}
              spaces={allSpacesForSelectors}
              isPlatform={can(me, "automations.manage")}
              adminDivisions={divisionsFrom(divisions, me, "automations.manage")}
              onChanged={() => void loadAll()}
              onOpenDiff={setDiffReq}
            />
          </div>
        )}

        {opens("bridges") && (
          <div hidden={tab !== "bridges"}>
            <AdminBridgesTab
              bindings={bindings}
              spaces={allSpacesForSelectors}
              canViewPlatform={canViewPlatform}
              onChanged={() => void loadAll()}
            />
          </div>
        )}

        {opens("divisions") && (
          <div hidden={tab !== "divisions"}>
            <AdminDivisionsTab
              divisions={divisions}
              divisionSpaces={adminDivSpaces}
              settingsIn={divisionsFrom(divisions, me, "divisions.manage", "divisions.settings")}
              spacesIn={divisionsFrom(divisions, me, "spaces.manage")}
              onChanged={() => {
                void loadAll();
                onSpacesChanged();
              }}
            />
          </div>
        )}

        {canViewPlatform && (
          <div hidden={tab !== "platform"}>
            <AdminPlatformTab
              platform={platform}
              platformHistory={platformHistory}
              connectors={connectors}
              secrets={secrets}
              may={{
                models: can(me, "models.manage"),
                safety: can(me, "safety.pause"),
                relax: can(me, "sharing.relax"),
                keys: mayManageKeys,
              }}
              onChanged={() => void loadAll()}
            />
          </div>
        )}

        {tab === "features" && (
          <AdminFeaturesTab
            divisions={divisions}
            spaces={allSpacesForSelectors}
            onChanged={() => void loadAll()}
          />
        )}

        {tab === "quality" && <ModelQualityTab />}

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
    </Page>
  );
}
