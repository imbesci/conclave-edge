import { can } from "@/lib/account/access";
import type { AuditExport, BarrierConflict, Person, ReleaseRequest, WallCrossing } from "@/lib/api";
import { Tabs } from "../ui/Page";
import { useComplianceData } from "./hooks/useComplianceData";
import type { Dispatch, SetStateAction } from "react";
import type { ComplianceTab } from "./compliance-types";

type ComplianceTabsProps = {
  me: Person;
  canRedactedReleases: boolean;
  managesWalls: boolean;
  seesAudit: boolean;
  complianceData: ReturnType<typeof useComplianceData>;
  pendingCrossings: number;
  pendingReleases: number;
};
export function ComplianceTabs({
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
type ComplianceTabBarProps = {
  me: Person;
  canRedactedReleases: boolean;
  managesWalls: boolean;
  seesAudit: boolean;
  complianceData: {
    tab: ComplianceTab;
    setTab: Dispatch<SetStateAction<ComplianceTab>>;
    crossings: WallCrossing[];
    releases: ReleaseRequest[];
    exportsList: AuditExport[];
    walls: BarrierConflict[];
    loaded: { crossings: boolean; releases: boolean; exports: boolean; walls: boolean };
    failed: string[];
    load: () => Promise<void>;
  };
  pendingCrossings: number;
  pendingReleases: number;
};
export function ComplianceTabBar({
  me,
  canRedactedReleases,
  managesWalls,
  seesAudit,
  complianceData,
  pendingCrossings,
  pendingReleases,
}: ComplianceTabBarProps) {
  return (
    <ComplianceTabs
      me={me}
      canRedactedReleases={canRedactedReleases}
      managesWalls={managesWalls}
      seesAudit={seesAudit}
      complianceData={complianceData}
      pendingCrossings={pendingCrossings}
      pendingReleases={pendingReleases}
    />
  );
}
