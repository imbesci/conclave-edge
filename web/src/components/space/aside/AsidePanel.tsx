import { Avatar } from "@/components/ui/Avatar";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { modeLabel } from "@/lib/agents/agent-modes";
import type {
  Approval,
  Artifact,
  ChannelBinding,
  Message,
  RoomMemory,
  SpaceDetail,
  SpaceTaskSummary,
} from "@/lib/api";
import { cn } from "@/lib/utils";
import { CheckCircle2, UserPlus } from "lucide-react";
import type { RefObject, Dispatch, SetStateAction, JSX } from "react";
import { PinnedMemoriesSection } from "./PinnedMemoriesSection";
import { CalculatorsSection } from "./CalculatorsSection";
import { PendingApprovalsSection } from "./PendingApprovalsSection";
import { useAsideActions } from "./hooks/useAsideActions";
import type { AsideTab } from "./aside-types";

export function runTitle(t: SpaceTaskSummary): string {
  const asked = (t.prompt ?? "").replace(/\s+/g, " ").trim();
  if (asked) return asked;
  const mode = modeLabel(t.agent_role);
  return mode === "Auto" ? "Agent run" : `${mode} run`;
}
type WaitingQuestionsSectionProps = {
  questions: Message[];
  onShowMessage: ((messageId: string) => void) | undefined;
};
export function WaitingQuestionsSection({ questions, onShowMessage }: WaitingQuestionsSectionProps) {
  return (
    <section className="sidecard-sec" aria-label="Waiting for an answer">
      <div className="sidecard-head">
        <span className="sidecard-title sidecard-title-warn">Waiting for an answer · {questions.length}</span>
      </div>
      <div className="sidecard-list">
        {questions.map((q) => (
          <div key={q.message_id} className="approval-card is-compact" style={{ fontSize: 13 }}>
            <div style={{ overflowWrap: "anywhere" }}>{String(q.body.spec?.question ?? "")}</div>
            <button type="button" className="link-btn" onClick={() => onShowMessage?.(q.message_id)}>
              Show in chat
            </button>
          </div>
        ))}
      </div>
    </section>
  );
}
type PeopleSectionProps = {
  space: SpaceDetail;
  onOpenInvite: () => void;
  closed: boolean;
  onlineIds: Set<string>;
};
export function PeopleSection({ space, onOpenInvite, closed, onlineIds }: PeopleSectionProps) {
  return (
    <section className="sidecard-sec" aria-label="People">
      <div className="sidecard-head">
        <span className="sidecard-title">People · {space.people.length}</span>
        {space.kind === "private" && !closed && (
          <button
            type="button"
            className="icon-tiny"
            title="Invite people"
            aria-label="Invite people"
            onClick={onOpenInvite}
          >
            <UserPlus size={13} />
          </button>
        )}
      </div>
      <div className="sidecard-list">
        {space.people.map((p) => (
          <div key={p.principal_id} className="aside-person-row">
            <Avatar pid={p.principal_id} name={p.display_name} />
            <div style={{ minWidth: 0, flex: 1 }}>
              <div className="truncate" style={{ fontSize: 12.5, fontWeight: 500 }}>
                {p.display_name}
              </div>
            </div>
            {onlineIds.has(p.principal_id) && (
              <span className="dot done" title="Viewing now" aria-label="Online" />
            )}
          </div>
        ))}
      </div>
    </section>
  );
}
type LinkedChannelsSectionProps = {
  bindings: ChannelBinding[];
  closed: boolean;
  confirmLink: (bindingId: string, externalUserId: string) => Promise<void>;
};
export function LinkedChannelsSection({ bindings, closed, confirmLink }: LinkedChannelsSectionProps) {
  return (
    <section className="sidecard-sec" aria-label="Linked channels">
      <div className="sidecard-head">
        <span className="sidecard-title">Linked channels</span>
      </div>
      <div className="sidecard-list">
        {bindings.map((b) => (
          <div key={b.binding_id} className="sidecard-bridge-card">
            <div style={{ display: "flex", alignItems: "center", gap: 6, minWidth: 0 }}>
              <Badge variant="outline" className="shrink-0">
                {b.provider}
              </Badge>
              <strong style={{ fontSize: 12.5, minWidth: 0, overflowWrap: "anywhere" }}>
                {b.external_channel_name || b.external_channel_id}
              </strong>
            </div>
            {!closed &&
              (b.my_pending_links ?? []).map((extId) => (
                <div
                  key={extId}
                  style={{
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: 6,
                    marginTop: 6,
                  }}
                >
                  <span className="lbl">Confirm link: {extId}</span>
                  <Button size="sm" variant="accent" onClick={() => void confirmLink(b.binding_id, extId)}>
                    <CheckCircle2 size={12} /> Confirm
                  </Button>
                </div>
              ))}
          </div>
        ))}
      </div>
    </section>
  );
}
type RecentRunsSectionProps = {
  onOpenTask: (taskId: string) => void;
  activeTasks: SpaceTaskSummary[];
  allRecentTasks: SpaceTaskSummary[];
};
export function RecentRunsSection({ onOpenTask, activeTasks, allRecentTasks }: RecentRunsSectionProps) {
  return (
    <section className="sidecard-sec" aria-label="Runs">
      <div className="sidecard-head">
        <span className="sidecard-title">Recent runs</span>
        {activeTasks.length > 0 && (
          <span className="lbl" style={{ color: "var(--accent-ink)" }}>
            {activeTasks.length} running
          </span>
        )}
      </div>
      {allRecentTasks.length > 0 ? (
        <div className="sidecard-list">
          {allRecentTasks.map((t) => {
            const live = !["done", "completed", "failed", "cancelled", "canceled"].includes(t.status);
            return (
              <button
                key={t.task_id}
                type="button"
                className="sidecard-run-row"
                title={t.prompt ?? undefined}
                onClick={() => onOpenTask(t.task_id)}
              >
                <span className={cn("dot", live ? "running" : t.status === "failed" ? "failed" : "done")} />
                <span className="truncate" style={{ flex: 1, textAlign: "left" }}>
                  {runTitle(t)}
                </span>
                {(live || t.status === "failed") && (
                  <span className="lbl">{live ? "running" : "failed"}</span>
                )}
              </button>
            );
          })}
        </div>
      ) : (
        <div className="sidecard-empty">No agent runs in this space yet.</div>
      )}
    </section>
  );
}
type AsidePanelProps = {
  space: SpaceDetail;
  memories: RoomMemory[];
  questions: Message[];
  onShowMessage: ((messageId: string) => void) | undefined;
  bindings: ChannelBinding[];
  onOpenTask: (taskId: string) => void;
  onOpenInvite: () => void;
  onApprovalsChanged: () => void;
  closed: boolean;
  canCalculators: boolean;
  canPinnedMemory: boolean;
  canChatBridges: boolean;
  tab: AsideTab;
  asideScrollRef: RefObject<HTMLDivElement | null>;
  highlightedNoteId: string | null;
  roomScenarios: Artifact[];
  pendingApprovals: Approval[];
  onlineIds: Set<string>;
  activeTasks: SpaceTaskSummary[];
  allRecentTasks: SpaceTaskSummary[];
  pinFormOpen: boolean;
  setPinFormOpen: Dispatch<SetStateAction<boolean>>;
  newPin: {
    pinTitle: string;
    setPinTitle: Dispatch<SetStateAction<string>>;
    pinBody: string;
    setPinBody: Dispatch<SetStateAction<string>>;
    pinning: boolean;
    createPin: (e: React.FormEvent) => Promise<void>;
  };
  calcHeadingRef: RefObject<HTMLSpanElement | null>;
  removingScenarioId: string | null;
  asideActions: ReturnType<typeof useAsideActions>;
  renderFilesSection: (limit?: number) => JSX.Element;
  setScenarioPickerOpen: Dispatch<SetStateAction<boolean>>;
};
type AsidePanelBodyProps = { props: AsidePanelProps };

type AsideOverviewProps = { props: AsidePanelBodyProps["props"] };

function AsideOverview({ props }: AsideOverviewProps) {
  const {
    space,
    memories,
    questions,
    onShowMessage,
    bindings,
    onOpenInvite,
    onApprovalsChanged,
    closed,
    canCalculators,
    canPinnedMemory,
    canChatBridges,
    highlightedNoteId,
    roomScenarios,
    pendingApprovals,
    onlineIds,
    pinFormOpen,
    setPinFormOpen,
    newPin,
    calcHeadingRef,
    removingScenarioId,
    renderFilesSection,
    setScenarioPickerOpen,
    asideActions,
  } = props;
  const { deletePin, removeScenario, confirmLink } = asideActions;
  return (
    <>
      {pendingApprovals.length > 0 && (
        <PendingApprovalsSection
          space={space}
          onApprovalsChanged={onApprovalsChanged}
          pendingApprovals={pendingApprovals}
        />
      )}

      {questions.length > 0 && (
        <WaitingQuestionsSection questions={questions} onShowMessage={onShowMessage} />
      )}

      {renderFilesSection(5)}

      {canCalculators && (
        <CalculatorsSection
          closed={closed}
          calcHeadingRef={calcHeadingRef}
          setScenarioPickerOpen={setScenarioPickerOpen}
          removingScenarioId={removingScenarioId}
          roomScenarios={roomScenarios}
          removeScenario={removeScenario}
        />
      )}

      {canPinnedMemory && (
        <PinnedMemoriesSection
          memories={memories}
          closed={closed}
          highlightedNoteId={highlightedNoteId}
          pinFormOpen={pinFormOpen}
          setPinFormOpen={setPinFormOpen}
          newPin={newPin}
          deletePin={deletePin}
        />
      )}

      {space.kind !== "personal" && (
        <PeopleSection space={space} onOpenInvite={onOpenInvite} closed={closed} onlineIds={onlineIds} />
      )}

      {canChatBridges && bindings.length > 0 && (
        <LinkedChannelsSection bindings={bindings} closed={closed} confirmLink={confirmLink} />
      )}
    </>
  );
}

function AsidePanelBody({ props }: AsidePanelBodyProps) {
  const { onOpenTask, tab, asideScrollRef, activeTasks, allRecentTasks, renderFilesSection } = props;
  return (
    <div
      ref={asideScrollRef}
      id={`aside-panel-${tab}`}
      className="aside-scroll"
      role="tabpanel"
      aria-labelledby={`aside-tab-${tab}`}
      tabIndex={0}
    >
      {tab === "overview" && <AsideOverview props={props} />}

      {tab === "files" && renderFilesSection()}

      {tab === "runs" && (
        <RecentRunsSection
          onOpenTask={onOpenTask}
          activeTasks={activeTasks}
          allRecentTasks={allRecentTasks}
        />
      )}
    </div>
  );
}

export function AsidePanel(props: AsidePanelProps) {
  return <AsidePanelBody props={props} />;
}
