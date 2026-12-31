import type { InboxData, InboxMention } from "@/lib/api/types/inbox";
import { type Dispatch, type SetStateAction, useState } from "react";

import type { InboxAlert } from "@/lib/api";
import { dateTime } from "@/lib/format/times";
import type { AgentQuestion } from "@/lib/questions/question-types";
import { CitationDrawer, type CitationTarget } from "../viewers/citation/CitationDrawer";
import { DiffDrawer } from "../viewers/diff/DiffDrawer";
import { type DiffRequest } from "../viewers/diff/diff-types";
import { LineageModal } from "../viewers/lineage/LineageModal";
import { Page } from "../ui/Page";
import type { InboxFilter } from "./inbox-types";
import { useInboxData } from "./useInboxData";
import { InboxFilters } from "./InboxFilters";
import { ApprovalsSection } from "./ApprovalsSection";
import { Row } from "./Row";
import { QuestionsSection } from "./QuestionsSection";
import { AlertsSection } from "./AlertsSection";
import { InboxNotices } from "./InboxNotices";
import { readInboxLists } from "./read-inbox-lists";

type InboxViewProps = {
  focusApprovalId?: string;
  onOpenSpace: (spaceId: string) => void;
  onOpenTask?: (taskId: string) => void;
  onApprovalsChanged?: () => void;
  onNotificationsChanged?: () => void;
};

type MentionsSectionProps = {
  onOpenSpace: (spaceId: string) => void;
  mentions: InboxMention[];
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

type InboxFilterBarProps = {
  alerts: InboxAlert[];
  mentions: InboxMention[];
  approvalTotal: number;
  openQuestions: number;
  totalCount: number;
  filter: InboxFilter;
  setFilter: Dispatch<SetStateAction<InboxFilter>>;
};

function InboxFilterBar({
  alerts,
  mentions,
  approvalTotal,
  openQuestions,
  totalCount,
  filter,
  setFilter,
}: InboxFilterBarProps) {
  return (
    <InboxFilters
      alerts={alerts}
      mentions={mentions}
      approvalTotal={approvalTotal}
      openQuestions={openQuestions}
      totalCount={totalCount}
      filter={filter}
      setFilter={setFilter}
    />
  );
}

type InboxApprovalsProps = {
  props: InboxViewProps;
  inboxData: {
    data: InboxData | undefined;
    setQuestions: (change: (questions: AgentQuestion[]) => AgentQuestion[]) => void;
    loading: boolean;
    loadFailed: boolean;
    newCount: number;
    setNewCount: Dispatch<SetStateAction<number>>;
    settling: boolean;
    load: () => Promise<void>;
    settledNotice: string | null;
    setSettledNotice: Dispatch<SetStateAction<string | null>>;
  };
  filter: "approvals" | "all";
  inboxLists: ReturnType<typeof readInboxLists>;
};

function InboxApprovals({ props, inboxData, filter, inboxLists }: InboxApprovalsProps) {
  const {
    approvals,
    featureRequests,
    calculatorPromotions,
    pageShares,
    widgetShares,
    memoryChangeRequests,
    memorySharesPending,
    memoryGraduationReady,
  } = inboxLists;
  const { onOpenSpace, onApprovalsChanged } = props;
  return (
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
  );
}

type InboxQuestionsProps = {
  onOpenSpace: (spaceId: string) => void;
  onApprovalsChanged: (() => void) | undefined;
  onNotificationsChanged: (() => void) | undefined;
  setQuestions: (change: (questions: AgentQuestion[]) => AgentQuestion[]) => void;
  settling: boolean;
  questions: AgentQuestion[];
  filter: "all" | "questions";
};

function InboxQuestions({
  onOpenSpace,
  onApprovalsChanged,
  onNotificationsChanged,
  setQuestions,
  settling,
  questions,
  filter,
}: InboxQuestionsProps) {
  return (
    <QuestionsSection
      onOpenSpace={onOpenSpace}
      onApprovalsChanged={onApprovalsChanged}
      onNotificationsChanged={onNotificationsChanged}
      setQuestions={setQuestions}
      settling={settling}
      questions={questions}
      filter={filter}
    />
  );
}

type InboxDiffProps = {
  setCitation: Dispatch<SetStateAction<CitationTarget | null>>;
  diffReq: DiffRequest;
  setDiffReq: Dispatch<SetStateAction<DiffRequest | null>>;
};

function InboxDiff({ setCitation, diffReq, setDiffReq }: InboxDiffProps) {
  return (
    <DiffDrawer
      request={diffReq}
      onClose={() => setDiffReq(null)}
      onInspectCitation={(t) => {
        setDiffReq(null);
        setCitation({ source: t.source, messageId: t.messageId, taskId: t.taskId });
      }}
    />
  );
}

export function InboxView(props: InboxViewProps) {
  const { focusApprovalId, onOpenSpace, onApprovalsChanged, onNotificationsChanged } = props;
  const inboxData = useInboxData(focusApprovalId, onNotificationsChanged);
  const { data, setQuestions, loading, loadFailed, settling, load, settledNotice, setSettledNotice } =
    inboxData;
  const inboxLists = readInboxLists(data);
  const { alerts, mentions, approvalTotal, questions, openQuestions, totalCount } = inboxLists;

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
        <InboxFilterBar
          alerts={alerts}
          mentions={mentions}
          approvalTotal={approvalTotal}
          openQuestions={openQuestions}
          totalCount={totalCount}
          filter={filter}
          setFilter={setFilter}
        />
      )}

      <InboxNotices
        data={data}
        loading={loading}
        loadFailed={loadFailed}
        load={load}
        settledNotice={settledNotice}
        setSettledNotice={setSettledNotice}
        totalCount={totalCount}
      />

      {showApprovals && approvalTotal > 0 && (
        <InboxApprovals props={props} inboxData={inboxData} filter={filter} inboxLists={inboxLists} />
      )}

      {showQuestions && questions.length > 0 && (
        <InboxQuestions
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
      {diffReq && <InboxDiff setCitation={setCitation} diffReq={diffReq} setDiffReq={setDiffReq} />}
      {lineageId && <LineageModal messageId={lineageId} onClose={() => setLineageId(null)} />}
    </Page>
  );
}
