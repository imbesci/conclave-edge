import { divisionsFrom, can } from "@/lib/account/access";
import type { AdminCacheEntry, Person, Space } from "@/lib/api";
import { AdminDivisionsTab } from "../divisions/AdminDivisionsTab";
import { AdminPlatformTab } from "../platform/AdminPlatformTab";
import { useAdminData } from "./useAdminData";
import type { DiffRequest } from "@/components/viewers/diff/diff-types";
import type { AdminTab } from "@/lib/navigation/route-types";
import type { Dispatch, SetStateAction } from "react";
import { AdminApprovalsTab } from "../approvals/AdminApprovalsTab";
import { AdminPlaybooksTab } from "../playbooks/AdminPlaybooksTab";
import { AdminBridgesTab } from "../bridges/AdminBridgesTab";
import { AdminConnectorsTab } from "../connectors/AdminConnectorsTab";
import { AdminRolesTab } from "../roles/AdminRolesTab";
import { AdminSpendTab } from "../spend/AdminSpendTab";

type DivisionsPanelProps = {
  me: Person;
  onSpacesChanged: () => void;
  adminData: ReturnType<typeof useAdminData>;
};
export function DivisionsPanel({ me, onSpacesChanged, adminData }: DivisionsPanelProps) {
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
export function PlatformPanel({ me, adminData }: PlatformPanelProps) {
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
type AdminApprovalsPaneProps = {
  me: Person;
  tab: AdminTab;
  data: Omit<AdminCacheEntry, "fetchedAt">;
  loadAll: () => Promise<void>;
  allSpacesForSelectors: Space[];
};
export function AdminApprovalsPane({
  me,
  tab,
  data,
  loadAll,
  allSpacesForSelectors,
}: AdminApprovalsPaneProps) {
  return (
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
  );
}
type AdminPlaybooksPaneProps = {
  me: Person;
  tab: AdminTab;
  data: Omit<AdminCacheEntry, "fetchedAt">;
  loadAll: () => Promise<void>;
  allSpacesForSelectors: Space[];
  setDiffReq: Dispatch<SetStateAction<DiffRequest | null>>;
};
export function AdminPlaybooksPane({
  me,
  tab,
  data,
  loadAll,
  allSpacesForSelectors,
  setDiffReq,
}: AdminPlaybooksPaneProps) {
  return (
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
  );
}
type ConnectorsPaneProps = {
  me: Person;
  tab: AdminTab;
  data: Omit<AdminCacheEntry, "fetchedAt">;
  loadAll: () => Promise<void>;
  allSpacesForSelectors: Space[];
};
export function ConnectorsPane({ me, tab, data, loadAll, allSpacesForSelectors }: ConnectorsPaneProps) {
  return (
    <div hidden={tab !== "connectors"}>
      <AdminConnectorsTab
        connectors={data.connectors}
        divisions={data.divisions}
        spaces={allSpacesForSelectors}
        mayEdit={can(me, "connectors.manage")}
        onChanged={() => void loadAll()}
      />
    </div>
  );
}
type PlaybooksPaneProps = {
  me: Person;
  tab: AdminTab;
  data: Omit<AdminCacheEntry, "fetchedAt">;
  loadAll: () => Promise<void>;
  allSpacesForSelectors: Space[];
  setDiffReq: Dispatch<SetStateAction<DiffRequest | null>>;
};
export function PlaybooksPane({
  me,
  tab,
  data,
  loadAll,
  allSpacesForSelectors,
  setDiffReq,
}: PlaybooksPaneProps) {
  return (
    <AdminPlaybooksPane
      me={me}
      tab={tab}
      data={data}
      loadAll={loadAll}
      allSpacesForSelectors={allSpacesForSelectors}
      setDiffReq={setDiffReq}
    />
  );
}
type BridgesPaneProps = {
  canViewPlatform: boolean;
  tab: AdminTab;
  data: Omit<AdminCacheEntry, "fetchedAt">;
  loadAll: () => Promise<void>;
  allSpacesForSelectors: Space[];
};
export function BridgesPane({
  canViewPlatform,
  tab,
  data,
  loadAll,
  allSpacesForSelectors,
}: BridgesPaneProps) {
  return (
    <div hidden={tab !== "bridges"}>
      <AdminBridgesTab
        bindings={data.bindings}
        spaces={allSpacesForSelectors}
        canViewPlatform={canViewPlatform}
        onChanged={() => void loadAll()}
      />
    </div>
  );
}
type AdminPanesProps = {
  me: Person;
  onSpacesChanged: () => void;
  canViewPlatform: boolean;
  adminData: ReturnType<typeof useAdminData>;
  allSpacesForSelectors: Space[];
  setDiffReq: Dispatch<SetStateAction<DiffRequest | null>>;
};
export function AdminPanes({
  me,
  onSpacesChanged,
  canViewPlatform,
  adminData,
  allSpacesForSelectors,
  setDiffReq,
}: AdminPanesProps) {
  const { tab, opens, data, loadAll } = adminData;
  return (
    <>
      {opens("roles") && (
        <div hidden={tab !== "roles"}>
          <AdminRolesTab me={me.principal_id} divisions={data.divisions} />
        </div>
      )}
      {tab === "spend" && <AdminSpendTab />}
      {opens("connectors") && (
        <ConnectorsPane
          me={me}
          tab={tab}
          data={data}
          loadAll={loadAll}
          allSpacesForSelectors={allSpacesForSelectors}
        />
      )}
      {opens("approvals") && (
        <AdminApprovalsPane
          me={me}
          tab={tab}
          data={data}
          loadAll={loadAll}
          allSpacesForSelectors={allSpacesForSelectors}
        />
      )}
      {opens("playbooks") && (
        <PlaybooksPane
          me={me}
          tab={tab}
          data={data}
          loadAll={loadAll}
          allSpacesForSelectors={allSpacesForSelectors}
          setDiffReq={setDiffReq}
        />
      )}
      {opens("bridges") && (
        <BridgesPane
          canViewPlatform={canViewPlatform}
          tab={tab}
          data={data}
          loadAll={loadAll}
          allSpacesForSelectors={allSpacesForSelectors}
        />
      )}
      {opens("divisions") && (
        <DivisionsPanel me={me} onSpacesChanged={onSpacesChanged} adminData={adminData} />
      )}
    </>
  );
}
