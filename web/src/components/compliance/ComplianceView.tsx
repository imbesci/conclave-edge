import { RefreshCw, Shield } from "lucide-react";
import { type Dispatch, type SetStateAction, useState } from "react";

import {
  getCachedCompliance,
  type AuditEventRow,
  type Person,
  type ReleaseRequest,
  type TokenMintRow,
} from "@/lib/api";
import { can } from "@/lib/account/access";
import { useFeature } from "@/lib/account/feature-flags";
import { Button } from "../ui/Button";
import { ClosedRooms } from "../rooms/ClosedRooms";
import { LineageModal } from "../viewers/lineage/LineageModal";
import { Page, Tabs } from "../ui/Page";
import type { ExplorerSubTab } from "./compliance-types";
import { useComplianceData } from "./hooks/useComplianceData";
import { useEntitlementExplorer } from "./hooks/useEntitlementExplorer";
import { useNewWallForm } from "./hooks/useNewWallForm";
import { useComplianceActions } from "./hooks/useComplianceActions";
import { CrossingsList } from "./CrossingsList";
import { ReleaseCard } from "./ReleaseCard";
import { AuditExportsPanel } from "./AuditExportsPanel";
import { AccessExplorerPanel } from "./AccessExplorerPanel";
import { WallsPanel } from "./WallsPanel";

type ComplianceTabsProps = {
  me: Person;
  canRedactedReleases: boolean;
  managesWalls: boolean;
  seesAudit: boolean;
  complianceData: ReturnType<typeof useComplianceData>;
  pendingCrossings: number;
  pendingReleases: number;
};

function ComplianceTabs({
  me,
  canRedactedReleases,
  managesWalls,
  seesAudit,
  complianceData,
  pendingCrossings,
  pendingReleases,
}: ComplianceTabsProps) {
  const { tab, setTab, loaded } = complianceData;

  return (
    <Tabs
      label="Compliance sections"
      value={tab}
      onChange={setTab}
      items={[
        {
          id: "crossings",
          label: "Wall-crossings",
          count: loaded.crossings ? pendingCrossings : undefined,
        },
        ...(canRedactedReleases
          ? [
              {
                id: "releases" as const,
                label: "Redacted releases",
                count: loaded.releases ? pendingReleases : undefined,
              },
            ]
          : []),
        ...(managesWalls ? [{ id: "walls" as const, label: "Ethical walls" }] : []),
        ...(can(me, "rooms.hold") ? [{ id: "closed" as const, label: "Closed rooms" }] : []),
        ...(seesAudit
          ? ([
              { id: "explorer", label: "Investigate" },
              { id: "audit", label: "Audit exports" },
            ] as const)
          : []),
      ]}
    />
  );
}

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

type ReleasesListProps = {
  decidesReleases: boolean;
  loaded: { crossings: boolean; releases: boolean; exports: boolean; walls: boolean };
  failed: string[];
  decideRelease: (id: string, allow: boolean) => Promise<void>;
  visibleReleases: ReleaseRequest[];
  blockedReleases: Record<string, boolean>;
  setBlockedReleases: Dispatch<SetStateAction<Record<string, boolean>>>;
  setLineageMsgId: Dispatch<SetStateAction<string | null>>;
};

function ReleasesList({
  decidesReleases,
  loaded,
  failed,
  decideRelease,
  visibleReleases,
  blockedReleases,
  setBlockedReleases,
  setLineageMsgId,
}: ReleasesListProps) {
  return (
    <div className="inbox-stack">
      {!loaded.releases ? (
        <div className="lbl">{failed.length > 0 ? "Not loaded." : "Loading…"}</div>
      ) : visibleReleases.length === 0 ? (
        <div className="page-empty">
          <Shield size={22} />
          <h2>No redacted release requests</h2>
        </div>
      ) : (
        visibleReleases.map((r) => (
          <ReleaseCard
            key={r.release_id}
            decidesReleases={decidesReleases}
            decideRelease={decideRelease}
            setLineageMsgId={setLineageMsgId}
            blockedReleases={blockedReleases}
            setBlockedReleases={setBlockedReleases}
            r={r}
          />
        ))
      )}
    </div>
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
  const [mintTool, setMintTool] = useState("");
  const [explorerSub, setExplorerSub] = useState<ExplorerSubTab>("events");
  const [explorerBusy, setExplorerBusy] = useState(false);
  const [auditEvents, setAuditEvents] = useState<AuditEventRow[]>([]);
  const [auditStreams, setAuditStreams] = useState<string[]>([]);
  const [evStream, setEvStream] = useState("");
  const [evOp, setEvOp] = useState("");
  const [evQuery, setEvQuery] = useState("");
  const [mints, setMints] = useState<TokenMintRow[]>([]);
  const [mintSummary, setMintSummary] = useState<{ allowed: number; denied: number }>({
    allowed: 0,
    denied: 0,
  });
  const [mintDecision, setMintDecision] = useState("");
  const entitlementExplorer = useEntitlementExplorer({
    seesAudit,
    tab,
    load,
    explorerSub,
    setExplorerBusy,
    setAuditEvents,
    setAuditStreams,
    evStream,
    evOp,
    evQuery,
    setMints,
    setMintSummary,
    mintDecision,
    mintTool,
  });
  const { loadExplorer } = entitlementExplorer;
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
        <ComplianceTabs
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
        <CrossingsList
          managesWalls={managesWalls}
          loaded={loaded}
          failed={failed}
          decideCrossing={decideCrossing}
          revokeCrossing={revokeCrossing}
          visibleCrossings={visibleCrossings}
        />
      )}

      {tab === "releases" && canRedactedReleases && (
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
      )}

      {tab === "audit" && seesAudit && (
        <AuditExportsPanel exportsList={exportsList} complianceActions={complianceActions} />
      )}

      {tab === "explorer" && seesAudit && (
        <AccessExplorerPanel
          mintTool={mintTool}
          setMintTool={setMintTool}
          explorerSub={explorerSub}
          setExplorerSub={setExplorerSub}
          explorerBusy={explorerBusy}
          auditEvents={auditEvents}
          auditStreams={auditStreams}
          evStream={evStream}
          setEvStream={setEvStream}
          evOp={evOp}
          setEvOp={setEvOp}
          evQuery={evQuery}
          setEvQuery={setEvQuery}
          mints={mints}
          mintSummary={mintSummary}
          mintDecision={mintDecision}
          setMintDecision={setMintDecision}
          entitlementExplorer={entitlementExplorer}
          loadExplorer={loadExplorer}
        />
      )}

      {tab === "walls" && managesWalls && (
        <WallsPanel walls={walls} newWallForm={newWallForm} removeWall={removeWall} />
      )}

      {tab === "closed" && <ClosedRooms />}

      {lineageMsgId && <LineageModal messageId={lineageMsgId} onClose={() => setLineageMsgId(null)} />}
    </Page>
  );
}
