import {
  AtSign,
  Bell,
  CheckCircle2,
  ExternalLink,
  GitCompare,
  GitFork,
  Inbox,
  ShieldCheck,
} from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";

import {
  api,
  getCachedInbox,
  getCacheEpoch,
  setCachedInbox,
  type InboxAlert,
  type InboxData,
} from "@/lib/api";
import { notificationsApi } from "@/lib/notifications";
import { cn, dateTime } from "@/lib/utils";
import { ApprovalCard } from "../space/Feed";
import { Badge, Button } from "../ui/primitives";
import { CitationDrawer, type CitationTarget } from "../viewers/CitationDrawer";
import { DiffDrawer, type DiffRequest } from "../viewers/DiffDrawer";
import { LineageModal } from "../viewers/LineageModal";

type InboxFilter = "all" | "approvals" | "alerts" | "finished" | "mentions";

type InboxViewProps = {
  focusApprovalId?: string;
  onOpenSpace: (spaceId: string) => void;
  onOpenTask: (taskId: string) => void;
  onApprovalsChanged?: () => void;
  onNotificationsChanged?: () => void;
};

/** How long the buttons rest after the list moved, so a click meant for one request can't land on another. */
const SETTLE_MS = 1000;

/** The fresh list in the order already on screen, with requests that are new to it at the end. */
export function keepOrder<T extends { approval_id: string }>(shown: T[], fresh: T[]): T[] {
  const byId = new Map(fresh.map((a) => [a.approval_id, a]));
  const kept = shown.flatMap((a) => byId.get(a.approval_id) ?? []);
  const known = new Set(shown.map((a) => a.approval_id));
  return [...kept, ...fresh.filter((a) => !known.has(a.approval_id))];
}

export function InboxView({
  focusApprovalId,
  onOpenSpace,
  onOpenTask,
  onApprovalsChanged,
  onNotificationsChanged,
}: InboxViewProps) {
  const [data, setData] = useState<InboxData | undefined>(() => getCachedInbox());
  const [loading, setLoading] = useState(!getCachedInbox());
  const [filter, setFilter] = useState<InboxFilter>("all");
  const [diffReq, setDiffReq] = useState<DiffRequest | null>(null);
  const [lineageId, setLineageId] = useState<string | null>(null);
  const [citation, setCitation] = useState<CitationTarget | null>(null);
  const [settledNotice, setSettledNotice] = useState<string | null>(null);

  const [loadFailed, setLoadFailed] = useState(false);
  const [newCount, setNewCount] = useState(0);
  const [settling, setSettling] = useState(false);
  const shownRef = useRef<InboxData | undefined>(data);
  const loadSeqRef = useRef(0);
  const busyRef = useRef(false);
  const settleTimerRef = useRef<number | undefined>(undefined);

  const load = useCallback(async () => {
    const ep = getCacheEpoch();
    const seq = ++loadSeqRef.current;
    busyRef.current = true;
    try {
      const d = await api.inbox();
      if (loadSeqRef.current !== seq) return;
      const before = shownRef.current;
      const next = before ? { ...d, approvals: keepOrder(before.approvals, d.approvals) } : d;
      const ids = (list: InboxData) => list.approvals.map((a) => a.approval_id).join();
      if (before && ids(before) !== ids(next)) {
        const known = new Set(before.approvals.map((a) => a.approval_id));
        const added = next.approvals.filter((a) => !known.has(a.approval_id)).length;
        if (added && known.size) setNewCount((n) => n + added);
        setSettling(true);
        window.clearTimeout(settleTimerRef.current);
        settleTimerRef.current = window.setTimeout(() => setSettling(false), SETTLE_MS);
      }
      shownRef.current = next;
      setData(next);
      setCachedInbox(d, ep);
      setLoadFailed(false);
    } catch {
      if (loadSeqRef.current === seq) setLoadFailed(true);
    } finally {
      if (loadSeqRef.current === seq) {
        busyRef.current = false;
        setLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    void load();
    const timer = window.setInterval(() => {
      if (!busyRef.current) void load();
    }, 4000);
    return () => {
      loadSeqRef.current += 1;
      window.clearInterval(timer);
      window.clearTimeout(settleTimerRef.current);
    };
  }, [load]);

  const onNotificationsChangedRef = useRef(onNotificationsChanged);
  onNotificationsChangedRef.current = onNotificationsChanged;

  // Opening a linked approval marks its notification read and settles it if already decided.
  useEffect(() => {
    if (!focusApprovalId) {
      setSettledNotice(null);
      return;
    }
    let alive = true;
    void notificationsApi
      .mark({ approval_id: focusApprovalId, action: "read" })
      .then(() => onNotificationsChangedRef.current?.())
      .catch(() => undefined);
    void notificationsApi
      .approvalDetail(focusApprovalId)
      .then((a) => {
        if (!alive) return;
        if (a.status !== "pending") {
          const doneStage = [...(a.stages ?? [])].reverse().find((s) => s.decided_by);
          const by = doneStage?.decided_by ? ` by ${doneStage.decided_by}` : "";
          const words: Record<string, string> = {
            approved: `Already approved${by}.`,
            declined: `Already declined${by}.`,
            expired: "This approval request expired before it was decided.",
            cancelled: "This approval request is no longer needed.",
          };
          setSettledNotice(words[a.status] ?? `This approval is already ${a.status}.`);
        } else {
          setSettledNotice(null);
        }
      })
      .catch(() => {
        if (alive) {
          setSettledNotice("This approval is no longer waiting or is not available to you.");
        }
      });
    return () => {
      alive = false;
    };
  }, [focusApprovalId]);

  const approvals = data?.approvals ?? [];
  const alerts: InboxAlert[] = data?.alerts ?? [];
  const finished = data?.finished ?? [];
  const mentions = data?.mentions ?? [];
  const totalCount =
    approvals.length + alerts.length + finished.length + mentions.length;

  const showApprovals = filter === "all" || filter === "approvals";
  const showAlerts = filter === "all" || filter === "alerts";
  const showFinished = filter === "all" || filter === "finished";
  const showMentions = filter === "all" || filter === "mentions";

  return (
    <div className="page-view">
      <div className="page-inner">
        <header className="page-head">
          <div>
            <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
              <Inbox size={18} />
              <h1>Agent Triage &amp; Inbox</h1>
            </div>
            <p className="lbl" style={{ margin: "4px 0 0" }}>
              Pending action approvals, scheduled brief alerts, completed agent deliverables, and
              mentions.
            </p>
          </div>
        </header>

        {/* Triage filter strip */}
        <div className="tab-strip" style={{ marginBottom: 16 }}>
          <button
            type="button"
            className={cn(filter === "all" && "on")}
            onClick={() => setFilter("all")}
          >
            All ({totalCount})
          </button>
          <button
            type="button"
            className={cn(filter === "approvals" && "on")}
            onClick={() => setFilter("approvals")}
          >
            <ShieldCheck size={13} style={{ marginRight: 4 }} />
            Approvals ({approvals.length})
          </button>
          <button
            type="button"
            className={cn(filter === "alerts" && "on")}
            onClick={() => setFilter("alerts")}
          >
            <Bell size={13} style={{ marginRight: 4 }} />
            Brief alerts ({alerts.length})
          </button>
          <button
            type="button"
            className={cn(filter === "finished" && "on")}
            onClick={() => setFilter("finished")}
          >
            <CheckCircle2 size={13} style={{ marginRight: 4 }} />
            Finished ({finished.length})
          </button>
          <button
            type="button"
            className={cn(filter === "mentions" && "on")}
            onClick={() => setFilter("mentions")}
          >
            <AtSign size={13} style={{ marginRight: 4 }} />
            Mentions ({mentions.length})
          </button>
        </div>

        {settledNotice && (
          <div
            className="safe-note"
            role="status"
            style={{
              marginBottom: 14,
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: 10,
            }}
          >
            <span>{settledNotice}</span>
            <Button size="sm" variant="ghost" onClick={() => setSettledNotice(null)}>
              Dismiss
            </Button>
          </div>
        )}

        {loading && !data && <div className="lbl">Loading inbox…</div>}

        {loadFailed && (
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
            <span>{data ? "Could not refresh the inbox. This list may be out of date." : "Could not load the inbox."}</span>
            <Button size="sm" variant="outline" onClick={() => void load()}>
              Retry
            </Button>
          </div>
        )}

        {!loading && data && totalCount === 0 && (
          <div className="empty-card">
            <Inbox size={24} className="text-muted-foreground" />
            <strong>All caught up</strong>
            <span className="lbl">
              Pending approvals, scheduled brief alerts, and finished runs will appear here.
            </span>
          </div>
        )}

        {/* Approvals */}
        {showApprovals && approvals.length > 0 && (
          <section className="inbox-section">
            <h2 className="inbox-sec-title">
              Pending Approvals <Badge variant="warning">{approvals.length}</Badge>
            </h2>
            {newCount > 0 && (
              <div
                className="safe-note"
                role="status"
                style={{
                  marginBottom: 10,
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: 10,
                }}
              >
                <span>
                  {newCount === 1 ? "1 new request" : `${newCount} new requests`}, added at the end of the list.
                </span>
                <Button size="sm" variant="ghost" onClick={() => setNewCount(0)}>
                  Dismiss
                </Button>
              </div>
            )}
            <div className="inbox-stack">
              {approvals.map((a) => (
                <div key={a.approval_id} style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                  <ApprovalCard
                    approval={a}
                    paused={settling}
                    onDecided={() => {
                      void load();
                      onApprovalsChanged?.();
                    }}
                  />
                  {a.space_id && (
                    <div style={{ display: "flex", justifyContent: "flex-end" }}>
                      <button
                        type="button"
                        className="link-btn"
                        onClick={() => onOpenSpace(a.space_id!)}
                      >
                        Open {a.space_name || "space"} <ExternalLink size={11} />
                      </button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          </section>
        )}

        {/* Playbook brief alerts */}
        {showAlerts && alerts.length > 0 && (
          <section className="inbox-section">
            <h2 className="inbox-sec-title">
              Material Brief Alerts <Badge variant="accent">{alerts.length}</Badge>
            </h2>
            <div className="inbox-stack">
              {alerts.map((al) => (
                <div key={al.run_id} className="inbox-card">
                  <div className="inbox-card-head">
                    <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                      <strong>{al.playbook_name}</strong>
                      <Badge variant="outline">{al.space_name}</Badge>
                      <Badge variant="warning">Material change</Badge>
                    </div>
                    <span className="lbl">{dateTime(al.completed_at)}</span>
                  </div>
                  {(al.diff?.reasons?.length ?? 0) > 0 && (
                    <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginTop: 6 }}>
                      {al.diff.reasons!.map((r, i) => (
                        <Badge key={i} variant="secondary">
                          {r}
                        </Badge>
                      ))}
                    </div>
                  )}
                  <p className="inbox-snippet">{al.text.slice(0, 320)}</p>
                  <div className="inbox-card-actions">
                    {al.previous_run_id && (
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() =>
                          setDiffReq({
                            kind: "playbook_runs",
                            playbookId: al.playbook_id,
                            leftRunId: al.previous_run_id!,
                            rightRunId: al.run_id,
                          })
                        }
                      >
                        <GitCompare size={12} /> Compare diff
                      </Button>
                    )}
                    {al.message_id && (
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => setLineageId(al.message_id!)}
                      >
                        <GitFork size={12} /> Lineage
                      </Button>
                    )}
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => onOpenSpace(al.space_id)}
                    >
                      Open space <ExternalLink size={12} />
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          </section>
        )}

        {/* Finished runs */}
        {showFinished && finished.length > 0 && (
          <section className="inbox-section">
            <h2 className="inbox-sec-title">
              Finished Agent Runs <Badge variant="success">{finished.length}</Badge>
            </h2>
            <div className="inbox-stack">
              {finished.map((f) => (
                <div key={f.message_id} className="inbox-card">
                  <div className="inbox-card-head">
                    <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                      <strong>{f.space_name}</strong>
                      <Badge variant="outline">{f.author}</Badge>
                    </div>
                    <span className="lbl">{dateTime(f.created_at)}</span>
                  </div>
                  <p className="inbox-snippet">{f.text.slice(0, 280)}</p>
                  <div className="inbox-card-actions">
                    {f.task_id && (
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => onOpenTask(f.task_id!)}
                      >
                        Inspect task
                      </Button>
                    )}
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => setLineageId(f.message_id)}
                    >
                      <GitFork size={12} /> Lineage
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => onOpenSpace(f.space_id)}
                    >
                      Open space <ExternalLink size={12} />
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          </section>
        )}

        {/* Mentions */}
        {showMentions && mentions.length > 0 && (
          <section className="inbox-section">
            <h2 className="inbox-sec-title">
              Mentions <Badge variant="secondary">{mentions.length}</Badge>
            </h2>
            <div className="inbox-stack">
              {mentions.map((m) => (
                <div key={m.message_id} className="inbox-card">
                  <div className="inbox-card-head">
                    <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                      <strong>{m.author_name || m.author}</strong>
                      <span className="lbl">in {m.space_name}</span>
                    </div>
                    <span className="lbl">{dateTime(m.created_at)}</span>
                  </div>
                  <p className="inbox-snippet">{m.text.slice(0, 280)}</p>
                  <div className="inbox-card-actions">
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => onOpenSpace(m.space_id)}
                    >
                      Jump to space <ExternalLink size={12} />
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          </section>
        )}
      </div>

      {citation && (
        <CitationDrawer target={citation} onClose={() => setCitation(null)} />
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
      {lineageId && (
        <LineageModal messageId={lineageId} onClose={() => setLineageId(null)} />
      )}
    </div>
  );
}
