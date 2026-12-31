import { Check, GitFork, Lock, Plus, RefreshCw, Search, Shield, ShieldAlert, Trash2, X } from "lucide-react";
import { type Dispatch, type SetStateAction, useEffect, useRef, useState } from "react";
import { toast } from "sonner";

import {
  api,
  getCachedCompliance,
  getCacheEpoch,
  setCachedCompliance,
  type AuditEventRow,
  type AuditExport,
  type BarrierConflict,
  type EntitlementEventRow,
  type Person,
  type ReleaseRequest,
  type TokenMintRow,
  type WallCrossing,
} from "@/lib/api";
import { can } from "@/lib/access";
import { useFeature } from "@/lib/feature-flags";
import { cn, dateTime } from "@/lib/utils";
import { Badge, Button } from "../ui/primitives";
import { ClosedRooms } from "./ClosedRooms";
import { SendCheckPanel } from "../verification/SendCheckPanel";
import { LineageModal } from "../viewers/LineageModal";
import { Page, Tabs } from "../ui/Page";

type ComplianceTab = "crossings" | "releases" | "audit" | "explorer" | "walls" | "closed";
type ExplorerSubTab = "events" | "mints" | "entitlements";

function useComplianceData(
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

type UseEntitlementExplorerOptions = {
  seesAudit: boolean;
  tab: ComplianceTab;
  load: () => Promise<void>;
  explorerSub: ExplorerSubTab;
  setExplorerBusy: Dispatch<SetStateAction<boolean>>;
  setAuditEvents: Dispatch<SetStateAction<AuditEventRow[]>>;
  setAuditStreams: Dispatch<SetStateAction<string[]>>;
  evStream: string;
  evOp: string;
  evQuery: string;
  setMints: Dispatch<SetStateAction<TokenMintRow[]>>;
  setMintSummary: Dispatch<SetStateAction<{ allowed: number; denied: number }>>;
  mintDecision: string;
  mintTool: string;
};

function useEntitlementExplorer({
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
}: UseEntitlementExplorerOptions) {
  const [entitlements, setEntitlements] = useState<EntitlementEventRow[]>([]);
  const [entPrincipal, setEntPrincipal] = useState("");
  const [entGroup, setEntGroup] = useState("");
  const loadExplorer = async (sub: ExplorerSubTab = explorerSub) => {
    if (!seesAudit) return;
    setExplorerBusy(true);
    try {
      if (sub === "events") {
        const res = await api.auditEvents({
          stream: evStream || undefined,
          op: evOp || undefined,
          q: evQuery.trim() || undefined,
          limit: 100,
        });
        setAuditEvents(res.events);
        setAuditStreams(res.streams);
      } else if (sub === "mints") {
        const res = await api.auditTokenMints({
          decision: mintDecision || undefined,
          tool: mintTool.trim() || undefined,
          limit: 100,
        });
        setMints(res.mints);
        setMintSummary(res.summary);
      } else {
        const res = await api.auditEntitlements({
          principal_id: entPrincipal.trim() || undefined,
          group_id: entGroup.trim() || undefined,
          limit: 100,
        });
        setEntitlements(res.events);
      }
    } catch (err) {
      toast.error((err as Error).message || "Could not query audit logs");
    } finally {
      setExplorerBusy(false);
    }
  };
  useEffect(() => {
    void load();
  }, []);
  useEffect(() => {
    if (tab === "explorer" && seesAudit) {
      void loadExplorer(explorerSub);
    }
  }, [tab, explorerSub]);
  return { entitlements, entPrincipal, setEntPrincipal, entGroup, setEntGroup, loadExplorer };
}

function useNewWallForm(load: () => Promise<void>) {
  const [wallA, setWallA] = useState("");
  const [wallB, setWallB] = useState("");
  const [wallDesc, setWallDesc] = useState("");
  const [savingWall, setSavingWall] = useState(false);
  const addWall = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!wallA.trim() || !wallB.trim() || savingWall) return;
    setSavingWall(true);
    try {
      await api.addBarrierConflict({
        barrier_a: wallA.trim(),
        barrier_b: wallB.trim(),
        description: wallDesc.trim(),
      });
      setWallA("");
      setWallB("");
      setWallDesc("");
      toast.success("Ethical wall conflict saved");
      await load();
    } catch (err) {
      toast.error((err as Error).message || "Could not save ethical wall");
    } finally {
      setSavingWall(false);
    }
  };
  return { wallA, setWallA, wallB, setWallB, wallDesc, setWallDesc, savingWall, addWall };
}

function useComplianceActions(load: () => Promise<void>) {
  const removeWall = async (w: BarrierConflict) => {
    try {
      await api.deleteBarrierConflict(w.barrier_a, w.barrier_b);
      toast.success(`Removed conflict ${w.barrier_a} ↔ ${w.barrier_b}`);
      await load();
    } catch (err) {
      toast.error((err as Error).message || "Could not remove ethical wall");
    }
  };
  const decideCrossing = async (id: string, allow: boolean) => {
    try {
      await api.decideWallCrossing(id, allow);
      toast.success(allow ? "Wall-crossing approved" : "Wall-crossing denied");
      await load();
    } catch (err) {
      toast.error((err as Error).message || "Could not update wall-crossing");
    }
  };
  const revokeCrossing = async (id: string) => {
    try {
      await api.revokeWallCrossing(id);
      toast.success("Wall-crossing revoked");
      await load();
    } catch (err) {
      toast.error((err as Error).message || "Could not revoke wall-crossing");
    }
  };
  const decideRelease = async (id: string, allow: boolean) => {
    try {
      await api.decideRelease(id, allow);
      toast.success(allow ? "Redacted release approved & delivered" : "Release denied");
      await load();
    } catch (err) {
      toast.error((err as Error).message || "Could not decide release");
    }
  };
  const [busyAudit, setBusyAudit] = useState(false);
  const exportNow = async () => {
    setBusyAudit(true);
    try {
      const res = await api.auditExportNow();
      toast.success(
        res.exported
          ? `Exported WORM batch #${res.batch_seq} (${res.record_count} records)`
          : "No new audit records since last batch",
      );
      await load();
    } catch (err) {
      toast.error((err as Error).message || "Export failed");
    } finally {
      setBusyAudit(false);
    }
  };
  const [verifyResult, setVerifyResult] = useState<{
    valid: boolean;
    checked: number;
    head_hash?: string;
    error?: string;
  } | null>(null);
  const verifyChain = async () => {
    setBusyAudit(true);
    try {
      const res = await api.auditVerify();
      setVerifyResult(res);
    } catch (err) {
      toast.error((err as Error).message || "Verification failed");
    } finally {
      setBusyAudit(false);
    }
  };
  return {
    removeWall,
    decideCrossing,
    revokeCrossing,
    decideRelease,
    busyAudit,
    exportNow,
    verifyResult,
    verifyChain,
  };
}

type ComplianceTabsProps = {
  me: Person;
  canRedactedReleases: boolean;
  managesWalls: boolean;
  seesAudit: boolean;
  tab: ComplianceTab;
  setTab: Dispatch<SetStateAction<ComplianceTab>>;
  loaded: { crossings: boolean; releases: boolean; exports: boolean; walls: boolean };
  pendingCrossings: number;
  pendingReleases: number;
};

function ComplianceTabs({
  me,
  canRedactedReleases,
  managesWalls,
  seesAudit,
  tab,
  setTab,
  loaded,
  pendingCrossings,
  pendingReleases,
}: ComplianceTabsProps) {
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

type CrossingsListProps = {
  managesWalls: boolean;
  loaded: { crossings: boolean; releases: boolean; exports: boolean; walls: boolean };
  failed: string[];
  decideCrossing: (id: string, allow: boolean) => Promise<void>;
  revokeCrossing: (id: string) => Promise<void>;
  visibleCrossings: WallCrossing[];
};

function CrossingsList({
  managesWalls,
  loaded,
  failed,
  decideCrossing,
  revokeCrossing,
  visibleCrossings,
}: CrossingsListProps) {
  return (
    <div className="inbox-stack">
      {!loaded.crossings ? (
        <div className="lbl">{failed.length > 0 ? "Not loaded." : "Loading…"}</div>
      ) : visibleCrossings.length === 0 ? (
        <div className="page-empty">
          <ShieldAlert size={22} />
          <h2>No wall-crossing requests</h2>
        </div>
      ) : (
        visibleCrossings.map((wc) => (
          <div key={wc.crossing_id} className="inbox-card">
            <div className="inbox-card-head">
              <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                <strong>{wc.principal_name || wc.principal_id}</strong>
                <span className="lbl">to {wc.space_name || wc.space_id}</span>
                <span
                  className={cn(
                    "state lbl",
                    wc.status === "approved" ? "is-ok" : wc.status === "pending" && "is-warn",
                  )}
                >
                  {wc.status[0]!.toUpperCase() + wc.status.slice(1)}
                </span>
              </div>
              <span className="lbl">{dateTime(wc.created_at)}</span>
            </div>
            <p style={{ margin: "6px 0", fontSize: 13 }}>{wc.purpose}</p>
            <div className="lbl">
              Requested by {wc.requester_name || wc.requested_by} for {wc.duration_hours} hours
              {wc.expires_at ? ` · Expires ${dateTime(wc.expires_at)}` : ""}
            </div>
            {managesWalls && (
              <div className="inbox-card-actions">
                {wc.status === "pending" && (
                  <>
                    <Button
                      size="sm"
                      variant="accent"
                      onClick={() => void decideCrossing(wc.crossing_id, true)}
                    >
                      <Check size={12} /> Approve
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => void decideCrossing(wc.crossing_id, false)}
                    >
                      <X size={12} /> Deny
                    </Button>
                  </>
                )}
                {wc.status === "approved" && (
                  <Button size="sm" variant="destructive" onClick={() => void revokeCrossing(wc.crossing_id)}>
                    Revoke access
                  </Button>
                )}
              </div>
            )}
          </div>
        ))
      )}
    </div>
  );
}

type ReleaseCardProps = {
  decidesReleases: boolean;
  decideRelease: (id: string, allow: boolean) => Promise<void>;
  setLineageMsgId: Dispatch<SetStateAction<string | null>>;
  blockedReleases: Record<string, boolean>;
  setBlockedReleases: Dispatch<SetStateAction<Record<string, boolean>>>;
  r: ReleaseRequest;
};

function ReleaseCard({
  decidesReleases,
  decideRelease,
  setLineageMsgId,
  blockedReleases,
  setBlockedReleases,
  r,
}: ReleaseCardProps) {
  return (
    <div className="inbox-card">
      <div className="inbox-card-head">
        <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
          <strong>
            {r.source_space_name || r.source_space_id} → {r.target_space_name || r.target_space_id}
          </strong>
          <span
            className={cn(
              "state lbl",
              r.status === "approved" ? "is-ok" : r.status === "pending" && "is-warn",
            )}
          >
            {r.status[0]!.toUpperCase() + r.status.slice(1)}
          </span>
        </div>
        <span className="lbl">{dateTime(r.created_at)}</span>
      </div>

      <div className="lbl" style={{ marginTop: 4 }}>
        Requested by {r.requester_name || r.requested_by} · Justification: <b>{r.justification}</b>
      </div>

      <div className="release-compare">
        {r.original_text && (
          <div className="release-pane">
            <div className="lbl" style={{ fontWeight: 600, marginBottom: 4 }}>
              Original (restricted)
            </div>
            <div style={{ fontSize: 12.5, whiteSpace: "pre-wrap" }}>{r.original_text}</div>
          </div>
        )}
        <div className="release-pane">
          <div className="lbl" style={{ fontWeight: 600, marginBottom: 4 }}>
            Proposed redacted release
          </div>
          <div style={{ fontSize: 12.5, whiteSpace: "pre-wrap" }}>{r.redacted_text}</div>
        </div>
      </div>

      <SendCheckPanel
        kind="release"
        subjectId={r.release_id}
        spaceId={r.source_space_id}
        isPending={r.status === "pending"}
        onBlockingChange={(blocked) =>
          setBlockedReleases((prev) =>
            prev[r.release_id] === blocked ? prev : { ...prev, [r.release_id]: blocked },
          )
        }
      />

      <div className="inbox-card-actions">
        <Button size="sm" variant="ghost" onClick={() => setLineageMsgId(r.source_message_id)}>
          <GitFork size={12} /> Inspect lineage
        </Button>
        {decidesReleases && r.status === "pending" && (
          <>
            <Button
              size="sm"
              variant="accent"
              disabled={Boolean(blockedReleases[r.release_id])}
              title={blockedReleases[r.release_id] ? "Must pass source check before releasing" : undefined}
              onClick={() => void decideRelease(r.release_id, true)}
            >
              <Check size={12} /> Approve &amp; release
            </Button>
            <Button size="sm" variant="outline" onClick={() => void decideRelease(r.release_id, false)}>
              <X size={12} /> Deny
            </Button>
          </>
        )}
      </div>
    </div>
  );
}

type AuditExportsPanelProps = {
  exportsList: AuditExport[];
  busyAudit: boolean;
  exportNow: () => Promise<void>;
  verifyResult: { valid: boolean; checked: number; head_hash?: string; error?: string } | null;
  verifyChain: () => Promise<void>;
};

function AuditExportsPanel({
  exportsList,
  busyAudit,
  exportNow,
  verifyResult,
  verifyChain,
}: AuditExportsPanelProps) {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        <Button variant="accent" disabled={busyAudit} onClick={() => void exportNow()}>
          Export now
        </Button>
        <Button variant="outline" disabled={busyAudit} onClick={() => void verifyChain()}>
          Verify exports
        </Button>
      </div>

      {verifyResult && (
        <div className={verifyResult.valid ? "safe-note" : "alert-box"}>
          {verifyResult.valid ? (
            <>
              <b>Hash chain verified:</b> {verifyResult.checked} batches intact. Head:{" "}
              <code>{verifyResult.head_hash?.slice(0, 16)}…</code>
            </>
          ) : (
            <>
              <b>Verification failed:</b> {verifyResult.error}
            </>
          )}
        </div>
      )}

      <div className="inbox-stack">
        {exportsList.map((ex) => (
          <div key={ex.export_id} className="inbox-card">
            <div className="inbox-card-head">
              <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <strong>Batch #{ex.batch_seq}</strong>
                <Badge variant="outline">{ex.record_count} records</Badge>
              </div>
              <span className="lbl">{dateTime(ex.created_at)}</span>
            </div>
            <div className="lbl" style={{ marginTop: 4 }}>
              Hash: <code>{ex.bundle_hash.slice(0, 24)}…</code> · URI: <code>{ex.s3_uri}</code>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

type ExplorerTabsProps = {
  explorerSub: ExplorerSubTab;
  setExplorerSub: Dispatch<SetStateAction<ExplorerSubTab>>;
  explorerBusy: boolean;
  mintSummary: { allowed: number; denied: number };
  loadExplorer: (sub?: ExplorerSubTab) => Promise<void>;
};

function ExplorerTabs({
  explorerSub,
  setExplorerSub,
  explorerBusy,
  mintSummary,
  loadExplorer,
}: ExplorerTabsProps) {
  return (
    <div
      style={{
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
        flexWrap: "wrap",
        gap: 8,
      }}
    >
      <div className="tab-strip compact">
        <button
          type="button"
          className={cn(explorerSub === "events" && "on")}
          onClick={() => setExplorerSub("events")}
        >
          Audit events
        </button>
        <button
          type="button"
          className={cn(explorerSub === "mints" && "on")}
          onClick={() => setExplorerSub("mints")}
        >
          Access tokens
          <span className="seg-count">
            {mintSummary.allowed} allowed, {mintSummary.denied} denied
          </span>
        </button>
        <button
          type="button"
          className={cn(explorerSub === "entitlements" && "on")}
          onClick={() => setExplorerSub("entitlements")}
        >
          Entitlements
        </button>
      </div>
      <Button size="sm" variant="outline" disabled={explorerBusy} onClick={() => void loadExplorer()}>
        <RefreshCw size={12} /> Refresh
      </Button>
    </div>
  );
}

type EventsExplorerProps = {
  explorerBusy: boolean;
  auditEvents: AuditEventRow[];
  auditStreams: string[];
  evStream: string;
  setEvStream: Dispatch<SetStateAction<string>>;
  evOp: string;
  setEvOp: Dispatch<SetStateAction<string>>;
  evQuery: string;
  setEvQuery: Dispatch<SetStateAction<string>>;
  loadExplorer: (sub?: ExplorerSubTab) => Promise<void>;
};

function EventsExplorer({
  explorerBusy,
  auditEvents,
  auditStreams,
  evStream,
  setEvStream,
  evOp,
  setEvOp,
  evQuery,
  setEvQuery,
  loadExplorer,
}: EventsExplorerProps) {
  return (
    <>
      <form
        style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}
        onSubmit={(e) => {
          e.preventDefault();
          void loadExplorer("events");
        }}
      >
        <select
          className="version-select"
          aria-label="Filter audit stream"
          value={evStream}
          onChange={(e) => setEvStream(e.target.value)}
        >
          <option value="">All streams</option>
          {auditStreams.map((s) => (
            <option key={s} value={s}>
              {s}
            </option>
          ))}
        </select>
        <select
          className="version-select"
          aria-label="Filter audit op"
          value={evOp}
          onChange={(e) => setEvOp(e.target.value)}
        >
          <option value="">All ops</option>
          <option value="INSERT">INSERT</option>
          <option value="UPDATE">UPDATE</option>
          <option value="DELETE">DELETE</option>
        </select>
        <input
          className="version-select"
          style={{ flex: "1 1 180px", minWidth: 0 }}
          value={evQuery}
          onChange={(e) => setEvQuery(e.target.value)}
          placeholder="Filter by record, task, or space…"
        />
        <Button size="sm" type="submit" variant="accent" disabled={explorerBusy}>
          <Search size={12} /> Search
        </Button>
      </form>

      <div className="lbl">
        Zero-god-mode invariant active: personal and private room message bodies are automatically redacted
        unless formally released.
      </div>

      <div className="inbox-stack">
        {auditEvents.length === 0 ? (
          <div className="empty-card">
            <strong>No matching audit events</strong>
          </div>
        ) : (
          auditEvents.map((ev) => (
            <details key={ev.seq} className="inbox-card">
              <summary style={{ cursor: "pointer", listStyle: "none" }}>
                <div className="inbox-card-head">
                  <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                    <Badge variant="outline">#{ev.seq}</Badge>
                    <strong>{ev.stream}</strong>
                    <Badge variant="secondary">{ev.op}</Badge>
                    <code className="lbl">{ev.record_id}</code>
                    {ev.exported && <Badge variant="success">WORM exported</Badge>}
                    {Boolean(ev.record?._redacted || ev.record?.body?._redacted) && (
                      <Badge variant="warning">Body redacted</Badge>
                    )}
                  </div>
                  <span className="lbl">{dateTime(ev.recorded_at)}</span>
                </div>
              </summary>
              <pre className="mono" style={{ marginTop: 8, maxHeight: 220, overflow: "auto" }}>
                {JSON.stringify(ev.record, null, 2)}
              </pre>
            </details>
          ))
        )}
      </div>
    </>
  );
}

type MintsExplorerProps = {
  explorerBusy: boolean;
  mints: TokenMintRow[];
  mintDecision: string;
  setMintDecision: Dispatch<SetStateAction<string>>;
  mintTool: string;
  setMintTool: Dispatch<SetStateAction<string>>;
  loadExplorer: (sub?: ExplorerSubTab) => Promise<void>;
};

function MintsExplorer({
  explorerBusy,
  mints,
  mintDecision,
  setMintDecision,
  mintTool,
  setMintTool,
  loadExplorer,
}: MintsExplorerProps) {
  return (
    <>
      <form
        style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}
        onSubmit={(e) => {
          e.preventDefault();
          void loadExplorer("mints");
        }}
      >
        <select
          className="version-select"
          aria-label="Filter mint decision"
          value={mintDecision}
          onChange={(e) => setMintDecision(e.target.value)}
        >
          <option value="">All decisions</option>
          <option value="allowed">Allowed</option>
          <option value="denied">Denied</option>
        </select>
        <input
          className="version-select"
          value={mintTool}
          onChange={(e) => setMintTool(e.target.value)}
          placeholder="Filter by tool (e.g. actions.email_send)…"
        />
        <Button size="sm" type="submit" variant="accent" disabled={explorerBusy}>
          <Search size={12} /> Search
        </Button>
      </form>

      <div className="inbox-stack">
        {mints.length === 0 ? (
          <div className="empty-card">
            <strong>No matching broker token mints</strong>
          </div>
        ) : (
          mints.map((m) => (
            <div key={m.jti} className="inbox-card">
              <div className="inbox-card-head">
                <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                  <Badge variant={m.decision === "allowed" ? "success" : "destructive"}>{m.decision}</Badge>
                  <strong>{m.tool}</strong>
                  <Badge variant="outline">{m.audience}</Badge>
                  {m.requested_by && <span className="lbl">by {m.requested_by}</span>}
                  {m.space_id && <code className="lbl">{m.space_id}</code>}
                </div>
                <span className="lbl">{dateTime(m.created_at)}</span>
              </div>
              <div className="lbl" style={{ marginTop: 4 }}>
                Task: <code>{m.task_id}</code>
                {m.reason ? ` · Reason: ${m.reason}` : ""}
              </div>
            </div>
          ))
        )}
      </div>
    </>
  );
}

type EntitlementsExplorerProps = {
  explorerBusy: boolean;
  entitlements: EntitlementEventRow[];
  entPrincipal: string;
  setEntPrincipal: Dispatch<SetStateAction<string>>;
  entGroup: string;
  setEntGroup: Dispatch<SetStateAction<string>>;
  loadExplorer: (sub?: ExplorerSubTab) => Promise<void>;
};

function EntitlementsExplorer({
  explorerBusy,
  entitlements,
  entPrincipal,
  setEntPrincipal,
  entGroup,
  setEntGroup,
  loadExplorer,
}: EntitlementsExplorerProps) {
  return (
    <>
      <form
        style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}
        onSubmit={(e) => {
          e.preventDefault();
          void loadExplorer("entitlements");
        }}
      >
        <input
          className="version-select"
          value={entPrincipal}
          onChange={(e) => setEntPrincipal(e.target.value)}
          placeholder="Principal ID (e.g. ana)…"
        />
        <input
          className="version-select"
          value={entGroup}
          onChange={(e) => setEntGroup(e.target.value)}
          placeholder="Group ID (e.g. deal-falcon)…"
        />
        <Button size="sm" type="submit" variant="accent" disabled={explorerBusy}>
          <Search size={12} /> Search
        </Button>
      </form>

      <div className="inbox-stack">
        {entitlements.length === 0 ? (
          <div className="empty-card">
            <strong>No entitlement sync events found</strong>
          </div>
        ) : (
          entitlements.map((ev) => (
            <div key={ev.event_id} className="inbox-card">
              <div className="inbox-card-head">
                <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                  <Badge variant={ev.op === "add" ? "success" : "warning"}>{ev.op}</Badge>
                  <strong>{ev.principal_id}</strong>
                  <span className="lbl">→</span>
                  <Badge variant="outline">{ev.group_id}</Badge>
                </div>
                <span className="lbl">{dateTime(ev.received_at)}</span>
              </div>
            </div>
          ))
        )}
      </div>
    </>
  );
}

type WallsPanelProps = {
  walls: BarrierConflict[];
  wallA: string;
  setWallA: Dispatch<SetStateAction<string>>;
  wallB: string;
  setWallB: Dispatch<SetStateAction<string>>;
  wallDesc: string;
  setWallDesc: Dispatch<SetStateAction<string>>;
  savingWall: boolean;
  addWall: (e: React.FormEvent) => Promise<void>;
  removeWall: (w: BarrierConflict) => Promise<void>;
};

function WallsPanel({
  walls,
  wallA,
  setWallA,
  wallB,
  setWallB,
  wallDesc,
  setWallDesc,
  savingWall,
  addWall,
  removeWall,
}: WallsPanelProps) {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      <form
        className="inbox-card"
        onSubmit={(e) => void addWall(e)}
        style={{ display: "flex", flexDirection: "column", gap: 10 }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
          <Lock size={14} />
          <strong>Add Multi-Compartment Ethical Wall</strong>
        </div>
        <p className="lbl" style={{ margin: 0 }}>
          Principals in conflicting barrier compartments (e.g., <code>deal:falcon</code> and{" "}
          <code>deal:orion</code>) cannot join the same space without a Compliance wall-crossing.
        </p>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
          <input
            className="version-select"
            required
            value={wallA}
            onChange={(e) => setWallA(e.target.value)}
            placeholder="Compartment A (e.g. deal:falcon)"
          />
          <span className="lbl">↔</span>
          <input
            className="version-select"
            required
            value={wallB}
            onChange={(e) => setWallB(e.target.value)}
            placeholder="Compartment B (e.g. deal:orion)"
          />
          <input
            className="version-select"
            style={{ flex: "1 1 180px", minWidth: 0 }}
            value={wallDesc}
            onChange={(e) => setWallDesc(e.target.value)}
            placeholder="Conflict rationale (optional)"
          />
          <Button size="sm" type="submit" variant="accent" disabled={savingWall}>
            <Plus size={12} /> {savingWall ? "Saving…" : "Add wall"}
          </Button>
        </div>
      </form>

      <div className="inbox-stack">
        {walls.map((w) => {
          const isDefault = w.barrier_a === "private" && w.barrier_b === "public";
          return (
            <div key={`${w.barrier_a}:${w.barrier_b}`} className="inbox-card">
              <div className="inbox-card-head">
                <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                  <Badge variant="warning">{w.barrier_a}</Badge>
                  <span className="lbl">↔</span>
                  <Badge variant="warning">{w.barrier_b}</Badge>
                  {isDefault && <Badge variant="secondary">Firmwide default</Badge>}
                </div>
                {!isDefault && (
                  <Button size="sm" variant="ghost" onClick={() => void removeWall(w)}>
                    <Trash2 size={12} /> Remove
                  </Button>
                )}
              </div>
              {w.description && <div style={{ fontSize: 13, marginTop: 6 }}>{w.description}</div>}
              <div className="lbl" style={{ marginTop: 4 }}>
                Added by {w.created_by} · {dateTime(w.created_at)}
              </div>
            </div>
          );
        })}
      </div>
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

type AccessExplorerPanelProps = {
  mintTool: string;
  setMintTool: Dispatch<SetStateAction<string>>;
  explorerSub: ExplorerSubTab;
  setExplorerSub: Dispatch<SetStateAction<ExplorerSubTab>>;
  explorerBusy: boolean;
  auditEvents: AuditEventRow[];
  auditStreams: string[];
  evStream: string;
  setEvStream: Dispatch<SetStateAction<string>>;
  evOp: string;
  setEvOp: Dispatch<SetStateAction<string>>;
  evQuery: string;
  setEvQuery: Dispatch<SetStateAction<string>>;
  mints: TokenMintRow[];
  mintSummary: { allowed: number; denied: number };
  mintDecision: string;
  setMintDecision: Dispatch<SetStateAction<string>>;
  entitlements: EntitlementEventRow[];
  entPrincipal: string;
  setEntPrincipal: Dispatch<SetStateAction<string>>;
  entGroup: string;
  setEntGroup: Dispatch<SetStateAction<string>>;
  loadExplorer: (sub?: ExplorerSubTab) => Promise<void>;
};

function AccessExplorerPanel({
  mintTool,
  setMintTool,
  explorerSub,
  setExplorerSub,
  explorerBusy,
  auditEvents,
  auditStreams,
  evStream,
  setEvStream,
  evOp,
  setEvOp,
  evQuery,
  setEvQuery,
  mints,
  mintSummary,
  mintDecision,
  setMintDecision,
  entitlements,
  entPrincipal,
  setEntPrincipal,
  entGroup,
  setEntGroup,
  loadExplorer,
}: AccessExplorerPanelProps) {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <ExplorerTabs
        explorerSub={explorerSub}
        setExplorerSub={setExplorerSub}
        explorerBusy={explorerBusy}
        mintSummary={mintSummary}
        loadExplorer={loadExplorer}
      />

      {explorerSub === "events" && (
        <EventsExplorer
          explorerBusy={explorerBusy}
          auditEvents={auditEvents}
          auditStreams={auditStreams}
          evStream={evStream}
          setEvStream={setEvStream}
          evOp={evOp}
          setEvOp={setEvOp}
          evQuery={evQuery}
          setEvQuery={setEvQuery}
          loadExplorer={loadExplorer}
        />
      )}

      {explorerSub === "mints" && (
        <MintsExplorer
          explorerBusy={explorerBusy}
          mints={mints}
          mintDecision={mintDecision}
          setMintDecision={setMintDecision}
          mintTool={mintTool}
          setMintTool={setMintTool}
          loadExplorer={loadExplorer}
        />
      )}

      {explorerSub === "entitlements" && (
        <EntitlementsExplorer
          explorerBusy={explorerBusy}
          entitlements={entitlements}
          entPrincipal={entPrincipal}
          setEntPrincipal={setEntPrincipal}
          entGroup={entGroup}
          setEntGroup={setEntGroup}
          loadExplorer={loadExplorer}
        />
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
  const { tab, setTab, crossings, releases, exportsList, walls, loaded, failed, load } = useComplianceData(
    canRedactedReleases,
    cached,
    managesWalls,
    seesAudit,
  );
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
  const { entitlements, entPrincipal, setEntPrincipal, entGroup, setEntGroup, loadExplorer } =
    useEntitlementExplorer({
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
  const { wallA, setWallA, wallB, setWallB, wallDesc, setWallDesc, savingWall, addWall } =
    useNewWallForm(load);
  const {
    removeWall,
    decideCrossing,
    revokeCrossing,
    decideRelease,
    busyAudit,
    exportNow,
    verifyResult,
    verifyChain,
  } = useComplianceActions(load);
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
          tab={tab}
          setTab={setTab}
          loaded={loaded}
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
        <AuditExportsPanel
          exportsList={exportsList}
          busyAudit={busyAudit}
          exportNow={exportNow}
          verifyResult={verifyResult}
          verifyChain={verifyChain}
        />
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
          entitlements={entitlements}
          entPrincipal={entPrincipal}
          setEntPrincipal={setEntPrincipal}
          entGroup={entGroup}
          setEntGroup={setEntGroup}
          loadExplorer={loadExplorer}
        />
      )}

      {tab === "walls" && managesWalls && (
        <WallsPanel
          walls={walls}
          wallA={wallA}
          setWallA={setWallA}
          wallB={wallB}
          setWallB={setWallB}
          wallDesc={wallDesc}
          setWallDesc={setWallDesc}
          savingWall={savingWall}
          addWall={addWall}
          removeWall={removeWall}
        />
      )}

      {tab === "closed" && <ClosedRooms />}

      {lineageMsgId && <LineageModal messageId={lineageMsgId} onClose={() => setLineageMsgId(null)} />}
    </Page>
  );
}
