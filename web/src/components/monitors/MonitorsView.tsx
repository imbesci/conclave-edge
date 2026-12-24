import {
  AlertTriangle,
  ArrowLeft,
  Bell,
  BellOff,
  CheckCircle2,
  Clock,
  ExternalLink,
  Loader2,
  Pause,
  Pencil,
  Play,
  Plus,
  Radar,
  RefreshCw,
  Share2,
  Sparkles,
  Trash2,
  Users,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";

import { ApiError } from "@/lib/api";
import { defaultSpaceId as pickDefaultSpace } from "@/lib/defaultSpace";
import type { FeatureViewProps } from "@/lib/features";
import {
  changeSourceLabel,
  formatChecksEstimate,
  formatDateTime,
  formatShortTime,
  invalidateSpaceMonitors,
  monitorsApi,
  stateLabel,
  triggerLabel,
  type MonitorAction,
  type MonitorDetail,
  type MonitorReading,
  type MonitorState,
  type MonitorSummary,
} from "@/lib/monitors";
import { cn } from "@/lib/utils";
import { Badge, Button, Input } from "../ui/primitives";
import { closeEvidencePanel, EvidenceLink } from "../viewers/EvidenceViewer";
import { MonitorChart } from "./MonitorChart";
import { MonitorFormModal } from "./MonitorFormModal";

import "./monitors.css";

function stateBadgeVariant(state: MonitorState): "success" | "secondary" | "warning" | "accent" {
  switch (state) {
    case "watching":
      return "success";
    case "paused":
      return "secondary";
    case "attention":
      return "warning";
    case "confirm":
      return "accent";
  }
}

function checkStatusVariant(status: string): "success" | "warning" | "destructive" | "accent" | "secondary" {
  switch (status) {
    case "ok":
      return "success";
    case "attention":
      return "warning";
    case "failed":
      return "destructive";
    case "running":
      return "accent";
    default:
      return "secondary";
  }
}

function checkStatusText(status: string): string {
  switch (status) {
    case "ok":
      return "Checked";
    case "attention":
      return "Needs attention";
    case "failed":
      return "Failed";
    case "running":
      return "Checking…";
    default:
      return status;
  }
}

/* ============================================================================
   Detail View (/monitors/:monitorId)
   ============================================================================ */
function MonitorDetailPage({
  monitorId,
  me,
  spaces,
  navigate,
}: FeatureViewProps & { monitorId: string }) {
  const [detail, setDetail] = useState<MonitorDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [missing, setMissing] = useState(false);
  const [error, setError] = useState("");
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [editOpen, setEditOpen] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [focusedCell, setFocusedCell] = useState<string | null>(null);

  const load = useCallback(
    async (silent = false) => {
      if (!silent) {
        setLoading(true);
        setError("");
        setMissing(false);
      }
      try {
        const d = await monitorsApi.get(monitorId);
        setDetail(d);
        setMissing(false);
        setError("");
      } catch (err) {
        if (err instanceof ApiError && err.status === 404) {
          setMissing(true);
          setDetail(null);
        } else {
          setError((err as Error).message || "Could not load this monitor.");
        }
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [monitorId],
  );

  useEffect(() => {
    void load(false);
  }, [load]);

  // Poll quietly while a check is actively running
  useEffect(() => {
    if (!detail?.checking) return;
    const t = window.setInterval(() => void load(true), 3000);
    return () => window.clearInterval(t);
  }, [detail?.checking, load]);

  const runAction = async (action: MonitorAction, successMsg: string) => {
    if (!detail) return;
    setBusyAction(action);
    try {
      await monitorsApi.act(detail.monitor_id, action);
      invalidateSpaceMonitors(detail.space_id);
      toast.success(successMsg);
      await load(true);
    } catch (err) {
      toast.error((err as Error).message || "Action failed.");
    } finally {
      setBusyAction(null);
    }
  };

  const handleDelete = async () => {
    if (!detail) return;
    setBusyAction("delete");
    try {
      await monitorsApi.remove(detail.monitor_id);
      invalidateSpaceMonitors(detail.space_id);
      toast.success("Monitor deleted");
      navigate({ view: "monitors" });
    } catch (err) {
      toast.error((err as Error).message || "Could not delete monitor.");
      setBusyAction(null);
    }
  };

  const latestByCell = useMemo(() => {
    const map = new Map<string, MonitorReading>();
    for (const r of detail?.latest ?? []) {
      map.set(`${r.subject}|${r.figure}`, r);
    }
    return map;
  }, [detail?.latest]);

  const historyByCell = useMemo(() => {
    const map = new Map<string, MonitorDetail["history"][number]>();
    for (const h of detail?.history ?? []) {
      map.set(`${h.subject}|${h.figure}`, h);
    }
    return map;
  }, [detail?.history]);

  const conditionTextById = useMemo(() => {
    const map = new Map<string, string>();
    for (const c of detail?.conditions ?? []) {
      map.set(c.id, c.text);
    }
    return map;
  }, [detail?.conditions]);

  useEffect(() => {
    if (editOpen || confirmDelete) closeEvidencePanel();
  }, [editOpen, confirmDelete]);

  if (loading) {
    return (
      <div className="page-view">
        <div className="page-inner">
          <div className="lbl" style={{ display: "flex", alignItems: "center", gap: 8, padding: "24px 0" }}>
            <Loader2 size={15} className="animate-spin" /> Loading monitor…
          </div>
        </div>
      </div>
    );
  }

  if (missing) {
    return (
      <div className="page-view">
        <div className="page-inner">
          <div className="mon-empty">
            <Radar size={28} color="var(--muted-text)" style={{ margin: "0 auto" }} />
            <h2>This monitor isn&apos;t available</h2>
            <p>
              It may have been deleted, or you no longer have access to the space or material it was created from.
            </p>
            <Button variant="outline" onClick={() => navigate({ view: "monitors" })}>
              <ArrowLeft size={14} /> Back to monitors
            </Button>
          </div>
        </div>
      </div>
    );
  }

  if (error || !detail) {
    return (
      <div className="page-view">
        <div className="page-inner">
          <div className="mon-breadcrumb">
            <Button size="sm" variant="ghost" onClick={() => navigate({ view: "monitors" })}>
              <ArrowLeft size={14} /> Monitors
            </Button>
          </div>
          <div className="alert-box" role="alert" style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, flexWrap: "wrap" }}>
            <span>{error || "Could not load this monitor."}</span>
            <Button size="sm" variant="outline" onClick={() => void load(false)}>
              Retry
            </Button>
          </div>
        </div>
      </div>
    );
  }

  const isWatchlist = detail.subjects.length > 1;
  const isCreator = detail.created_by === me.principal_id;
  const isFollowing = detail.tell_people.some((p) => p.id === me.principal_id);
  const canTakeOver =
    detail.state === "paused" &&
    !detail.can_edit &&
    detail.state_reason.toLowerCase().includes("take it over");
  const canCheckNow =
    (detail.state === "watching" || detail.state === "attention") &&
    detail.figures.length > 0 &&
    !detail.checking &&
    !detail.at_daily_limit;

  const focusChart = (cellKey: string) => {
    setFocusedCell(cellKey);
    const el = document.getElementById(`mon-cell-${cellKey}`);
    el?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  };

  return (
    <div className="page-view">
      <div className="page-inner">
        <div className="mon-breadcrumb">
          <Button size="sm" variant="ghost" onClick={() => navigate({ view: "monitors" })}>
            <ArrowLeft size={14} /> All monitors
          </Button>
          <span className="lbl">/</span>
          <Button
            size="sm"
            variant="ghost"
            className="max-w-full min-w-0"
            title={detail.space_name}
            onClick={() => navigate({ view: "space", spaceId: detail.space_id })}
          >
            <span className="truncate">{detail.space_name}</span>
            <ExternalLink size={12} className="shrink-0" />
          </Button>
          <Button
            size="sm"
            variant="ghost"
            style={{ marginLeft: "auto" }}
            aria-label="Refresh monitor"
            onClick={() => void load(true)}
          >
            <RefreshCw size={13} className={cn(detail.checking && "animate-spin")} />
            Refresh
          </Button>
        </div>

        {/* Header & actions */}
        <div className="mon-detail-head">
          <div style={{ minWidth: 0, flex: "1 1 220px", maxWidth: "100%" }}>
            <h1 className="mon-detail-title">{detail.name}</h1>
            <div className="mon-card-badges" style={{ marginTop: 6 }}>
              <Badge variant={stateBadgeVariant(detail.state)}>{stateLabel(detail.state)}</Badge>
              {isWatchlist && <Badge variant="outline">Watchlist ({detail.subjects.length})</Badge>}
              {detail.breaches > 0 && (
                <Badge variant="destructive">
                  {detail.breaches} {detail.breaches === 1 ? "breach" : "breaches"}
                </Badge>
              )}
              {detail.checking && (
                <Badge variant="accent">
                  <Loader2 size={11} className="animate-spin" /> Checking now
                </Badge>
              )}
              <span className="lbl">{formatChecksEstimate(detail.checks_per_month, detail.on_changes)}</span>
            </div>
          </div>

          <div className="mon-action-bar">
            {detail.state === "confirm" && isCreator && (
              <Button
                size="sm"
                variant="accent"
                disabled={busyAction !== null}
                onClick={() => void runAction("confirm", "Monitor started")}
              >
                <Play size={13} /> Start monitor
              </Button>
            )}

            {detail.can_edit && detail.figures.length > 0 && detail.state !== "confirm" && detail.state !== "paused" && (
              <Button
                size="sm"
                variant="outline"
                disabled={!canCheckNow || busyAction !== null}
                title={
                  detail.at_daily_limit
                    ? `Daily limit of ${detail.daily_limit} checks reached`
                    : detail.checking
                      ? "A check is already running"
                      : "Run a check right now"
                }
                onClick={() => void runAction("check", "Check started")}
              >
                {busyAction === "check" ? <Loader2 size={13} className="animate-spin" /> : <RefreshCw size={13} />}
                Check now
              </Button>
            )}

            {detail.can_edit && (detail.state === "watching" || detail.state === "attention") && (
              <Button
                size="sm"
                variant="outline"
                disabled={busyAction !== null}
                onClick={() => void runAction("pause", "Monitor paused")}
              >
                <Pause size={13} /> Pause
              </Button>
            )}

            {(detail.can_edit || canTakeOver) && detail.state === "paused" && (
              <Button
                size="sm"
                variant="accent"
                disabled={busyAction !== null}
                onClick={() => void runAction("resume", "Monitor resumed")}
              >
                <Play size={13} /> {canTakeOver ? "Take over & resume" : "Resume"}
              </Button>
            )}

            {detail.tell === "people" && (
              <Button
                size="sm"
                variant="outline"
                disabled={busyAction !== null}
                onClick={() =>
                  void runAction(
                    isFollowing ? "unfollow" : "follow",
                    isFollowing ? "You will no longer be notified" : "You will now be notified",
                  )
                }
              >
                {isFollowing ? <BellOff size={13} /> : <Bell size={13} />}
                {isFollowing ? "Mute alerts" : "Notify me"}
              </Button>
            )}

            {detail.can_edit && (
              <>
                <Button size="sm" variant="outline" onClick={() => setEditOpen(true)}>
                  <Pencil size={13} /> Edit
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  aria-label="Delete monitor"
                  onClick={() => setConfirmDelete(true)}
                >
                  <Trash2 size={13} /> Delete
                </Button>
              </>
            )}
          </div>
        </div>

        {/* Status banners */}
        {detail.state === "confirm" && (
          <div className="mon-banner info" role="status">
            <span>
              This monitor was drafted during a conversation and hasn&apos;t started checking yet.
              {isCreator
                ? " Review its rules below and press Start monitor when you're ready."
                : ` Only ${detail.created_by_name} can start it.`}
            </span>
            {isCreator && (
              <Button
                size="sm"
                variant="accent"
                disabled={busyAction !== null}
                onClick={() => void runAction("confirm", "Monitor started")}
              >
                <Play size={13} /> Start monitor
              </Button>
            )}
          </div>
        )}

        {detail.state === "attention" && detail.state_reason && (
          <div className="mon-banner warn" role="alert">
            <span style={{ display: "flex", alignItems: "center", gap: 8 }}>
              <AlertTriangle size={15} className="shrink-0" />
              <span>{detail.state_reason}</span>
            </span>
            {detail.can_edit && (
              <Button size="sm" variant="outline" onClick={() => setEditOpen(true)}>
                Adjust monitor
              </Button>
            )}
          </div>
        )}

        {detail.state === "paused" && detail.state_reason && (
          <div className="mon-banner warn" role="status">
            <span>{detail.state_reason}</span>
            {(detail.can_edit || canTakeOver) && (
              <Button
                size="sm"
                variant="accent"
                disabled={busyAction !== null}
                onClick={() => void runAction("resume", "Monitor resumed")}
              >
                {canTakeOver ? "Take over & resume" : "Resume"}
              </Button>
            )}
          </div>
        )}

        {!detail.seen_by_everyone && detail.space_kind === "private" && detail.can_edit && (
          <div className="mon-banner info">
            <span>
              People who joined this private room later can&apos;t see this monitor yet. Sharing it lets them follow future checks while keeping older readings private.
            </span>
            <Button
              size="sm"
              variant="outline"
              disabled={busyAction !== null}
              onClick={() => void runAction("share", "Monitor shared with newer room members")}
            >
              <Share2 size={13} /> Share with newer members
            </Button>
          </div>
        )}

        {detail.at_daily_limit && detail.state !== "paused" && (
          <div className="mon-banner warn">
            <span>
              This monitor reached its daily limit of {detail.daily_limit} checks. Raise the limit in Edit if you need another check today.
            </span>
          </div>
        )}

        {/* Watchlist matrix table (multi-subject monitors) */}
        {isWatchlist && detail.figures.length > 0 && (
          <section className="mon-section" aria-label="Watchlist table">
            <div className="mon-section-head">
              <h2 className="mon-section-title">Watchlist overview</h2>
              <span className="lbl">
                {detail.subjects.length} subjects &middot; {detail.figures.length}{" "}
                {detail.figures.length === 1 ? "figure" : "figures"}
              </span>
            </div>
            <div className="mon-matrix-wrap">
              <table className="mon-matrix">
                <thead>
                  <tr>
                    <th>Subject</th>
                    {detail.figures.map((f) => (
                      <th key={f.id}>
                        <div>{f.name}</div>
                        {f.note && (
                          <div style={{ fontWeight: 400, fontSize: 11, color: "var(--muted-text)" }}>{f.note}</div>
                        )}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {detail.subjects.map((s) => (
                    <tr key={s.id}>
                      <td className="mon-matrix-subject">{s.name}</td>
                      {detail.figures.map((f) => {
                        const cellKey = `${s.id}|${f.id}`;
                        const r = latestByCell.get(cellKey);
                        const breached = Boolean(r && r.breached.length > 0);
                        return (
                          <td
                            key={f.id}
                            className={cn(breached && "is-breach")}
                            style={{ cursor: "pointer" }}
                            onClick={() => focusChart(cellKey)}
                          >
                            {r && r.status === "value" ? (
                              <>
                                <div className="mon-matrix-val">{r.shown}</div>
                                <div className="mon-matrix-sub">
                                  {r.as_of_text || formatShortTime(r.checked_at)}
                                </div>
                                {breached && (
                                  <div style={{ marginTop: 4 }}>
                                    <Badge variant="destructive">Breached</Badge>
                                  </div>
                                )}
                                {r.newer_problem && (
                                  <div className="mon-matrix-sub" style={{ color: "var(--warn-ink)" }}>
                                    Latest check unconfirmed
                                  </div>
                                )}
                                {r.evidence && (
                                  <div style={{ marginTop: 5 }}>
                                    <EvidenceLink evidence={r.evidence} context={{ spaceId: detail.space_id }} />
                                  </div>
                                )}
                              </>
                            ) : r ? (
                              <>
                                <div className="lbl">Not available</div>
                                {r.problem && <div className="mon-matrix-sub">{r.problem}</div>}
                              </>
                            ) : (
                              <span className="lbl">{detail.checking ? "Checking…" : "Waiting for first check"}</span>
                            )}
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        )}

        {/* Per-figure cards with trend charts & limit lines */}
        {detail.figures.length > 0 && (
          <div className="mon-figures-grid">
            {detail.subjects.flatMap((s) =>
              detail.figures.map((f) => {
                const cellKey = `${s.id}|${f.id}`;
                const r = latestByCell.get(cellKey);
                const hist = historyByCell.get(cellKey);
                const breached = Boolean(r && r.breached.length > 0);
                return (
                  <article
                    key={cellKey}
                    id={`mon-cell-${cellKey}`}
                    className={cn(
                      "mon-fig-card",
                      breached && "is-breach",
                      focusedCell === cellKey && "is-focused",
                    )}
                  >
                    <div className="mon-fig-top">
                      <div style={{ minWidth: 0 }}>
                        <div className="mon-fig-subject">{s.name}</div>
                        <div className="mon-fig-name">{f.name}</div>
                        {f.note && <div className="lbl" style={{ marginTop: 2 }}>{f.note}</div>}
                      </div>
                      <div className="mon-fig-big">
                        {r && r.status === "value" ? r.shown : "—"}
                      </div>
                    </div>

                    {breached && r && (
                      <div className="mon-card-badges" style={{ marginTop: 8 }}>
                        {r.breached.map((cid) => (
                          <Badge key={cid} variant="destructive">
                            {conditionTextById.get(cid) ?? "Condition breached"}
                          </Badge>
                        ))}
                      </div>
                    )}

                    <div className="mon-fig-meta">
                      <span>
                        {r && r.status === "value"
                          ? r.as_of_text
                            ? `As of ${r.as_of_text} · checked ${formatShortTime(r.checked_at)}`
                            : `Checked ${formatShortTime(r.checked_at)}`
                          : detail.checking
                            ? "Looking up current figure…"
                            : "No confirmed reading yet"}
                      </span>
                      {r?.evidence && (
                        <EvidenceLink evidence={r.evidence} context={{ spaceId: detail.space_id }} />
                      )}
                    </div>

                    {r && r.status !== "value" && r.problem && (
                      <div className="mon-card-reason">{r.problem}</div>
                    )}
                    {r?.newer_problem && (
                      <div className="mon-card-reason">
                        Newer check ({formatShortTime(r.tried_at)}): {r.newer_problem}
                      </div>
                    )}

                    {hist && <MonitorChart series={hist} currency={r?.currency ?? null} />}
                  </article>
                );
              }),
            )}
          </div>
        )}

        {/* Rules, triggers & recipients */}
        <section className="mon-section">
          <div className="mon-section-head">
            <h2 className="mon-section-title">Rules, schedule & recipients</h2>
            {detail.can_edit && (
              <Button size="sm" variant="ghost" onClick={() => setEditOpen(true)}>
                <Users size={13} /> Change who is told
              </Button>
            )}
          </div>
          <ul className="mon-rule-list">
            {detail.conditions.map((c) => (
              <li key={c.id} className="mon-rule-item">
                {c.text}
              </li>
            ))}
          </ul>
          <div className="mon-kv-grid">
            <div className="mon-kv">
              <div className="mon-kv-k">Schedule</div>
              <div className="mon-kv-v">
                {detail.schedule_text || "Only on changes"}
                {detail.schedule.timezone && detail.schedule_text ? ` (${detail.schedule.timezone})` : ""}
              </div>
            </div>
            <div className="mon-kv">
              <div className="mon-kv-k">Also checks on changes</div>
              <div className="mon-kv-v">
                {detail.on_changes.length > 0
                  ? detail.on_changes.map(changeSourceLabel).join(", ")
                  : "None"}
              </div>
            </div>
            <div className="mon-kv">
              <div className="mon-kv-k">Next check</div>
              <div className="mon-kv-v">
                {detail.next_check_at ? formatDateTime(detail.next_check_at) : "—"}
              </div>
            </div>
            <div className="mon-kv">
              <div className="mon-kv-k">Who is told</div>
              <div className="mon-kv-v">
                {detail.tell === "everyone"
                  ? `Everyone in ${detail.space_name}`
                  : detail.tell_people.map((p) => p.name).join(", ") || detail.created_by_name}
                {detail.post_in_room ? " · also posts in room" : ""}
              </div>
            </div>
          </div>
        </section>

        {/* Past alerts & Check history side-by-side */}
        <div className="mon-two-col">
          <section className="mon-section">
            <div className="mon-section-head">
              <h2 className="mon-section-title">Past alerts</h2>
              <span className="lbl">{detail.alerts.length}</span>
            </div>
            {detail.alerts.length === 0 ? (
              <p className="lbl" style={{ margin: 0 }}>
                No alerts have fired yet. Alerts are recorded once when a condition becomes true.
              </p>
            ) : (
              <ul className="mon-feed-list">
                {detail.alerts.map((a) => (
                  <li key={a.alert_id} className="mon-alert-row">
                    <div className="mon-alert-row-top">
                      <span className="mon-alert-summary">{a.summary}</span>
                      <span className="lbl" style={{ flexShrink: 0 }}>
                        {formatDateTime(a.created_at)}
                      </span>
                    </div>
                    {a.evidence && (
                      <div style={{ marginTop: 6 }}>
                        <EvidenceLink evidence={a.evidence} context={{ spaceId: detail.space_id }} />
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="mon-section">
            <div className="mon-section-head">
              <h2 className="mon-section-title">Recent checks</h2>
              <span className="lbl">Limit {detail.daily_limit}/day</span>
            </div>
            {detail.checks.length === 0 ? (
              <p className="lbl" style={{ margin: 0 }}>
                No checks have run yet.
              </p>
            ) : (
              <ul className="mon-feed-list">
                {detail.checks.map((c) => (
                  <li key={c.check_id} className="mon-check-row">
                    <div className="mon-check-row-top">
                      <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                        <Badge variant={checkStatusVariant(c.status)}>{checkStatusText(c.status)}</Badge>
                        <span style={{ fontSize: 12.5, color: "var(--muted-text)" }}>
                          {triggerLabel(c.trigger)}
                        </span>
                      </div>
                      <span className="lbl">{formatDateTime(c.created_at)}</span>
                    </div>
                    {c.problem && <div className="mon-check-problem">{c.problem}</div>}
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>

        {/* Edit modal */}
        <MonitorFormModal
          open={editOpen}
          mode="edit"
          me={me.principal_id}
          spaces={spaces}
          fixedSpaceId={detail.space_id}
          existing={detail}
          onClose={() => setEditOpen(false)}
          onSaved={() => {
            setEditOpen(false);
            toast.success("Monitor updated");
            void load(true);
          }}
        />

        {/* Delete confirmation dialog */}
        {confirmDelete && (
          <div
            className="overlay"
            style={{ zIndex: 100 }}
            role="dialog"
            aria-modal="true"
            aria-label="Delete monitor"
            onClick={(e) => {
              if (e.target === e.currentTarget) setConfirmDelete(false);
            }}
          >
            <div className="mon-modal" style={{ width: "min(440px, 100%)" }}>
              <div className="mon-modal-head">
                <h2>Delete monitor?</h2>
              </div>
              <div className="mon-modal-body">
                <p style={{ margin: 0, fontSize: 13.5, color: "var(--text)" }}>
                  Delete <strong>{detail.name}</strong>? Its check schedule, readings, and alert history will be permanently removed.
                </p>
              </div>
              <div className="mon-modal-foot" style={{ justifyContent: "flex-end" }}>
                <Button variant="ghost" onClick={() => setConfirmDelete(false)} disabled={busyAction === "delete"}>
                  Cancel
                </Button>
                <Button
                  variant="destructive"
                  disabled={busyAction === "delete"}
                  onClick={() => void handleDelete()}
                >
                  {busyAction === "delete" && <Loader2 size={13} className="animate-spin" />}
                  Delete monitor
                </Button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

/* ============================================================================
   List View (/monitors)
   ============================================================================ */
type FilterTab = "all" | "attention" | "watching" | "paused";

export function MonitorsView(props: FeatureViewProps & { monitorId?: string }) {
  if (props.monitorId) {
    return <MonitorDetailPage {...props} monitorId={props.monitorId} />;
  }
  return <MonitorListPage {...props} />;
}

function MonitorListPage({ me, spaces, navigate }: FeatureViewProps) {
  const memberSpaces = useMemo(
    () => spaces.filter((s) => s.member && !s.archived_at),
    [spaces],
  );
  const [monitors, setMonitors] = useState<MonitorSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [tab, setTab] = useState<FilterTab>("all");
  const [spaceFilter, setSpaceFilter] = useState("");
  const [search, setSearch] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);

  // Quick-start bar & modal
  const [quickText, setQuickText] = useState("");
  const [quickSpace, setQuickSpace] = useState(() => pickDefaultSpace(memberSpaces));
  const [modalOpen, setModalOpen] = useState(false);
  const [modalAutoDraft, setModalAutoDraft] = useState(false);
  const [modalRequest, setModalRequest] = useState("");

  useEffect(() => {
    if (!quickSpace && memberSpaces[0]) setQuickSpace(pickDefaultSpace(memberSpaces));
  }, [memberSpaces, quickSpace]);

  const load = useCallback(async (silent = false) => {
    if (!silent) {
      setLoading(true);
      setError("");
    }
    try {
      const res = await monitorsApi.list(undefined, 200);
      setMonitors(res.monitors);
      setError("");
    } catch (err) {
      setError((err as Error).message || "Could not load monitors.");
    } finally {
      if (!silent) setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load(false);
  }, [load]);

  const counts = useMemo(() => {
    let attention = 0;
    let watching = 0;
    let paused = 0;
    for (const m of monitors) {
      if (m.state === "attention" || m.state === "confirm") attention += 1;
      else if (m.state === "watching") watching += 1;
      else if (m.state === "paused") paused += 1;
    }
    return { all: monitors.length, attention, watching, paused };
  }, [monitors]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return monitors.filter((m) => {
      if (tab === "attention" && m.state !== "attention" && m.state !== "confirm") return false;
      if (tab === "watching" && m.state !== "watching") return false;
      if (tab === "paused" && m.state !== "paused") return false;
      if (spaceFilter && m.space_id !== spaceFilter) return false;
      if (q) {
        const hay = [
          m.name,
          m.space_name,
          ...m.subjects.map((s) => s.name),
          ...m.figures.map((f) => f.name),
        ]
          .join(" ")
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [monitors, tab, spaceFilter, search]);

  const openBlankModal = () => {
    setModalRequest("");
    setModalAutoDraft(false);
    setModalOpen(true);
  };

  const handleQuickDraft = (e: React.FormEvent) => {
    e.preventDefault();
    setModalRequest(quickText.trim());
    setModalAutoDraft(Boolean(quickText.trim()));
    setModalOpen(true);
  };

  const quickConfirm = async (m: MonitorSummary) => {
    setBusyId(m.monitor_id);
    try {
      await monitorsApi.act(m.monitor_id, "confirm");
      invalidateSpaceMonitors(m.space_id);
      toast.success(`Started "${m.name}"`);
      await load(true);
    } catch (err) {
      toast.error((err as Error).message || "Could not start monitor.");
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="page-view">
      <div className="page-inner">
        <header className="page-head head">
          <div>
            <h1>Monitors</h1>
            <div className="mon-head-sub">
              Track figures, covenants, ratings, and new documents across your spaces.
            </div>
          </div>
          <Button variant="accent" onClick={openBlankModal} disabled={memberSpaces.length === 0}>
            <Plus size={14} /> New monitor
          </Button>
        </header>

        {/* Plain-language quick setup bar */}
        {memberSpaces.length > 0 && (
          <form className="mon-quick-box" onSubmit={handleQuickDraft}>
            <label className="mon-quick-label" htmlFor="mon-quick-prompt">
              Start from plain English
            </label>
            <div className="mon-quick-row">
              <Input
                id="mon-quick-prompt"
                className="mon-quick-input"
                value={quickText}
                onChange={(e) => setQuickText(e.target.value)}
                placeholder="Tell me if Northwind's headroom drops below 10%"
              />
              <select
                aria-label="Space for new monitor"
                className="mon-select"
                value={quickSpace}
                onChange={(e) => setQuickSpace(e.target.value)}
              >
                {memberSpaces.map((s) => (
                  <option key={s.space_id} value={s.space_id}>
                    {s.name}
                  </option>
                ))}
              </select>
              <Button type="submit" variant="secondary" disabled={!quickText.trim()}>
                <Sparkles size={13} /> Suggest monitor
              </Button>
            </div>
          </form>
        )}

        {/* Filters */}
        <div className="mon-filters">
          <div className="mon-tabs" role="tablist" aria-label="Filter monitors by state">
            {(
              [
                ["all", "All", counts.all],
                ["attention", "Needs action", counts.attention],
                ["watching", "Watching", counts.watching],
                ["paused", "Paused", counts.paused],
              ] as const
            ).map(([key, label, count]) => (
              <button
                key={key}
                type="button"
                role="tab"
                aria-selected={tab === key}
                className={cn("mon-tab", tab === key && "is-active")}
                onClick={() => setTab(key)}
              >
                <span>{label}</span>
                <span className="mon-tab-count">{count}</span>
              </button>
            ))}
          </div>

          <div className="mon-filter-right">
            <select
              aria-label="Filter by space"
              className="mon-select"
              value={spaceFilter}
              onChange={(e) => setSpaceFilter(e.target.value)}
            >
              <option value="">All spaces</option>
              {memberSpaces.map((s) => (
                <option key={s.space_id} value={s.space_id}>
                  {s.name}
                </option>
              ))}
            </select>
            <Input
              aria-label="Search monitors"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Filter by name or subject…"
              style={{ width: "min(200px, 100%)", minWidth: 0 }}
            />
          </div>
        </div>

        {/* Loading / error / empty / list */}
        {loading ? (
          <div className="lbl" style={{ display: "flex", alignItems: "center", gap: 8, padding: "24px 0" }}>
            <Loader2 size={15} className="animate-spin" /> Loading monitors…
          </div>
        ) : error ? (
          <div className="alert-box" role="alert" style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10 }}>
            <span>{error}</span>
            <Button size="sm" variant="outline" onClick={() => void load(false)}>
              Retry
            </Button>
          </div>
        ) : filtered.length === 0 ? (
          <div className="mon-empty">
            <Radar size={28} color="var(--muted-text)" style={{ margin: "0 auto" }} />
            <h2>{monitors.length === 0 ? "No monitors yet" : "No monitors match these filters"}</h2>
            <p>
              {monitors.length === 0
                ? "Watch a covenant, leverage ratio, credit rating, or issuer watchlist across any of your spaces. You can also ask in a chat or click Monitor this on any answer."
                : "Try clearing the search or switching tabs."}
            </p>
            {monitors.length === 0 && memberSpaces.length > 0 && (
              <Button variant="accent" onClick={openBlankModal}>
                <Plus size={14} /> Set up your first monitor
              </Button>
            )}
          </div>
        ) : (
          <div className="mon-list">
            {filtered.map((m) => {
              const subjectNames = new Map(m.subjects.map((s) => [s.id, s.name]));
              const figureNames = new Map(m.figures.map((f) => [f.id, f.name]));
              const isWatchlist = m.subjects.length > 1;
              const valueCells = m.latest.filter((r) => r.status === "value");
              return (
                <article
                  key={m.monitor_id}
                  className={cn(
                    "mon-card",
                    m.breaches > 0 && "has-breach",
                    m.breaches === 0 && m.state === "attention" && "is-attention",
                    m.state === "confirm" && "is-confirm",
                  )}
                >
                  <div className="mon-card-top">
                    <div style={{ minWidth: 0, flex: "1 1 200px", maxWidth: "100%" }}>
                      <button
                        type="button"
                        className="mon-card-title-btn"
                        onClick={() => navigate({ view: "monitors", monitorId: m.monitor_id })}
                      >
                        {m.name}
                      </button>
                      <div className="mon-card-badges">
                        <Badge variant={stateBadgeVariant(m.state)}>{stateLabel(m.state)}</Badge>
                        <Badge variant="outline" className="max-w-full" title={m.space_name}>
                          <span className="truncate" style={{ maxWidth: "min(220px, 65vw)" }}>
                            {m.space_name}
                          </span>
                        </Badge>
                        {isWatchlist && <Badge variant="secondary">Watchlist · {m.subjects.length}</Badge>}
                        {m.breaches > 0 && (
                          <Badge variant="destructive">
                            {m.breaches} {m.breaches === 1 ? "breach" : "breaches"}
                          </Badge>
                        )}
                        {m.checking && (
                          <Badge variant="accent">
                            <Loader2 size={10} className="animate-spin" /> Checking
                          </Badge>
                        )}
                      </div>
                    </div>

                    <div className="mon-inline-row">
                      {m.state === "confirm" && m.created_by === me.principal_id && (
                        <Button
                          size="sm"
                          variant="accent"
                          disabled={busyId === m.monitor_id}
                          onClick={() => void quickConfirm(m)}
                        >
                          {busyId === m.monitor_id ? (
                            <Loader2 size={12} className="animate-spin" />
                          ) : (
                            <Play size={12} />
                          )}
                          Start
                        </Button>
                      )}
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => navigate({ view: "monitors", monitorId: m.monitor_id })}
                      >
                        Open
                      </Button>
                    </div>
                  </div>

                  {/* Latest values strip */}
                  {valueCells.length > 0 && (
                    <div className="mon-values-strip">
                      {valueCells.slice(0, 6).map((c) => {
                        const sub = subjectNames.get(c.subject) ?? "";
                        const fig = figureNames.get(c.figure) ?? "";
                        const label = isWatchlist ? `${sub} · ${fig}` : fig || sub;
                        return (
                          <span
                            key={`${c.subject}-${c.figure}`}
                            className={cn("mon-value-pill", c.breached.length > 0 && "is-breach")}
                          >
                            <span className="mon-value-pill-name">{label}</span>
                            <span className="mon-value-num">{c.shown}</span>
                          </span>
                        );
                      })}
                      {valueCells.length > 6 && (
                        <span className="lbl" style={{ alignSelf: "center" }}>
                          +{valueCells.length - 6} more
                        </span>
                      )}
                    </div>
                  )}

                  {m.state_reason && <div className="mon-card-reason">{m.state_reason}</div>}

                  {m.last_alert && (
                    <div className="mon-card-alert-line">
                      Latest alert ({formatShortTime(m.last_alert.created_at)}): {m.last_alert.summary}
                    </div>
                  )}

                  <div className="mon-card-meta">
                    <span style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
                      {m.last_check?.status === "ok" ? (
                        <CheckCircle2 size={12} color="var(--ok)" />
                      ) : m.last_check ? (
                        <AlertTriangle size={12} color="var(--warn-ink)" />
                      ) : (
                        <Clock size={12} />
                      )}
                      Last check: {m.last_check ? formatShortTime(m.last_check.created_at) : "Not yet"}
                    </span>
                    <span>Next check: {m.next_check_at ? formatShortTime(m.next_check_at) : "—"}</span>
                    <span>{formatChecksEstimate(m.checks_per_month, m.on_changes)}</span>
                  </div>
                </article>
              );
            })}
          </div>
        )}

        <MonitorFormModal
          open={modalOpen}
          mode="create"
          me={me.principal_id}
          spaces={spaces}
          initialSpaceId={quickSpace}
          initialRequest={modalRequest}
          autoDraft={modalAutoDraft}
          onClose={() => setModalOpen(false)}
          onSaved={(created) => {
            setModalOpen(false);
            setQuickText("");
            toast.success(`Monitor "${created.name}" created`);
            navigate({ view: "monitors", monitorId: created.monitor_id });
          }}
        />
      </div>
    </div>
  );
}
