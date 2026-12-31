import {
  type WallCrossing,
  type ReleaseRequest,
  type AuditExport,
  type BarrierConflict,
  api,
  setCachedCompliance,
} from "@/lib/api";
import { getCacheEpoch } from "@/lib/http/cache-epoch";
import { type Dispatch, type SetStateAction, useState, useEffect, useRef } from "react";
import type { ComplianceTab } from "../compliance-types";

export function useComplianceData(
  canRedactedReleases: boolean,
  cached: { crossings: WallCrossing[]; releases: ReleaseRequest[] } | undefined,
  managesWalls: boolean,
  seesAudit: boolean,
): {
  tab: ComplianceTab;
  setTab: Dispatch<SetStateAction<ComplianceTab>>;
  crossings: WallCrossing[];
  releases: ReleaseRequest[];
  exportsList: AuditExport[];
  walls: BarrierConflict[];
  loaded: { crossings: boolean; releases: boolean; exports: boolean; walls: boolean };
  failed: string[];
  load: () => Promise<void>;
} {
  const [tab, setTab] = useState<ComplianceTab>("crossings");
  useEffect(() => {
    if (tab === "releases" && !canRedactedReleases) {
      setTab("crossings");
    }
  }, [tab, canRedactedReleases]);
  const loadSeqRef = useRef(0);
  const [crossings, setCrossings] = useState<WallCrossing[]>(cached?.crossings ?? []);
  const [releases, setReleases] = useState<ReleaseRequest[]>(cached?.releases ?? []);
  const [exportsList, setExportsList] = useState<AuditExport[]>([]);
  const [walls, setWalls] = useState<BarrierConflict[]>([]);
  const [loaded, setLoaded] = useState({
    crossings: Boolean(cached),
    releases: Boolean(cached),
    exports: false,
    walls: false,
  });
  const [failed, setFailed] = useState<string[]>([]);
  const load = async () => {
    const ep = getCacheEpoch();
    const seq = ++loadSeqRef.current;
    const [wc, rel, aud, bc] = await Promise.allSettled([
      api.wallCrossings(),
      canRedactedReleases ? api.releases() : Promise.resolve([]),
      seesAudit ? api.auditExports() : Promise.resolve([]),
      managesWalls ? api.barrierConflicts() : Promise.resolve([]),
    ]);
    if (loadSeqRef.current !== seq) return;
    if (wc.status === "fulfilled") setCrossings(wc.value);
    if (rel.status === "fulfilled") setReleases(rel.value);
    if (aud.status === "fulfilled") setExportsList(aud.value);
    if (bc.status === "fulfilled") setWalls(bc.value);
    setLoaded((was) => ({
      crossings: was.crossings || wc.status === "fulfilled",
      releases: was.releases || rel.status === "fulfilled",
      exports: was.exports || aud.status === "fulfilled",
      walls: was.walls || bc.status === "fulfilled",
    }));
    setFailed([
      ...(wc.status === "rejected" ? ["wall-crossings"] : []),
      ...(rel.status === "rejected" ? ["redacted releases"] : []),
      ...(aud.status === "rejected" ? ["audit batches"] : []),
      ...(bc.status === "rejected" ? ["ethical walls"] : []),
    ]);
    if (wc.status === "fulfilled" && rel.status === "fulfilled") setCachedCompliance(wc.value, rel.value, ep);
  };
  return { tab, setTab, crossings, releases, exportsList, walls, loaded, failed, load };
}
