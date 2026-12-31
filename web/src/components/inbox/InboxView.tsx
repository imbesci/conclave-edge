import { ExternalLink, Inbox } from "lucide-react";
import { type Dispatch, type SetStateAction, useState } from "react";

import { type InboxAlert } from "@/lib/api";
import { type FeatureChangeRequest } from "@/lib/account/feature-flags";
import type { PageShare } from "@/lib/pages/pages-api";
import { type CalculatorPromotion } from "@/lib/calculators/library-types";
import {
  type MemoryChangeRequest,
  type MemoryGraduationReady,
  type MemoryShare,
} from "@/lib/memories/memory-types";
import { dateTime } from "@/lib/format/times";
import type { AgentQuestion } from "@/lib/questions/question-types";
import { QuestionCard } from "../space/question/QuestionCard";
import { Button } from "../ui/Button";
import { CitationDrawer, type CitationTarget } from "../viewers/citation/CitationDrawer";
import { DiffDrawer } from "../viewers/diff/DiffDrawer";
import { type DiffRequest } from "../viewers/diff/diff-types";
import { LineageModal } from "../viewers/lineage/LineageModal";
import { Page } from "../ui/Page";
import type { InboxFilter } from "./inbox-types";
import { useInboxData } from "./useInboxData";
import { InboxFilters } from "./InboxFilters";
import { InboxLoadProblem } from "./InboxLoadProblem";
import { ApprovalsSection } from "./ApprovalsSection";
import { Row } from "./Row";

type InboxViewProps = {
  focusApprovalId?: string;
  onOpenSpace: (spaceId: string) => void;
  onOpenTask?: (taskId: string) => void;
  onApprovalsChanged?: () => void;
  onNotificationsChanged?: () => void;
};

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
  const inboxData = useInboxData(focusApprovalId, onNotificationsChanged);
  const { data, setQuestions, loading, loadFailed, settling, load, settledNotice, setSettledNotice } =
    inboxData;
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
          inboxData={inboxData}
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

function MadeButton({ onClick }: { onClick: () => void }) {
  return (
    <Button size="sm" variant="ghost" title="See the sources and steps behind it" onClick={onClick}>
      How it was made
    </Button>
  );
}
