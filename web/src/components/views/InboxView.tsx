import { ExternalLink, Inbox } from "lucide-react";
import { type Dispatch, type SetStateAction, useCallback, useEffect, useRef, useState } from "react";

import {
  api,
  ApiError,
  type Approval,
  getCachedInbox,
  getCacheEpoch,
  setCachedInbox,
  type InboxAlert,
  type InboxData,
} from "@/lib/api";
import { featureFlagsApi, type FeatureChangeRequest } from "@/lib/feature-flags";
import type { PageShare } from "@/lib/pages";
import { calculatorLibraryApi, type CalculatorPromotion } from "@/lib/scenarios";
import {
  isTitleDerivedFromBody,
  memoriesApi,
  type MemoryChangeRequest,
  type MemoryGraduationReady,
  type MemoryShare,
} from "@/lib/memories";
import { WidgetShareInboxCard } from "../board/WidgetShareInboxCard";
import { PageShareInboxCard } from "../pages/PageShareInboxCard";
import { CalculatorPromotionReviewModal } from "../scenarios/CalculatorPromotionReviewModal";
import { notificationsApi } from "@/lib/notifications";
import { cn, dateTime, preview } from "@/lib/utils";
import { startVisibleInterval } from "@/lib/visibility-poll";
import type { AgentQuestion } from "@/lib/questions";
import { ApprovalCard } from "../space/Feed";
import { QuestionCard } from "../space/QuestionCard";
import { Badge, Button, Input } from "../ui/primitives";
import { toast } from "sonner";
import { CitationDrawer, type CitationTarget } from "../viewers/CitationDrawer";
import { DiffDrawer, type DiffRequest } from "../viewers/DiffDrawer";
import { LineageModal } from "../viewers/LineageModal";
import { Page } from "../ui/Page";
import type { WidgetShare } from "@/lib/widgets";

type InboxFilter = "all" | "approvals" | "questions" | "alerts" | "mentions";

type InboxViewProps = {
  focusApprovalId?: string;
  onOpenSpace: (spaceId: string) => void;
  onOpenTask?: (taskId: string) => void;
  onApprovalsChanged?: () => void;
  onNotificationsChanged?: () => void;
};

const SETTLE_MS = 1000;

export function keepOrder<T extends { approval_id: string }>(shown: T[], fresh: T[]): T[] {
  const byId = new Map(fresh.map((a) => [a.approval_id, a]));
  const kept = shown.flatMap((a) => byId.get(a.approval_id) ?? []);
  const known = new Set(shown.map((a) => a.approval_id));
  return [...kept, ...fresh.filter((a) => !known.has(a.approval_id))];
}

export function keepQuestions(shown: AgentQuestion[], fresh: AgentQuestion[]): AgentQuestion[] {
  const known = new Set(shown.map((q) => q.question_id));
  return [
    ...shown.map((q) => (q.status === "pending" && fresh.find((f) => f.question_id === q.question_id)) || q),
    ...fresh.filter((q) => !known.has(q.question_id)),
  ];
}

function useInboxData(focusApprovalId: string | undefined, onNotificationsChanged: (() => void) | undefined) {
  const [data, setData] = useState<InboxData | undefined>(() => getCachedInbox());
  const shownRef = useRef<InboxData | undefined>(data);
  const setQuestions = useCallback((change: (questions: AgentQuestion[]) => AgentQuestion[]) => {
    const now = shownRef.current;
    if (!now) return;
    shownRef.current = { ...now, questions: change(now.questions ?? []) };
    setData(shownRef.current);
  }, []);
  const followUp = useCallback(
    async (q: AgentQuestion) => {
      let ended: AgentQuestion | undefined;
      try {
        ended = (await api.taskDetails(q.task_id!)).questions?.find((x) => x.question_id === q.question_id);
      } catch (err) {
        if (!(err instanceof ApiError && [403, 404].includes(err.status))) return;
      }
      setQuestions((list) =>
        list.flatMap((x) => {
          if (x.question_id !== q.question_id || x.status !== "pending") return x;
          return ended && ended.status !== "pending" ? { ...x, ...ended } : [];
        }),
      );
    },
    [setQuestions],
  );
  const [loading, setLoading] = useState(!getCachedInbox());
  const [loadFailed, setLoadFailed] = useState(false);
  const [newCount, setNewCount] = useState(0);
  const [settling, setSettling] = useState(false);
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
      const waiting = d.questions ?? [];
      const next = before
        ? {
            ...d,
            approvals: keepOrder(before.approvals, d.approvals),
            questions: keepQuestions(before.questions ?? [], waiting),
          }
        : d;
      for (const q of next.questions ?? []) {
        if (q.status === "pending" && !waiting.some((w) => w.question_id === q.question_id)) void followUp(q);
      }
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
  }, [followUp]);
  useEffect(() => {
    void load();
    const stopPoll = startVisibleInterval(() => {
      if (!busyRef.current) void load();
    }, 4000);
    return () => {
      loadSeqRef.current += 1;
      stopPoll();
      window.clearTimeout(settleTimerRef.current);
    };
  }, [load]);
  const onNotificationsChangedRef = useRef(onNotificationsChanged);
  onNotificationsChangedRef.current = onNotificationsChanged;
  const [settledNotice, setSettledNotice] = useState<string | null>(null);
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
  return {
    data,
    setQuestions,
    loading,
    loadFailed,
    newCount,
    setNewCount,
    settling,
    load,
    settledNotice,
    setSettledNotice,
  };
}

type InboxFiltersProps = {
  alerts: InboxAlert[];
  mentions: {
    message_id: string;
    space_id: string;
    space_name: string;
    author: string;
    author_name: string;
    text: string;
    created_at: string;
  }[];
  approvalTotal: number;
  openQuestions: number;
  totalCount: number;
  filter: InboxFilter;
  setFilter: Dispatch<SetStateAction<InboxFilter>>;
};

function InboxFilters({
  alerts,
  mentions,
  approvalTotal,
  openQuestions,
  totalCount,
  filter,
  setFilter,
}: InboxFiltersProps) {
  return (
    <div className="page-filters">
      <div className="seg" role="group" aria-label="What to show">
        {(
          [
            ["all", "All", totalCount],
            ["approvals", "Approvals", approvalTotal],
            ["questions", "Questions", openQuestions],
            ["alerts", "Alerts", alerts.length],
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
  );
}

type InboxLoadProblemProps = { data: InboxData | undefined; load: () => Promise<void> };

function InboxLoadProblem({ data, load }: InboxLoadProblemProps) {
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
      <span>
        {data ? "Could not refresh the inbox. This list may be out of date." : "Could not load the inbox."}
      </span>
      <Button size="sm" variant="outline" onClick={() => void load()}>
        Retry
      </Button>
    </div>
  );
}

type ApprovalsSectionProps = {
  onOpenSpace: (spaceId: string) => void;
  onApprovalsChanged: (() => void) | undefined;
  newCount: number;
  setNewCount: Dispatch<SetStateAction<number>>;
  settling: boolean;
  load: () => Promise<void>;
  approvals: Approval[];
  featureRequests: FeatureChangeRequest[];
  calculatorPromotions: CalculatorPromotion[];
  pageShares: PageShare[];
  widgetShares: WidgetShare[];
  memoryChangeRequests: MemoryChangeRequest[];
  memorySharesPending: MemoryShare[];
  memoryGraduationReady: MemoryGraduationReady[];
  filter: "all" | "approvals";
};

function ApprovalsSection({
  onOpenSpace,
  onApprovalsChanged,
  newCount,
  setNewCount,
  settling,
  load,
  approvals,
  featureRequests,
  calculatorPromotions,
  pageShares,
  widgetShares,
  memoryChangeRequests,
  memorySharesPending,
  memoryGraduationReady,
  filter,
}: ApprovalsSectionProps) {
  return (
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
        {featureRequests.map((fr) => (
          <FeatureApprovalInboxCard
            key={fr.request_id}
            request={fr}
            paused={settling}
            onDecided={() => {
              void load();
              onApprovalsChanged?.();
            }}
          />
        ))}
        {pageShares.map((share) => (
          <PageShareInboxCard key={share.share_id} share={share} />
        ))}
        {widgetShares.map((share) => (
          <WidgetShareInboxCard
            key={share.share_id}
            share={share}
            onDecided={() => {
              void load();
              onApprovalsChanged?.();
            }}
          />
        ))}
        {calculatorPromotions.map((cp) => (
          <CalculatorPromotionInboxCard
            key={cp.request_id}
            promotion={cp}
            paused={settling}
            onDecided={() => {
              void load();
              onApprovalsChanged?.();
            }}
          />
        ))}
        {memoryChangeRequests.map((mr) => (
          <MemoryChangeInboxCard
            key={mr.request_id}
            request={mr}
            paused={settling}
            onDecided={() => {
              void load();
              onApprovalsChanged?.();
            }}
          />
        ))}
        {memorySharesPending.map((sh) => (
          <MemoryShareInboxCard
            key={sh.share_id}
            share={sh}
            paused={settling}
            onDecided={() => {
              void load();
              onApprovalsChanged?.();
            }}
          />
        ))}
        {memoryGraduationReady.map((cand) => (
          <MemoryGraduationInboxCard
            key={cand.memory_id}
            candidate={cand}
            paused={settling}
            onDecided={() => {
              void load();
              onApprovalsChanged?.();
            }}
          />
        ))}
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
            {a.space_id && a.space_name && (
              <div style={{ display: "flex", justifyContent: "flex-end" }}>
                <button
                  type="button"
                  className="link-btn is-icon-link"
                  onClick={() => onOpenSpace(a.space_id!)}
                >
                  Open {a.space_name} <ExternalLink size={11} />
                </button>
              </div>
            )}
          </div>
        ))}
      </div>
    </section>
  );
}

type QuestionsSectionProps = {
  onOpenSpace: (spaceId: string) => void;
  onApprovalsChanged: (() => void) | undefined;
  onNotificationsChanged: (() => void) | undefined;
  setQuestions: (change: (questions: AgentQuestion[]) => AgentQuestion[]) => void;
  settling: boolean;
  questions: AgentQuestion[];
  filter: "all" | "questions";
};

function QuestionsSection({
  onOpenSpace,
  onApprovalsChanged,
  onNotificationsChanged,
  setQuestions,
  settling,
  questions,
  filter,
}: QuestionsSectionProps) {
  return (
    <section className="inbox-section">
      {filter === "all" && <h2 className="page-sec-title">To answer</h2>}
      <div className="inbox-stack">
        {questions.map((q) => (
          <div key={q.question_id} style={{ display: "flex", flexDirection: "column", gap: 6 }}>
            <QuestionCard
              question={q}
              paused={settling}
              onAnswered={(now) => {
                setQuestions((list) =>
                  list.map((x) => (x.question_id === now.question_id ? { ...x, ...now } : x)),
                );
                if (onApprovalsChanged) onApprovalsChanged();
                else onNotificationsChanged?.();
              }}
            />
            {q.space_id && (
              <div style={{ display: "flex", justifyContent: "flex-end" }}>
                <button
                  type="button"
                  className="link-btn is-icon-link"
                  onClick={() => onOpenSpace(q.space_id!)}
                >
                  Open {q.space_name || "space"} <ExternalLink size={11} />
                </button>
              </div>
            )}
          </div>
        ))}
      </div>
    </section>
  );
}

type AlertsSectionProps = {
  onOpenSpace: (spaceId: string) => void;
  alerts: InboxAlert[];
  filter: "all" | "alerts";
  setDiffReq: Dispatch<SetStateAction<DiffRequest | null>>;
  setLineageId: Dispatch<SetStateAction<string | null>>;
};

function AlertsSection({ onOpenSpace, alerts, filter, setDiffReq, setLineageId }: AlertsSectionProps) {
  return (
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
  );
}

type InboxTruncatedNoteProps = {
  settledNotice: string;
  setSettledNotice: Dispatch<SetStateAction<string | null>>;
};

function InboxTruncatedNote({ settledNotice, setSettledNotice }: InboxTruncatedNoteProps) {
  return (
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
  );
}

type MentionsSectionProps = {
  onOpenSpace: (spaceId: string) => void;
  mentions: {
    message_id: string;
    space_id: string;
    space_name: string;
    author: string;
    author_name: string;
    text: string;
    created_at: string;
  }[];
  filter: "all" | "mentions";
};

function MentionsSection({ onOpenSpace, mentions, filter }: MentionsSectionProps) {
  return (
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
  );
}

export function InboxView({
  focusApprovalId,
  onOpenSpace,
  onApprovalsChanged,
  onNotificationsChanged,
}: InboxViewProps) {
  const {
    data,
    setQuestions,
    loading,
    loadFailed,
    newCount,
    setNewCount,
    settling,
    load,
    settledNotice,
    setSettledNotice,
  } = useInboxData(focusApprovalId, onNotificationsChanged);
  const approvals = data?.approvals ?? [];
  const featureRequests: FeatureChangeRequest[] = data?.feature_requests ?? [];
  const calculatorPromotions: CalculatorPromotion[] = data?.calculator_promotions ?? [];
  const pageShares: PageShare[] = data?.page_shares ?? [];
  const widgetShares = data?.widget_shares ?? [];
  const memoryChangeRequests: MemoryChangeRequest[] = data?.memory_change_requests ?? [];
  const memorySharesPending: MemoryShare[] = data?.memory_shares_pending ?? [];
  const memoryGraduationReady: MemoryGraduationReady[] = data?.memory_graduation_ready ?? [];
  const alerts: InboxAlert[] = data?.alerts ?? [];
  const mentions = data?.mentions ?? [];
  const approvalTotal =
    approvals.length +
    featureRequests.length +
    calculatorPromotions.length +
    pageShares.length +
    widgetShares.length +
    memoryChangeRequests.length +
    memorySharesPending.length +
    memoryGraduationReady.length;
  const questions = data?.questions ?? [];
  const openQuestions = questions.filter((q) => q.status === "pending").length;
  const totalCount = approvalTotal + questions.length + alerts.length + mentions.length;
  const [filter, setFilter] = useState<InboxFilter>("all");
  const showApprovals = filter === "all" || filter === "approvals";
  const showQuestions = filter === "all" || filter === "questions";
  const showAlerts = filter === "all" || filter === "alerts";
  const showMentions = filter === "all" || filter === "mentions";
  const [citation, setCitation] = useState<CitationTarget | null>(null);
  const [diffReq, setDiffReq] = useState<DiffRequest | null>(null);
  const [lineageId, setLineageId] = useState<string | null>(null);
  return (
    <Page hub="inbox">
      {totalCount > 0 && (
        <InboxFilters
          alerts={alerts}
          mentions={mentions}
          approvalTotal={approvalTotal}
          openQuestions={openQuestions}
          totalCount={totalCount}
          filter={filter}
          setFilter={setFilter}
        />
      )}

      {settledNotice && (
        <InboxTruncatedNote settledNotice={settledNotice} setSettledNotice={setSettledNotice} />
      )}

      {loading && !data && <div className="lbl">Loading inbox…</div>}

      {loadFailed && <InboxLoadProblem data={data} load={load} />}

      {!loading && data && totalCount === 0 && (
        <div className="page-empty">
          <Inbox size={22} />
          <h2>All caught up</h2>
          <p>Approvals, questions, alerts, and mentions show up here.</p>
        </div>
      )}

      {showApprovals && approvalTotal > 0 && (
        <ApprovalsSection
          onOpenSpace={onOpenSpace}
          onApprovalsChanged={onApprovalsChanged}
          newCount={newCount}
          setNewCount={setNewCount}
          settling={settling}
          load={load}
          approvals={approvals}
          featureRequests={featureRequests}
          calculatorPromotions={calculatorPromotions}
          pageShares={pageShares}
          widgetShares={widgetShares}
          memoryChangeRequests={memoryChangeRequests}
          memorySharesPending={memorySharesPending}
          memoryGraduationReady={memoryGraduationReady}
          filter={filter}
        />
      )}

      {showQuestions && questions.length > 0 && (
        <QuestionsSection
          onOpenSpace={onOpenSpace}
          onApprovalsChanged={onApprovalsChanged}
          onNotificationsChanged={onNotificationsChanged}
          setQuestions={setQuestions}
          settling={settling}
          questions={questions}
          filter={filter}
        />
      )}

      {showAlerts && alerts.length > 0 && (
        <AlertsSection
          onOpenSpace={onOpenSpace}
          alerts={alerts}
          filter={filter}
          setDiffReq={setDiffReq}
          setLineageId={setLineageId}
        />
      )}

      {showMentions && mentions.length > 0 && (
        <MentionsSection onOpenSpace={onOpenSpace} mentions={mentions} filter={filter} />
      )}

      {citation && <CitationDrawer target={citation} onClose={() => setCitation(null)} />}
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
      {lineageId && <LineageModal messageId={lineageId} onClose={() => setLineageId(null)} />}
    </Page>
  );
}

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

function describeFeatureChange(req: FeatureChangeRequest): string {
  const ds = req.desired_state || {};
  if (req.action === "enable") {
    return ds.lift_kill_switch ? "Lift emergency kill switch & enable globally" : "Enable globally";
  }
  if (req.action === "disable") return "Disable globally";
  if (req.action === "set_rule") {
    return `${ds.effect === "deny" ? "Deny" : "Allow"} for ${ds.scope_kind}: ${ds.scope_id}`;
  }
  if (req.action === "remove_rule") {
    return `Remove ${ds.scope_kind} rule (${ds.scope_id})`;
  }
  return req.action;
}

function FeatureApprovalInboxCard({
  request,
  paused,
  onDecided,
}: {
  request: FeatureChangeRequest;
  paused?: boolean;
  onDecided: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");
  const currentStage = request.stages[request.current_stage];

  const decide = async (allow: boolean) => {
    if (busy || paused) return;
    setBusy(true);
    try {
      const res = await featureFlagsApi.decideRequest(request.request_id, allow, note);
      if (!allow) {
        toast.success(`Declined feature change for ${request.feature_name || request.feature_key}`);
      } else if (res.applied) {
        toast.success(`Approved and applied ${request.feature_name || request.feature_key}`);
      } else {
        toast.success(
          `Stage approved — advanced workflow for ${request.feature_name || request.feature_key}`,
        );
      }
      onDecided();
    } catch (err) {
      toast.error((err as Error).message || "Could not record decision");
      if (err instanceof ApiError && (err.status === 403 || err.status === 409)) onDecided();
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="policy-card grid gap-2 rounded-[10px] border border-[var(--line)] bg-[var(--card)] p-3.5 shadow-[var(--shadow-xs)]"
      data-testid={`feature-approval-card-${request.request_id}`}
    >
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 8,
          flexWrap: "wrap",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
          <Badge variant="outline">Feature flag</Badge>
          <strong style={{ fontSize: 13.5 }}>{request.feature_name || request.feature_key}</strong>
          <span className="lbl">{describeFeatureChange(request)}</span>
        </div>
        <span className="lbl">
          Stage {request.current_stage + 1} of {Math.max(1, request.stages.length)}
          {currentStage?.label ? ` · ${currentStage.label}` : ""}
        </span>
      </div>
      <div className="lbl" style={{ display: "flex", flexWrap: "wrap", gap: 10 }}>
        <span>Requested by {request.requested_by_name || request.requested_by}</span>
        <span>· {dateTime(request.created_at)}</span>
        {request.scheduled_for && <span>· Scheduled {dateTime(request.scheduled_for)}</span>}
        {request.expires_at && <span>· Time-boxed until {dateTime(request.expires_at)}</span>}
      </div>
      {request.reason && <p style={{ margin: 0, fontSize: 13 }}>{request.reason}</p>}
      <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
        <Input
          style={{ flex: "1 1 200px", maxWidth: 360 }}
          placeholder="Optional note or reason…"
          value={note}
          onChange={(e) => setNote(e.target.value)}
          disabled={busy}
        />
        <Button size="sm" variant="accent" disabled={busy || paused} onClick={() => void decide(true)}>
          Approve
        </Button>
        <Button size="sm" variant="outline" disabled={busy || paused} onClick={() => void decide(false)}>
          Decline
        </Button>
      </div>
    </div>
  );
}

function CalculatorPromotionInboxCard({
  promotion,
  paused,
  onDecided,
}: {
  promotion: CalculatorPromotion;
  paused?: boolean;
  onDecided: () => void;
}) {
  const currentStage = promotion.stages[promotion.current_stage];
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");
  const decide = async (allow: boolean) => {
    if (busy || paused) return;
    setBusy(true);
    try {
      const res = await calculatorLibraryApi.decidePromotion(promotion.request_id, allow, note);
      if (!allow) {
        toast.success(`Declined calculator promotion "${promotion.title}"`);
      } else if (res.applied) {
        toast.success(`Approved and published "${promotion.title}" to ${promotion.target_scope_label}`);
      } else {
        toast.success(`Stage approved — advanced "${promotion.title}" to next stage`);
      }
      onDecided();
    } catch (err) {
      toast.error((err as Error).message || "Could not record decision");
      if (err instanceof ApiError && (err.status === 403 || err.status === 409)) onDecided();
    } finally {
      setBusy(false);
    }
  };
  const [reviewOpen, setReviewOpen] = useState(false);
  return (
    <>
      <div
        className="policy-card grid gap-2 rounded-[10px] border border-[var(--line)] bg-[var(--card)] p-3.5 shadow-[var(--shadow-xs)]"
        data-testid={`calculator-promotion-card-${promotion.request_id}`}
      >
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 8,
            flexWrap: "wrap",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
            <Badge variant="outline">Calculator</Badge>
            <strong style={{ fontSize: 13.5 }}>{promotion.title}</strong>
            <span className="lbl">
              {promotion.request_kind.replace("_", " ")} → {promotion.target_scope_label} (
              <code>{promotion.target_slug}</code>)
            </span>
            {promotion.desired_agent_discoverable && <Badge variant="accent">Agent discoverable</Badge>}
            {promotion.desired_required_for?.map((f) => (
              <Badge key={f} variant="accent">
                Required for {f}
              </Badge>
            ))}
          </div>
          <span className="lbl">
            Stage {promotion.current_stage + 1} of {Math.max(1, promotion.stages.length)}
            {currentStage?.label ? ` · ${currentStage.label}` : ""}
          </span>
        </div>
        <div className="lbl" style={{ display: "flex", flexWrap: "wrap", gap: 10 }}>
          <span>Requested by {promotion.requested_by_name || promotion.requested_by}</span>
          <span>· {dateTime(promotion.created_at)}</span>
        </div>
        {promotion.rationale && <p style={{ margin: 0, fontSize: 13 }}>{promotion.rationale}</p>}
        <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
          <Input
            style={{ flex: "1 1 200px", maxWidth: 320 }}
            placeholder="Optional decline reason…"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            disabled={busy}
          />
          <Button size="sm" variant="accent" disabled={busy || paused} onClick={() => setReviewOpen(true)}>
            Review snapshot &amp; decide
          </Button>
          <Button size="sm" variant="outline" disabled={busy || paused} onClick={() => void decide(false)}>
            Decline
          </Button>
        </div>
      </div>
      {reviewOpen && (
        <CalculatorPromotionReviewModal
          requestId={promotion.request_id}
          onClose={() => setReviewOpen(false)}
          onDecided={onDecided}
        />
      )}
    </>
  );
}

function MemoryChangeInboxCard({
  request,
  paused,
  onDecided,
}: {
  request: MemoryChangeRequest;
  paused: boolean;
  onDecided: () => void;
}) {
  const needsAttestation = request.request_kind !== "remove_active";
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");
  const [attested, setAttested] = useState(false);
  const decide = async (allow: boolean) => {
    if (busy || paused) return;
    if (allow && needsAttestation && !attested) {
      toast.error("Please confirm you reviewed the exact frozen memory text first.");
      return;
    }
    setBusy(true);
    try {
      await memoriesApi.decideChangeRequest(request.request_id, {
        allow,
        reason: note.trim(),
        reviewed_sha256: allow ? request.snapshot_sha256 : undefined,
      });
      toast.success(allow ? "Memory request approved and applied" : "Memory request declined");
      onDecided();
    } catch (err) {
      toast.error((err as Error).message || "Could not decide memory request");
    } finally {
      setBusy(false);
    }
  };
  const kindTitle: Record<MemoryChangeRequest["request_kind"], string> = {
    remove_active: "Agent memory removal",
    upgrade_room_directive: "Room directive confirmation",
    publish_space: "Publish memory to room",
    publish_division: "Publish memory to division",
  };
  const derivedTitle = Boolean(
    request.snapshot_body && isTitleDerivedFromBody(request.snapshot_title, request.snapshot_body),
  );
  return (
    <div
      className="policy-card grid gap-2 rounded-[10px] border border-[var(--line)] bg-[var(--card)] p-3.5 shadow-[var(--shadow-xs)]"
      data-testid={`memory-change-card-${request.request_id}`}
    >
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 8,
          flexWrap: "wrap",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
          <Badge variant="outline">Memory</Badge>
          <strong style={{ fontSize: 13.5 }}>
            {derivedTitle
              ? kindTitle[request.request_kind]
              : request.snapshot_title || kindTitle[request.request_kind]}
          </strong>
          <Badge variant={request.target_authority === "directive" ? "success" : "secondary"}>
            {request.target_authority}
          </Badge>
          <span className="lbl">
            {!derivedTitle ? kindTitle[request.request_kind] : ""}
            {request.target_division_name ? ` → ${request.target_division_name}` : ""}
            {request.target_space_name ? ` → ${request.target_space_name}` : ""}
          </span>
          {request.untrusted_source && (
            <Badge variant="warning">Warning: run read untrusted external data</Badge>
          )}
        </div>
        <span className="lbl">{dateTime(request.created_at)}</span>
      </div>
      <div className="lbl">Requested by {request.requested_by_name || request.requested_by}</div>
      {request.rationale && <p style={{ margin: 0, fontSize: 13 }}>{request.rationale}</p>}
      {request.snapshot_body && (
        <div
          style={{
            padding: "10px 12px",
            borderRadius: 8,
            border: "1px solid var(--line)",
            background: "var(--surface-subtle)",
            fontSize: 12.5,
            lineHeight: 1.5,
            whiteSpace: "pre-wrap",
          }}
        >
          {request.snapshot_body}
        </div>
      )}
      {needsAttestation && (
        <label className="lbl" style={{ display: "flex", gap: 8, alignItems: "center", cursor: "pointer" }}>
          <input type="checkbox" checked={attested} onChange={(e) => setAttested(e.target.checked)} />I
          reviewed this frozen memory snapshot (<code>{request.snapshot_sha256.slice(0, 12)}…</code>)
        </label>
      )}
      <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
        <Input
          style={{ flex: "1 1 200px", maxWidth: 320 }}
          placeholder="Optional note…"
          value={note}
          onChange={(e) => setNote(e.target.value)}
          disabled={busy}
        />
        <Button
          size="sm"
          variant="accent"
          disabled={busy || paused || (needsAttestation && !attested)}
          onClick={() => void decide(true)}
        >
          {request.request_kind === "remove_active" ? "Approve removal" : "Approve & apply"}
        </Button>
        <Button size="sm" variant="outline" disabled={busy || paused} onClick={() => void decide(false)}>
          Decline
        </Button>
      </div>
    </div>
  );
}

function MemoryShareInboxCard({
  share,
  paused,
  onDecided,
}: {
  share: MemoryShare;
  paused: boolean;
  onDecided: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const respond = async (action: "accept" | "reaccept" | "decline") => {
    if (busy || paused) return;
    setBusy(true);
    try {
      await memoriesApi.respondShare(share.share_id, action);
      toast.success(action === "decline" ? "Shared memory declined" : "Shared memory accepted");
      onDecided();
    } catch (err) {
      toast.error((err as Error).message || "Could not update share");
    } finally {
      setBusy(false);
    }
  };
  const derivedShareTitle = Boolean(share.body && isTitleDerivedFromBody(share.title, share.body));
  return (
    <div className="policy-card grid gap-2 rounded-[10px] border border-[var(--line)] bg-[var(--card)] p-3.5 shadow-[var(--shadow-xs)]">
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 8,
          flexWrap: "wrap",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
          <Badge variant="outline">Shared memory</Badge>
          {!derivedShareTitle && <strong style={{ fontSize: 13.5 }}>{share.title}</strong>}
          {share.needs_reacceptance && <Badge variant="warning">Updated to v{share.version}</Badge>}
        </div>
        <span className="lbl">From {share.owner_name || share.owner_id}</span>
      </div>
      {share.body && <p style={{ margin: 0, fontSize: 13 }}>{share.body}</p>}
      <div style={{ display: "flex", gap: 8 }}>
        <Button
          size="sm"
          variant="accent"
          disabled={busy || paused}
          onClick={() => void respond(share.needs_reacceptance ? "reaccept" : "accept")}
        >
          {share.needs_reacceptance ? `Re-accept v${share.version}` : "Accept & inherit"}
        </Button>
        <Button size="sm" variant="outline" disabled={busy || paused} onClick={() => void respond("decline")}>
          Decline
        </Button>
      </div>
    </div>
  );
}

function MemoryGraduationInboxCard({
  candidate,
  paused,
  onDecided,
}: {
  candidate: MemoryGraduationReady;
  paused: boolean;
  onDecided: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [verifiedUntrusted, setVerifiedUntrusted] = useState(false);
  const derivedCandTitle = Boolean(candidate.body && isTitleDerivedFromBody(candidate.title, candidate.body));
  return (
    <div className="policy-card grid gap-2 rounded-[10px] border border-[var(--line)] bg-[var(--card)] p-3.5 shadow-[var(--shadow-xs)]">
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 8,
          flexWrap: "wrap",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
          <Badge variant="outline">Recurring preference</Badge>
          {!derivedCandTitle && <strong style={{ fontSize: 13.5 }}>{candidate.title}</strong>}
          <Badge>Seen in {candidate.distinct_sessions} sessions</Badge>
          {candidate.untrusted && <Badge variant="warning">Untrusted external data</Badge>}
        </div>
      </div>
      <p style={{ margin: 0, fontSize: 13 }}>{candidate.body}</p>
      {candidate.untrusted && (
        <label className="lbl" style={{ display: "flex", gap: 8, alignItems: "center", cursor: "pointer" }}>
          <input
            type="checkbox"
            checked={verifiedUntrusted}
            onChange={(e) => setVerifiedUntrusted(e.target.checked)}
          />
          I verified this untrusted text is safe to activate as a standing preference
        </label>
      )}
      <div style={{ display: "flex", gap: 8 }}>
        <Button
          size="sm"
          variant="accent"
          disabled={busy || paused || (Boolean(candidate.untrusted) && !verifiedUntrusted)}
          onClick={async () => {
            setBusy(true);
            try {
              await memoriesApi.confirm(
                candidate.memory_id,
                candidate.untrusted ? { confirm_untrusted: true } : undefined,
              );
              toast.success("Saved across sessions");
              onDecided();
            } catch (err) {
              toast.error((err as Error).message || "Could not confirm preference");
            } finally {
              setBusy(false);
            }
          }}
        >
          Save across sessions
        </Button>
        <Button
          size="sm"
          variant="outline"
          disabled={busy || paused}
          onClick={async () => {
            setBusy(true);
            try {
              await memoriesApi.remove(candidate.memory_id);
              toast.success("Dismissed suggestion");
              onDecided();
            } catch (err) {
              toast.error((err as Error).message || "Could not dismiss suggestion");
            } finally {
              setBusy(false);
            }
          }}
        >
          Dismiss
        </Button>
      </div>
    </div>
  );
}
