import { RefreshCw } from "lucide-react";
import { type Dispatch, type SetStateAction, useState } from "react";

import { getCachedCompliance, type WallCrossing, type Person, type ReleaseRequest } from "@/lib/api";
import { can } from "@/lib/account/access";
import { useFeature } from "@/lib/account/feature-flags";
import { Button } from "../ui/Button";
import { ClosedRooms } from "../rooms/ClosedRooms";
import { LineageModal } from "../viewers/lineage/LineageModal";
import { Page } from "../ui/Page";
import { useComplianceData } from "./hooks/useComplianceData";
import { useNewWallForm } from "./hooks/useNewWallForm";
import { useComplianceActions } from "./hooks/useComplianceActions";
import { CrossingsList } from "./CrossingsList";
import { AuditExportsPanel } from "./AuditExportsPanel";
import { WallsPanel } from "./WallsPanel";
import { ComplianceTabBar } from "./ComplianceTabs";
import { ReleasesList } from "./ReleasesList";
import { useAccessExplorer } from "./hooks/useAccessExplorer";
import { AccessExplorerSection } from "./AccessExplorerSection";

type ComplianceLoadProblemProps = { failed: string[]; load: () => Promise<void> };

function ComplianceLoadProblem({ failed, load }: ComplianceLoadProblemProps) {
  return (
    <div
      className="alert-box"
      role="alert"
      style={{
        marginBottom: 14,
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
        flexWrap: "wrap",
        gap: 10,
      }}
    >
      <span>Could not load {failed.join(", ")}. Requests may be waiting that you can&apos;t see here.</span>
      <Button size="sm" variant="outline" onClick={() => void load()}>
        <RefreshCw size={12} /> Retry
      </Button>
    </div>
  );
}

type CrossingStatusFilterProps = { statusFilter: string; setStatusFilter: Dispatch<SetStateAction<string>> };

function CrossingStatusFilter({ statusFilter, setStatusFilter }: CrossingStatusFilterProps) {
  return (
    <div className="page-filters">
      <select
        aria-label="Filter status"
        className="version-select"
        value={statusFilter}
        onChange={(e) => setStatusFilter(e.target.value)}
      >
        <option value="all">All statuses</option>
        <option value="pending">Pending</option>
        <option value="approved">Approved</option>
        <option value="denied">Denied</option>
        <option value="revoked">Revoked</option>
      </select>
    </div>
  );
}

type CrossingsSectionProps = {
  managesWalls: boolean;
  loaded: { crossings: boolean; releases: boolean; exports: boolean; walls: boolean };
  failed: string[];
  decideCrossing: (id: string, allow: boolean) => Promise<void>;
  revokeCrossing: (id: string) => Promise<void>;
  visibleCrossings: WallCrossing[];
};

function CrossingsSection({
  managesWalls,
  loaded,
  failed,
  decideCrossing,
  revokeCrossing,
  visibleCrossings,
}: CrossingsSectionProps) {
  return (
    <CrossingsList
      managesWalls={managesWalls}
      loaded={loaded}
      failed={failed}
      decideCrossing={decideCrossing}
      revokeCrossing={revokeCrossing}
      visibleCrossings={visibleCrossings}
    />
  );
}

type ReleasesSectionProps = {
  decidesReleases: boolean;
  loaded: { crossings: boolean; releases: boolean; exports: boolean; walls: boolean };
  failed: string[];
  decideRelease: (id: string, allow: boolean) => Promise<void>;
  visibleReleases: ReleaseRequest[];
  blockedReleases: Record<string, boolean>;
  setBlockedReleases: Dispatch<SetStateAction<Record<string, boolean>>>;
  setLineageMsgId: Dispatch<SetStateAction<string | null>>;
};

function ReleasesSection({
  decidesReleases,
  loaded,
  failed,
  decideRelease,
  visibleReleases,
  blockedReleases,
  setBlockedReleases,
  setLineageMsgId,
}: ReleasesSectionProps) {
  return (
    <ReleasesList
      decidesReleases={decidesReleases}
      loaded={loaded}
      failed={failed}
      decideRelease={decideRelease}
      visibleReleases={visibleReleases}
      blockedReleases={blockedReleases}
      setBlockedReleases={setBlockedReleases}
      setLineageMsgId={setLineageMsgId}
    />
  );
}

export function ComplianceView({ me }: { me: Person }) {
  const canRedactedReleases = useFeature("redacted_releases");
  const cached = getCachedCompliance();
  const managesWalls = can(me, "barriers.manage");
  const decidesReleases = can(me, "approvals.compliance");
  const seesAudit = can(me, "audit.view");
  const complianceData = useComplianceData(canRedactedReleases, cached, managesWalls, seesAudit);
  const { tab, crossings, releases, exportsList, walls, loaded, failed, load } = complianceData;
  const accessExplorer = useAccessExplorer(seesAudit, complianceData);

  const newWallForm = useNewWallForm(load);

  const complianceActions = useComplianceActions(load);
  const { removeWall, decideCrossing, revokeCrossing, decideRelease } = complianceActions;
  const pendingCrossings = crossings.filter((c) => c.status === "pending").length;
  const pendingReleases = releases.filter((r) => r.status === "pending").length;
  const [statusFilter, setStatusFilter] = useState<string>("all");
  const visibleCrossings =
    statusFilter === "all" ? crossings : crossings.filter((c) => c.status === statusFilter);
  const visibleReleases =
    statusFilter === "all" ? releases : releases.filter((r) => r.status === statusFilter);
  const [blockedReleases, setBlockedReleases] = useState<Record<string, boolean>>({});
  const [lineageMsgId, setLineageMsgId] = useState<string | null>(null);
  return (
    <Page
      title="Compliance"
      tabs={
        <ComplianceTabBar
          me={me}
          canRedactedReleases={canRedactedReleases}
          managesWalls={managesWalls}
          seesAudit={seesAudit}
          complianceData={complianceData}
          pendingCrossings={pendingCrossings}
          pendingReleases={pendingReleases}
        />
      }
    >
      {failed.length > 0 && <ComplianceLoadProblem failed={failed} load={load} />}

      {(tab === "crossings" || tab === "releases") && (
        <CrossingStatusFilter statusFilter={statusFilter} setStatusFilter={setStatusFilter} />
      )}

      {tab === "crossings" && (
        <CrossingsSection
          managesWalls={managesWalls}
          loaded={loaded}
          failed={failed}
          decideCrossing={decideCrossing}
          revokeCrossing={revokeCrossing}
          visibleCrossings={visibleCrossings}
        />
      )}

      {tab === "releases" && canRedactedReleases && (
        <ReleasesSection
          decidesReleases={decidesReleases}
          loaded={loaded}
          failed={failed}
          decideRelease={decideRelease}
          visibleReleases={visibleReleases}
          blockedReleases={blockedReleases}
          setBlockedReleases={setBlockedReleases}
          setLineageMsgId={setLineageMsgId}
        />
      )}

      {tab === "audit" && seesAudit && (
        <AuditExportsPanel exportsList={exportsList} complianceActions={complianceActions} />
      )}

      {tab === "explorer" && seesAudit && <AccessExplorerSection accessExplorer={accessExplorer} />}

      {tab === "walls" && managesWalls && (
        <WallsPanel walls={walls} newWallForm={newWallForm} removeWall={removeWall} />
      )}

      {tab === "closed" && <ClosedRooms />}

      {lineageMsgId && <LineageModal messageId={lineageMsgId} onClose={() => setLineageMsgId(null)} />}
    </Page>
  );
}
