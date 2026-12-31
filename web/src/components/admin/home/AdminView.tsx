import { AlertTriangle, RefreshCw } from "lucide-react";
import { useMemo, useState } from "react";

import { can, divisionsFrom, seesPlatform } from "@/lib/account/access";
import { type AdminCacheEntry, type Person, type Space } from "@/lib/api";
import type { AdminTab } from "@/lib/navigation/route-types";
import { cn } from "@/lib/utils";
import { Page, Tabs } from "../../ui/Page";
import { Button } from "@/components/ui/Button";
import { ModelQualityTab } from "../../verification/quality/ModelQualityTab";
import { CitationDrawer, type CitationTarget } from "../../viewers/citation/CitationDrawer";
import { DiffDrawer } from "../../viewers/diff/DiffDrawer";
import { type DiffRequest } from "../../viewers/diff/diff-types";
import { LineageModal } from "../../viewers/lineage/LineageModal";
import { AdminApprovalsTab } from "../approvals/AdminApprovalsTab";
import { AdminBridgesTab } from "../bridges/AdminBridgesTab";
import { AdminConnectorsTab } from "../connectors/AdminConnectorsTab";
import { AdminDivisionsTab } from "../divisions/AdminDivisionsTab";
import { AdminFeaturesTab } from "../features/AdminFeaturesTab";
import { AdminPlatformTab } from "../platform/AdminPlatformTab";
import { AdminPlaybooksTab } from "../playbooks/AdminPlaybooksTab";
import { AdminAlertBanner } from "../shared/AdminAlertBanner";
import { AdminRolesTab } from "../roles/AdminRolesTab";
import { AdminRunsTab } from "../runs/AdminRunsTab";
import { AdminSlidePacksTab } from "../slide-packs/AdminSlidePacksTab";
import { AdminSpendTab } from "../spend/AdminSpendTab";
import { useAdminData } from "./useAdminData";

type AdminViewProps = {
  me: Person;
  spaces: Space[];
  initialTab?: AdminTab;
  onTabChange?: (tab: AdminTab) => void;
  onSpacesChanged: () => void;
  onApprovalsChanged?: () => void;
  onOpenTask?: (taskId: string) => void;
};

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
  adminData: ReturnType<typeof useAdminData>;
  activeSafeguards: string[];
};

function FrozenActionsBanner({ canViewPlatform, adminData, activeSafeguards }: FrozenActionsBannerProps) {
  const { tab, setTab, data } = adminData;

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
  adminData: ReturnType<typeof useAdminData>;
};

function DivisionsPanel({ me, onSpacesChanged, adminData }: DivisionsPanelProps) {
  const { tab, data, loadAll } = adminData;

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
  adminData: ReturnType<typeof useAdminData>;
};

function PlatformPanel({ me, adminData }: PlatformPanelProps) {
  const { mayManageKeys, tab, data, loadAll } = adminData;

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
  const adminData = useAdminData(me, initialTab, onTabChange, canViewPlatform);
  const { groups, group, tab, opens, setTab, refreshing, loadErrors, data, loadAll } = adminData;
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
          adminData={adminData}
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
        <DivisionsPanel me={me} onSpacesChanged={onSpacesChanged} adminData={adminData} />
      )}
      {canViewPlatform && <PlatformPanel me={me} adminData={adminData} />}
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
