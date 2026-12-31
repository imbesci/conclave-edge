import { AlertTriangle, RefreshCw } from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";

import { adminParts, can, divisionsFrom, seesPlatform } from "@/lib/access";
import {
  type AdminCacheEntry,
  api,
  getCachedAdmin,
  getCacheEpoch,
  setCachedAdmin,
  type Person,
  type Space,
} from "@/lib/api";
import { useFeatures } from "@/lib/feature-flags";
import type { AdminTab } from "@/lib/router";
import { cn } from "@/lib/utils";
import { Page, Tabs } from "../ui/Page";
import { Button } from "../ui/primitives";
import { ModelQualityTab } from "../verification/ModelQualityTab";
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
import { AdminAlertBanner } from "./AdminPrimitives";
import { AdminRolesTab } from "./AdminRolesTab";
import { AdminRunsTab } from "./AdminRunsTab";
import { AdminSlidePacksTab } from "./AdminSlidePacksTab";
import { AdminSpendTab } from "./AdminSpendTab";

type AdminData = Parameters<typeof setCachedAdmin>[0];

const GROUPS: { id: string; label: string; tabs: { id: AdminTab; label: string }[] }[] = [
  {
    id: "access",
    label: "Access",
    tabs: [
      { id: "roles", label: "Roles" },
      { id: "divisions", label: "Divisions" },
    ],
  },
  {
    id: "rules",
    label: "Rules",
    tabs: [
      { id: "approvals", label: "Approval rules" },
      { id: "playbooks", label: "Playbooks" },
    ],
  },
  {
    id: "connections",
    label: "Connections",
    tabs: [
      { id: "connectors", label: "Connectors" },
      { id: "bridges", label: "Microsoft Teams" },
    ],
  },
  {
    id: "platform",
    label: "Platform",
    tabs: [
      { id: "platform", label: "Settings" },
      { id: "runs", label: "Running agents" },
      { id: "features", label: "Features" },
      { id: "quality", label: "Model quality" },
    ],
  },
  { id: "slide-packs", label: "Slide packs", tabs: [{ id: "slide-packs", label: "Slide packs" }] },
  { id: "spend", label: "Spend", tabs: [{ id: "spend", label: "Spend" }] },
];

const EMPTY_ADMIN: AdminData = {
  policies: [],
  playbooks: [],
  schedules: [],
  divisions: [],
  platform: undefined,
  platformHistory: [],
  connectors: [],
  bindings: [],
  adminDivSpaces: [],
  secrets: undefined,
};

type AdminViewProps = {
  me: Person;
  spaces: Space[];
  initialTab?: AdminTab;
  onTabChange?: (tab: AdminTab) => void;
  onSpacesChanged: () => void;
  onApprovalsChanged?: () => void;
  onOpenTask?: (taskId: string) => void;
};

function useAdminData(
  me: Person,
  initialTab: AdminTab,
  onTabChange: ((tab: AdminTab) => void) | undefined,
  canViewPlatform: boolean,
): {
  mayManageKeys: boolean;
  groups: { tabs: { id: AdminTab; label: string }[]; id: string; label: string }[];
  group: { tabs: { id: AdminTab; label: string }[]; id: string; label: string };
  tab: AdminTab;
  opens: (id: AdminTab) => boolean;
  setTab: (next: AdminTab) => void;
  refreshing: boolean;
  loadErrors: string[];
  data: Omit<AdminCacheEntry, "fetchedAt">;
  loadAll: () => Promise<void>;
} {
  const mayManageKeys = can(me, "keys.manage");
  const features = useFeatures();
  const groups = useMemo(() => {
    const raw = adminParts(me);
    const open: Record<AdminTab, boolean> = {
      ...raw,
      playbooks: raw.playbooks && features["playbooks"] !== false,
      connectors: raw.connectors,
      bridges: raw.bridges && features["microsoft_teams"] !== false,
      quality: raw.quality && features["verification"] !== false,
      "slide-packs": raw["slide-packs"] && features["office_deliverables"] !== false,
    };
    return GROUPS.map((g) => ({ ...g, tabs: g.tabs.filter((t) => open[t.id]) })).filter((g) => g.tabs.length);
  }, [me, features]);
  const [chosenTab, setTabState] = useState<AdminTab>(initialTab);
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
  useEffect(() => setTabState(initialTab), [initialTab]);
  const canPlaybooks = features["playbooks"] !== false;
  const canTeams = features["microsoft_teams"] !== false;
  const [refreshing, setRefreshing] = useState(false);
  const [loadErrors, setLoadErrors] = useState<string[]>([]);
  const [data, setData] = useState<AdminData>(() => ({ ...EMPTY_ADMIN, ...getCachedAdmin() }));
  const loadAll = useCallback(async () => {
    setRefreshing(true);
    const ep = getCacheEpoch();
    try {
      const specs = [
        ["policies", "Approval rules", () => api.approvalPolicies()],
        ["playbooks", "Playbooks", () => (canPlaybooks ? api.playbooks() : Promise.resolve([]))],
        ["schedules", "Schedules", () => (canPlaybooks ? api.schedules() : Promise.resolve([]))],
        ["divisions", "Divisions", () => api.divisions()],
        [
          "platform",
          "Platform config",
          () => (canViewPlatform ? api.platformConfig() : Promise.resolve(undefined)),
        ],
        [
          "platformHistory",
          "Platform history",
          () => (canViewPlatform ? api.platformConfigHistory() : Promise.resolve([])),
        ],
        ["connectors", "Connectors", () => (canViewPlatform ? api.connectors() : Promise.resolve([]))],
        ["bindings", "Channel bridges", () => (canTeams ? api.channelBindings() : Promise.resolve([]))],
        ["adminDivSpaces", "Division spaces", () => api.adminDivisionSpaces()],
        [
          "secrets",
          "Provider secrets",
          () => (mayManageKeys ? api.providerSecrets() : Promise.resolve(undefined)),
        ],
      ] as const;

      const settled = await Promise.allSettled(specs.map(([, , fn]) => fn()));
      const failed: string[] = [];
      const patch: Partial<AdminData> = {};
      const snapshot: AdminData = { ...EMPTY_ADMIN, ...getCachedAdmin() };

      settled.forEach((res, idx) => {
        const [key, label] = specs[idx]!;
        if (res.status === "fulfilled") {
          (patch as Record<string, unknown>)[key] = res.value;
          (snapshot as Record<string, unknown>)[key] = res.value;
        } else {
          failed.push(label);
        }
      });

      setLoadErrors(failed);
      if (Object.keys(patch).length > 0) setData((cur) => ({ ...cur, ...patch }));
      if (failed.length === 0) setCachedAdmin(snapshot, ep);
    } finally {
      setRefreshing(false);
    }
  }, [canViewPlatform, mayManageKeys, canPlaybooks, canTeams]);
  useEffect(() => void loadAll(), [loadAll]);
  return { mayManageKeys, groups, group, tab, opens, setTab, refreshing, loadErrors, data, loadAll };
}

function useAdminSelectors(spaces: Space[], data: Omit<AdminCacheEntry, "fetchedAt">) {
  const activeSafeguards = useMemo(() => {
    const p = data.platform;
    return [
      p?.actions_frozen && "Outgoing actions are stopped",
      p?.disabled_servers?.length &&
        `${p.disabled_servers.length} tool ${p.disabled_servers.length === 1 ? "source" : "sources"} turned off`,
      p?.disabled_tools?.length &&
        `${p.disabled_tools.length} blocked ${p.disabled_tools.length === 1 ? "tool" : "tools"}`,
      p?.export_deny_regex?.trim() && "Exports are checked for banned text",
    ].filter(Boolean) as string[];
  }, [data.platform]);
  const allSpacesForSelectors = useMemo(
    () => [...new Map([...spaces, ...data.adminDivSpaces].map((s) => [s.space_id, s])).values()],
    [spaces, data.adminDivSpaces],
  );
  return { activeSafeguards, allSpacesForSelectors };
}

type AdminLoadProblemProps = { loadErrors: string[]; loadAll: () => Promise<void> };

function AdminLoadProblem({ loadErrors, loadAll }: AdminLoadProblemProps) {
  return (
    <AdminAlertBanner
      role="alert"
      action={
        <Button size="sm" variant="outline" onClick={() => void loadAll()}>
          Retry
        </Button>
      }
    >
      <div className="flex flex-wrap items-center gap-2">
        <AlertTriangle size={15} />
        <strong>Could not load:</strong>
        <span>{loadErrors.join(", ")} — showing last known data.</span>
      </div>
    </AdminAlertBanner>
  );
}

type FrozenActionsBannerProps = {
  canViewPlatform: boolean;
  tab: AdminTab;
  setTab: (next: AdminTab) => void;
  data: Omit<AdminCacheEntry, "fetchedAt">;
  activeSafeguards: string[];
};

function FrozenActionsBanner({
  canViewPlatform,
  tab,
  setTab,
  data,
  activeSafeguards,
}: FrozenActionsBannerProps) {
  return (
    <AdminAlertBanner
      tone={data.platform?.actions_frozen ? "danger" : "warn"}
      action={
        canViewPlatform && tab !== "platform" ? (
          <Button size="sm" variant="outline" onClick={() => setTab("platform")}>
            Review
          </Button>
        ) : undefined
      }
    >
      <div className="flex flex-wrap items-center gap-2">
        <AlertTriangle size={15} />
        <strong>In force for the firm:</strong>
        <span>{activeSafeguards.join(" · ")}</span>
      </div>
    </AdminAlertBanner>
  );
}

type DivisionsPanelProps = {
  me: Person;
  onSpacesChanged: () => void;
  tab: AdminTab;
  data: Omit<AdminCacheEntry, "fetchedAt">;
  loadAll: () => Promise<void>;
};

function DivisionsPanel({ me, onSpacesChanged, tab, data, loadAll }: DivisionsPanelProps) {
  return (
    <div hidden={tab !== "divisions"}>
      <AdminDivisionsTab
        divisions={data.divisions}
        divisionSpaces={data.adminDivSpaces}
        settingsIn={divisionsFrom(data.divisions, me, "divisions.manage", "divisions.settings")}
        spacesIn={divisionsFrom(data.divisions, me, "spaces.manage")}
        manageIn={divisionsFrom(data.divisions, me, "divisions.manage")}
        mayRelax={can(me, "sharing.relax")}
        platform={data.platform}
        onChanged={() => {
          void loadAll();
          onSpacesChanged();
        }}
      />
    </div>
  );
}

type PlatformPanelProps = {
  me: Person;
  mayManageKeys: boolean;
  tab: AdminTab;
  data: Omit<AdminCacheEntry, "fetchedAt">;
  loadAll: () => Promise<void>;
};

function PlatformPanel({ me, mayManageKeys, tab, data, loadAll }: PlatformPanelProps) {
  return (
    <div hidden={tab !== "platform"}>
      <AdminPlatformTab
        platform={data.platform}
        platformHistory={data.platformHistory ?? []}
        connectors={data.connectors}
        secrets={data.secrets}
        may={{
          models: can(me, "models.manage"),
          safety: can(me, "safety.pause"),
          relax: can(me, "sharing.relax"),
          keys: mayManageKeys,
        }}
        onChanged={() => void loadAll()}
      />
    </div>
  );
}

export function AdminView({
  me,
  spaces,
  initialTab = "roles",
  onTabChange,
  onSpacesChanged,
  onApprovalsChanged,
  onOpenTask,
}: AdminViewProps) {
  const canViewPlatform = seesPlatform(me);
  const { mayManageKeys, groups, group, tab, opens, setTab, refreshing, loadErrors, data, loadAll } =
    useAdminData(me, initialTab, onTabChange, canViewPlatform);
  const { activeSafeguards, allSpacesForSelectors } = useAdminSelectors(spaces, data);
  const [diffReq, setDiffReq] = useState<DiffRequest | null>(null);
  const [citation, setCitation] = useState<CitationTarget | null>(null);
  const [lineageId, setLineageId] = useState<string | null>(null);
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
      {loadErrors.length > 0 && <AdminLoadProblem loadErrors={loadErrors} loadAll={loadAll} />}

      {activeSafeguards.length > 0 && (
        <FrozenActionsBanner
          canViewPlatform={canViewPlatform}
          tab={tab}
          setTab={setTab}
          data={data}
          activeSafeguards={activeSafeguards}
        />
      )}

      {group && group.tabs.length > 1 && (
        <div className="seg admin-parts mb-4 self-start" role="group" aria-label={group.label}>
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
          <AdminRolesTab me={me.principal_id} divisions={data.divisions} />
        </div>
      )}
      {tab === "spend" && <AdminSpendTab />}
      {opens("connectors") && (
        <div hidden={tab !== "connectors"}>
          <AdminConnectorsTab
            connectors={data.connectors}
            divisions={data.divisions}
            spaces={allSpacesForSelectors}
            mayEdit={can(me, "connectors.manage")}
            onChanged={() => void loadAll()}
          />
        </div>
      )}
      {opens("approvals") && (
        <div hidden={tab !== "approvals"}>
          <AdminApprovalsTab
            policies={data.policies}
            divisions={data.divisions}
            spaces={allSpacesForSelectors}
            platform={data.platform}
            isPlatform={can(me, "policies.platform")}
            isCompliance={can(me, "policies.compliance")}
            adminDivisions={divisionsFrom(data.divisions, me, "policies.division")}
            onChanged={() => void loadAll()}
          />
        </div>
      )}
      {opens("playbooks") && (
        <div hidden={tab !== "playbooks"}>
          <AdminPlaybooksTab
            playbooks={data.playbooks}
            schedules={data.schedules}
            divisions={data.divisions}
            spaces={allSpacesForSelectors}
            isPlatform={can(me, "automations.manage")}
            adminDivisions={divisionsFrom(data.divisions, me, "automations.manage")}
            onChanged={() => void loadAll()}
            onOpenDiff={setDiffReq}
          />
        </div>
      )}
      {opens("bridges") && (
        <div hidden={tab !== "bridges"}>
          <AdminBridgesTab
            bindings={data.bindings}
            spaces={allSpacesForSelectors}
            canViewPlatform={canViewPlatform}
            onChanged={() => void loadAll()}
          />
        </div>
      )}
      {opens("divisions") && (
        <DivisionsPanel me={me} onSpacesChanged={onSpacesChanged} tab={tab} data={data} loadAll={loadAll} />
      )}
      {canViewPlatform && (
        <PlatformPanel me={me} mayManageKeys={mayManageKeys} tab={tab} data={data} loadAll={loadAll} />
      )}
      {tab === "features" && (
        <AdminFeaturesTab
          divisions={data.divisions}
          spaces={allSpacesForSelectors}
          onChanged={() => void loadAll()}
          onApprovalsChanged={onApprovalsChanged}
        />
      )}
      {tab === "slide-packs" && <AdminSlidePacksTab spaces={allSpacesForSelectors} />}
      {tab === "quality" && <ModelQualityTab />}
      {tab === "runs" && <AdminRunsTab onOpenTask={onOpenTask} />}

      {citation && (
        <div className="drawer-overlay-host" onClick={() => setCitation(null)}>
          <div className="flex h-full" onClick={(e) => e.stopPropagation()}>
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
      {lineageId && <LineageModal messageId={lineageId} onClose={() => setLineageId(null)} />}
    </Page>
  );
}
