import { ExternalLink, Inbox } from "lucide-react";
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
import { cn, dateTime, preview } from "@/lib/utils";
import { ApprovalCard } from "../space/Feed";
import { Button } from "../ui/primitives";
import { CitationDrawer, type CitationTarget } from "../viewers/CitationDrawer";
import { DiffDrawer, type DiffRequest } from "../viewers/DiffDrawer";
import { LineageModal } from "../viewers/LineageModal";
import { Page } from "../ui/Page";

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
    <Page hub="inbox">
        {totalCount > 0 && (
          <div className="page-filters">
            <div className="seg" role="group" aria-label="What to show">
              {(
                [
                  ["all", "All", totalCount],
                  ["approvals", "Approvals", approvals.length],
                  ["alerts", "Alerts", alerts.length],
                  ["finished", "Finished", finished.length],
                  ["mentions", "Mentions", mentions.length],
                ] as const
              ).map(([id, label, count]) => (
                <button
                  key={id}
                  type="button"
                  className={cn(filter === id && "on")}
                  aria-pressed={filter === id}
                  onClick={() => setFilter(id)}
                >
                  {label}
                  {count > 0 && <span className="seg-count">{count}</span>}
                </button>
              ))}
            </div>
          </div>
        )}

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
          <div className="page-empty">
            <Inbox size={22} />
            <h2>All caught up</h2>
            <p>Approvals, alerts, mentions and finished work show up here.</p>
          </div>
        )}

        {/* Approvals */}
        {showApprovals && approvals.length > 0 && (
          <section className="inbox-section">
            {filter === "all" && <h2 className="page-sec-title">To approve</h2>}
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
            {filter === "all" && <h2 className="page-sec-title">Alerts</h2>}
            <div className="row-list">
              {alerts.map((al) => (
                <Row
                  key={al.run_id}
                  title={al.playbook_name}
                  meta={[al.space_name, dateTime(al.completed_at)]}
                  note={al.diff?.reasons?.join(", ")}
                  text={al.text}
                  onOpen={() => onOpenSpace(al.space_id)}
                >
                  {al.previous_run_id && (
                    <Button
                      size="sm"
                      variant="ghost"
                      title="Compare with the run before"
                      onClick={() =>
                        setDiffReq({
                          kind: "playbook_runs",
                          playbookId: al.playbook_id,
                          leftRunId: al.previous_run_id!,
                          rightRunId: al.run_id,
                        })
                      }
                    >
                      What changed
                    </Button>
                  )}
                  {al.message_id && <MadeButton onClick={() => setLineageId(al.message_id!)} />}
                </Row>
              ))}
            </div>
          </section>
        )}

        {/* Finished runs */}
        {showFinished && finished.length > 0 && (
          <section className="inbox-section">
            {filter === "all" && <h2 className="page-sec-title">Finished</h2>}
            <div className="row-list">
              {finished.map((f) => (
                <Row
                  key={f.message_id}
                  title={f.space_name}
                  meta={[dateTime(f.created_at)]}
                  text={f.text}
                  onOpen={() => onOpenSpace(f.space_id)}
                >
                  {f.task_id && (
                    <Button size="sm" variant="ghost" onClick={() => onOpenTask(f.task_id!)}>
                      Steps
                    </Button>
                  )}
                  <MadeButton onClick={() => setLineageId(f.message_id)} />
                </Row>
              ))}
            </div>
          </section>
        )}

        {/* Mentions */}
        {showMentions && mentions.length > 0 && (
          <section className="inbox-section">
            {filter === "all" && <h2 className="page-sec-title">Mentions</h2>}
            <div className="row-list">
              {mentions.map((m) => (
                <Row
                  key={m.message_id}
                  title={m.author_name || m.author}
                  meta={[m.space_name, dateTime(m.created_at)]}
                  text={m.text}
                  onOpen={() => onOpenSpace(m.space_id)}
                />
              ))}
            </div>
          </section>
        )}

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
    </Page>
  );
}

/** One thing to read. The whole row opens where it happened; what else can be done shows on hover. */
function Row({
  title,
  meta,
  note,
  text,
  onOpen,
  children,
}: {
  title: string;
  meta: string[];
  note?: string;
  text: string;
  onOpen: () => void;
  children?: React.ReactNode;
}) {
  return (
    <article className="list-row is-link">
      <div className="list-row-head">
        <button type="button" className="link-cover list-row-title" onClick={onOpen}>
          {title}
        </button>
        <span className="list-row-meta">{meta.filter(Boolean).join(" · ")}</span>
      </div>
      {note && <p className="list-row-note">{note}</p>}
      <p className="list-row-text">{preview(text)}</p>
      {children && <div className="list-row-actions above">{children}</div>}
    </article>
  );
}

function MadeButton({ onClick }: { onClick: () => void }) {
  return (
    <Button size="sm" variant="ghost" title="See the sources and steps behind it" onClick={onClick}>
      How it was made
    </Button>
  );
}
