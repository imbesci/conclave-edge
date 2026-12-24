import {
  Archive,
  Check,
  CheckCircle2,
  GitFork,
  KeyRound,
  Lock,
  Plus,
  RefreshCw,
  Search,
  Shield,
  ShieldAlert,
  Trash2,
  X,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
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
import { cn, dateTime } from "@/lib/utils";
import { Badge, Button } from "../ui/primitives";
import { SendCheckPanel } from "../verification/SendCheckPanel";
import { LineageModal } from "../viewers/LineageModal";

type ComplianceTab = "crossings" | "releases" | "audit" | "explorer" | "walls";
type ExplorerSubTab = "events" | "mints" | "entitlements";

export function ComplianceView({ me }: { me: Person }) {
  const cached = getCachedCompliance();
  const [tab, setTab] = useState<ComplianceTab>("crossings");
  const [statusFilter, setStatusFilter] = useState<string>("all");
  const [crossings, setCrossings] = useState<WallCrossing[]>(cached?.crossings ?? []);
  const [releases, setReleases] = useState<ReleaseRequest[]>(cached?.releases ?? []);
  const [exportsList, setExportsList] = useState<AuditExport[]>([]);
  const [verifyResult, setVerifyResult] = useState<{
    valid: boolean;
    checked: number;
    head_hash?: string;
    error?: string;
  } | null>(null);
  const [busyAudit, setBusyAudit] = useState(false);
  const [lineageMsgId, setLineageMsgId] = useState<string | null>(null);
  const [blockedReleases, setBlockedReleases] = useState<Record<string, boolean>>({});

  // Investigation Explorer state (Compliance-only)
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
  const [mintTool, setMintTool] = useState("");
  const [entitlements, setEntitlements] = useState<EntitlementEventRow[]>([]);
  const [entPrincipal, setEntPrincipal] = useState("");
  const [entGroup, setEntGroup] = useState("");

  // Multi-compartment ethical walls state
  const [walls, setWalls] = useState<BarrierConflict[]>([]);
  const [wallA, setWallA] = useState("");
  const [wallB, setWallB] = useState("");
  const [wallDesc, setWallDesc] = useState("");
  const [savingWall, setSavingWall] = useState(false);

  const isCompliance = Boolean(
    me.is_compliance || me.roles?.some((r) => r.role === "compliance_admin"),
  );

  /** Lists that loaded at least once: until then an empty one means nothing. */
  const [loaded, setLoaded] = useState({
    crossings: Boolean(cached),
    releases: Boolean(cached),
    exports: false,
    walls: false,
  });
  const [failed, setFailed] = useState<string[]>([]);
  const loadSeqRef = useRef(0);

  const load = async () => {
    const ep = getCacheEpoch();
    const seq = ++loadSeqRef.current;
    const [wc, rel, aud, bc] = await Promise.allSettled([
      api.wallCrossings(),
      api.releases(),
      isCompliance ? api.auditExports() : Promise.resolve([]),
      isCompliance ? api.barrierConflicts() : Promise.resolve([]),
    ]);
    if (loadSeqRef.current !== seq) return;
    // A list that could not be loaded keeps what it last showed, and the page says so.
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

  const loadExplorer = async (sub: ExplorerSubTab = explorerSub) => {
    if (!isCompliance) return;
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
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (tab === "explorer" && isCompliance) {
      void loadExplorer(explorerSub);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab, explorerSub]);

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

  const pendingCrossings = crossings.filter((c) => c.status === "pending").length;
  const pendingReleases = releases.filter((r) => r.status === "pending").length;

  const visibleCrossings =
    statusFilter === "all"
      ? crossings
      : crossings.filter((c) => c.status === statusFilter);
  const visibleReleases =
    statusFilter === "all"
      ? releases
      : releases.filter((r) => r.status === statusFilter);

  return (
    <div className="page-view">
      <div className="page-inner">
        <header className="page-head">
          <div>
            <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
              <Shield size={18} />
              <h1>Compliance &amp; Information Barriers</h1>
              {isCompliance && <Badge variant="accent">Compliance Officer</Badge>}
            </div>
            <p className="lbl" style={{ margin: "4px 0 0" }}>
              Review time-boxed wall-crossings, inspect original vs. redacted releases with full
              provenance lineage, and verify WORM audit exports.
            </p>
          </div>
        </header>

        {failed.length > 0 && (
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
            <span>
              Could not load {failed.join(", ")}. Requests may be waiting that you can&apos;t see here.
            </span>
            <Button size="sm" variant="outline" onClick={() => void load()}>
              <RefreshCw size={12} /> Retry
            </Button>
          </div>
        )}

        {/* KPI strip */}
        <div className="kpi-grid-3">
          <div className="kpi-card">
            <span className="lbl">Pending wall-crossings</span>
            <strong className="kpi-num">{loaded.crossings ? pendingCrossings : "?"}</strong>
            <span className="lbl">{loaded.crossings ? `${crossings.length} total records` : "Not loaded"}</span>
          </div>
          <div className="kpi-card">
            <span className="lbl">Pending redacted releases</span>
            <strong className="kpi-num">{loaded.releases ? pendingReleases : "?"}</strong>
            <span className="lbl">{loaded.releases ? `${releases.length} total requests` : "Not loaded"}</span>
          </div>
          <div className="kpi-card">
            <span className="lbl">WORM audit batches</span>
            <strong className="kpi-num">{loaded.exports ? exportsList.length : "?"}</strong>
            <span className="lbl">SHA-256 hash-chained</span>
          </div>
        </div>

        {/* Tabs & status filter */}
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            gap: 10,
            flexWrap: "wrap",
            marginBottom: 14,
          }}
        >
          <div className="tab-strip">
            <button
              type="button"
              className={cn(tab === "crossings" && "on")}
              onClick={() => setTab("crossings")}
            >
              Wall-crossings ({loaded.crossings ? crossings.length : "?"})
            </button>
            <button
              type="button"
              className={cn(tab === "releases" && "on")}
              onClick={() => setTab("releases")}
            >
              Redacted releases ({loaded.releases ? releases.length : "?"})
            </button>
            {isCompliance && (
              <>
                <button
                  type="button"
                  className={cn(tab === "audit" && "on")}
                  onClick={() => setTab("audit")}
                >
                  WORM audit ({loaded.exports ? exportsList.length : "?"})
                </button>
                <button
                  type="button"
                  className={cn(tab === "explorer" && "on")}
                  onClick={() => setTab("explorer")}
                >
                  Investigation explorer
                </button>
                <button
                  type="button"
                  className={cn(tab === "walls" && "on")}
                  onClick={() => setTab("walls")}
                >
                  Ethical walls ({loaded.walls ? walls.length : "?"})
                </button>
              </>
            )}
          </div>

          {(tab === "crossings" || tab === "releases") && (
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
          )}
        </div>

        {tab === "crossings" && (
          <div className="inbox-stack">
            {!loaded.crossings ? (
              <div className="lbl">{failed.length > 0 ? "Not loaded." : "Loading…"}</div>
            ) : visibleCrossings.length === 0 ? (
              <div className="empty-card">
                <ShieldAlert size={22} className="text-muted-foreground" />
                <strong>No wall-crossing requests</strong>
              </div>
            ) : (
              visibleCrossings.map((wc) => (
                <div key={wc.crossing_id} className="inbox-card">
                  <div className="inbox-card-head">
                    <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                      <strong>{wc.principal_name || wc.principal_id}</strong>
                      <span className="lbl">→ {wc.space_name || wc.space_id}</span>
                      <Badge
                        variant={
                          wc.status === "approved"
                            ? "success"
                            : wc.status === "pending"
                              ? "warning"
                              : "destructive"
                        }
                      >
                        {wc.status}
                      </Badge>
                      <Badge variant="outline">{wc.duration_hours}h</Badge>
                    </div>
                    <span className="lbl">{dateTime(wc.created_at)}</span>
                  </div>
                  <p style={{ margin: "6px 0", fontSize: 13 }}>{wc.purpose}</p>
                  <div className="lbl">
                    Requested by {wc.requester_name || wc.requested_by}
                    {wc.expires_at ? ` · Expires ${dateTime(wc.expires_at)}` : ""}
                  </div>
                  {isCompliance && (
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
                        <Button
                          size="sm"
                          variant="destructive"
                          onClick={() => void revokeCrossing(wc.crossing_id)}
                        >
                          Revoke access
                        </Button>
                      )}
                    </div>
                  )}
                </div>
              ))
            )}
          </div>
        )}

        {tab === "releases" && (
          <div className="inbox-stack">
            {!loaded.releases ? (
              <div className="lbl">{failed.length > 0 ? "Not loaded." : "Loading…"}</div>
            ) : visibleReleases.length === 0 ? (
              <div className="empty-card">
                <Shield size={22} className="text-muted-foreground" />
                <strong>No redacted release requests</strong>
              </div>
            ) : (
              visibleReleases.map((r) => (
                <div key={r.release_id} className="inbox-card">
                  <div className="inbox-card-head">
                    <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                      <strong>
                        {r.source_space_name || r.source_space_id} →{" "}
                        {r.target_space_name || r.target_space_id}
                      </strong>
                      <Badge
                        variant={
                          r.status === "approved"
                            ? "success"
                            : r.status === "pending"
                              ? "warning"
                              : "destructive"
                        }
                      >
                        {r.status}
                      </Badge>
                    </div>
                    <span className="lbl">{dateTime(r.created_at)}</span>
                  </div>

                  <div className="lbl" style={{ marginTop: 4 }}>
                    Requested by {r.requester_name || r.requested_by} · Justification:{" "}
                    <b>{r.justification}</b>
                  </div>

                  <div className="release-compare">
                    {r.original_text && (
                      <div className="release-pane">
                        <div className="lbl" style={{ fontWeight: 600, marginBottom: 4 }}>
                          Original (restricted)
                        </div>
                        <div style={{ fontSize: 12.5, whiteSpace: "pre-wrap" }}>
                          {r.original_text}
                        </div>
                      </div>
                    )}
                    <div className="release-pane">
                      <div className="lbl" style={{ fontWeight: 600, marginBottom: 4 }}>
                        Proposed redacted release
                      </div>
                      <div style={{ fontSize: 12.5, whiteSpace: "pre-wrap" }}>
                        {r.redacted_text}
                      </div>
                    </div>
                  </div>

                  <SendCheckPanel
                    kind="release"
                    subjectId={r.release_id}
                    spaceId={r.source_space_id}
                    isPending={r.status === "pending"}
                    onBlockingChange={(blocked) =>
                      setBlockedReleases((prev) =>
                        prev[r.release_id] === blocked
                          ? prev
                          : { ...prev, [r.release_id]: blocked },
                      )
                    }
                  />

                  <div className="inbox-card-actions">
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => setLineageMsgId(r.source_message_id)}
                    >
                      <GitFork size={12} /> Inspect lineage
                    </Button>
                    {isCompliance && r.status === "pending" && (
                      <>
                        <Button
                          size="sm"
                          variant="accent"
                          disabled={Boolean(blockedReleases[r.release_id])}
                          title={
                            blockedReleases[r.release_id]
                              ? "Must pass source check before releasing"
                              : undefined
                          }
                          onClick={() => void decideRelease(r.release_id, true)}
                        >
                          <Check size={12} /> Approve &amp; release
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => void decideRelease(r.release_id, false)}
                        >
                          <X size={12} /> Deny
                        </Button>
                      </>
                    )}
                  </div>
                </div>
              ))
            )}
          </div>
        )}

        {tab === "audit" && isCompliance && (
          <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              <Button variant="accent" disabled={busyAudit} onClick={() => void exportNow()}>
                <Archive size={14} /> Export WORM batch now
              </Button>
              <Button variant="outline" disabled={busyAudit} onClick={() => void verifyChain()}>
                <CheckCircle2 size={14} /> Verify hash chain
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
                    Hash: <code>{ex.bundle_hash.slice(0, 24)}…</code> · URI:{" "}
                    <code>{ex.s3_uri}</code>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {tab === "explorer" && isCompliance && (
          <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 8 }}>
              <div className="tab-strip">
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
                  <KeyRound size={12} style={{ marginRight: 4 }} />
                  Token mints ({mintSummary.allowed} ok / {mintSummary.denied} denied)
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

            {explorerSub === "events" && (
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
                    style={{ minWidth: 200 }}
                    value={evQuery}
                    onChange={(e) => setEvQuery(e.target.value)}
                    placeholder="Filter by record, task, or space…"
                  />
                  <Button size="sm" type="submit" variant="accent" disabled={explorerBusy}>
                    <Search size={12} /> Search
                  </Button>
                </form>

                <div className="lbl">
                  Zero-god-mode invariant active: personal and private room message bodies are automatically
                  redacted unless formally released.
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
            )}

            {explorerSub === "mints" && (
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
                            <Badge variant={m.decision === "allowed" ? "success" : "destructive"}>
                              {m.decision}
                            </Badge>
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
            )}

            {explorerSub === "entitlements" && (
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
            )}
          </div>
        )}

        {tab === "walls" && isCompliance && (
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
                  style={{ flex: 1, minWidth: 180 }}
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
                    {w.description && (
                      <div style={{ fontSize: 13, marginTop: 6 }}>{w.description}</div>
                    )}
                    <div className="lbl" style={{ marginTop: 4 }}>
                      Added by {w.created_by} · {dateTime(w.created_at)}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {lineageMsgId && (
        <LineageModal
          messageId={lineageMsgId}
          onClose={() => setLineageMsgId(null)}
        />
      )}
    </div>
  );
}
