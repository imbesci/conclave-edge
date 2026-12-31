import { forwardRef, memo, useRef, type RefObject } from "react";
import { MessageRow } from "./Feed";
import { useFeedLayout } from "./hooks/useFeedLayout";
import type { Message, Person, Artifact, Approval, StreamDraft, ModelsCatalog, RoomMemory } from "@/lib/api";
import type { CitationTarget } from "@/lib/citations/cite-locate";
import { useShowAgentSteps } from "@/lib/account/preferences";
import { cn } from "@/lib/utils";
import { type MessageFeedHandle, ROW_GAP_PX } from "./feed-types";

export const MemoMessageRow = memo(MessageRow);
export type MessageFeedListProps = {
  spaceId: string;
  feedRef: RefObject<HTMLDivElement | null>;
  messages: Message[];
  highlightedMessageId?: string | null;
  firstUnreadMessageId?: string | null;
  isThreadUnread?: (message: Message) => boolean;
  me: string;
  people: Person[];
  files: Artifact[];
  approvals: Approval[];
  taskStatuses: Record<string, string>;
  taskDurations?: Record<string, number>;
  drafts: Record<string, StreamDraft>;
  modelsCatalog?: ModelsCatalog;
  pinnedByMessageId: Map<string, RoomMemory>;
  onNearTop?: () => void;
  onNearBottom?: () => void;
  onFollowChange?: (following: boolean) => void;
  onInspectCitation: (target: CitationTarget) => void;
  onOpenArtifact: (artifactId: string) => void;
  onOpenThread: (message: Message) => void;
  onOpenTask: (taskId: string) => void;
  onCancelTask: (taskId: string) => void;
  onPin?: (message: Message) => void;
  onUnpin?: (memoryId: string) => void;
  onShare: (message: Message) => void;
  onDiverge?: (message: Message) => void;
  onLineage: (message: Message) => void;
  onApprovalDecided: (updated: Approval) => void;
  onQuestionAnswered?: () => void;
  onRerun?: (message: Message) => void;
};
type MessageRowsProps = {
  props: MessageFeedListProps;
  showAgentSteps: boolean;
  feedLayout: ReturnType<typeof useFeedLayout>;
};

type MessageSlotProps = {
  props: MessageRowsProps["props"];
  registerSlot: (messageId: string) => (el: HTMLDivElement | null) => void;
  absIdx: number;
  m: Message;
  isHighlighted: boolean;
  isLastWithLiveStream: boolean;
  slotPaddingBottom: 0 | 6 | 20;
};

function MessageSlot({
  props,
  registerSlot,
  absIdx,
  m,
  isHighlighted,
  isLastWithLiveStream,
  slotPaddingBottom,
}: MessageSlotProps) {
  const {
    firstUnreadMessageId,
    isThreadUnread,
    me,
    people,
    files,
    approvals,
    taskStatuses,
    taskDurations,
    drafts,
    modelsCatalog,
    pinnedByMessageId,
    onInspectCitation,
    onOpenArtifact,
    onOpenThread,
    onOpenTask,
    onCancelTask,
    onPin,
    onUnpin,
    onShare,
    onDiverge,
    onLineage,
    onApprovalDecided,
    onQuestionAnswered,
    onRerun,
  } = props;
  return (
    <div
      ref={registerSlot(m.message_id)}
      data-index={absIdx}
      data-message-id={m.message_id}
      data-highlighted={isHighlighted ? "true" : undefined}
      data-task-streaming={isLastWithLiveStream ? "true" : undefined}
      style={{ paddingBottom: slotPaddingBottom, minWidth: 0 }}
    >
      <div className={cn("feed-msg-wrap", isHighlighted && "is-search-focus")}>
        {firstUnreadMessageId === m.message_id && (
          <div
            className="new-messages-divider"
            role="separator"
            aria-label="New messages"
            data-testid="new-messages-divider"
          >
            <span>New messages</span>
          </div>
        )}
        <MemoMessageRow
          message={m}
          me={me}
          people={people}
          files={files}
          approvals={approvals}
          taskStatuses={taskStatuses}
          taskDurations={taskDurations}
          draft={m.kind === "task" && m.task_id ? drafts[m.task_id] : undefined}
          modelsCatalog={modelsCatalog}
          pinnedMemory={pinnedByMessageId.get(m.message_id)}
          focused={isHighlighted}
          threadUnread={isThreadUnread?.(m)}
          onInspectCitation={onInspectCitation}
          onOpenArtifact={onOpenArtifact}
          onOpenThread={onOpenThread}
          onOpenTask={onOpenTask}
          onCancelTask={onCancelTask}
          onPin={onPin}
          onUnpin={onUnpin}
          onShare={onShare}
          onDiverge={onDiverge}
          onLineage={onLineage}
          onApprovalDecided={onApprovalDecided}
          onQuestionAnswered={onQuestionAnswered}
          onRerun={onRerun}
        />
      </div>
    </div>
  );
}

function MessageRows({ props, showAgentSteps, feedLayout }: MessageRowsProps) {
  const { messages, highlightedMessageId, drafts } = props;
  const { registerSlot, renderIndices } = feedLayout;
  return (
    <>
      {renderIndices.map((absIdx) => {
        const m = messages[absIdx]!;
        const isHighlighted = highlightedMessageId === m.message_id;
        const nextMsg = messages[absIdx + 1];
        const isFollowedByOwnAnswer =
          m.kind === "task" &&
          Boolean(m.task_id) &&
          nextMsg?.kind === "agent" &&
          nextMsg.task_id === m.task_id;
        const isLastWithLiveStream =
          absIdx === messages.length - 1 &&
          m.kind === "task" &&
          Boolean(m.task_id && (drafts[m.task_id]?.text || drafts[m.task_id]?.steers.length));
        const slotPaddingBottom = isLastWithLiveStream
          ? 0
          : isFollowedByOwnAnswer && showAgentSteps
            ? 6
            : ROW_GAP_PX;
        return (
          <MessageSlot
            key={m.message_id}
            props={props}
            registerSlot={registerSlot}
            absIdx={absIdx}
            m={m}
            isHighlighted={isHighlighted}
            isLastWithLiveStream={isLastWithLiveStream}
            slotPaddingBottom={slotPaddingBottom}
          />
        );
      })}
    </>
  );
}

export const MessageFeedList = forwardRef<MessageFeedHandle, MessageFeedListProps>(
  function MessageFeedList(props, ref) {
    const { spaceId, feedRef, messages, onNearTop, onNearBottom, onFollowChange } = props;
    const showAgentSteps = useShowAgentSteps();
    const callbacksRef = useRef({ onNearTop, onNearBottom, onFollowChange });
    callbacksRef.current = { onNearTop, onNearBottom, onFollowChange };
    const feedLayout = useFeedLayout({
      spaceId,
      feedRef,
      messages,
      ref,
      callbacksRef,
    });
    const { virtualized, stackRef, topSpacer, bottomSpacer, renderIndices } = feedLayout;
    return (
      <div
        ref={stackRef}
        className="feed-list-stack"
        data-virtualized={virtualized ? "true" : "false"}
        data-total-messages={messages.length}
        data-rendered-messages={renderIndices.length}
        style={{ display: "flex", flexDirection: "column", width: "100%", minWidth: 0 }}
      >
        {topSpacer > 0 && (
          <div
            style={{ height: topSpacer, flexShrink: 0 }}
            aria-hidden="true"
            data-testid="feed-top-spacer"
          />
        )}

        <MessageRows props={props} showAgentSteps={showAgentSteps} feedLayout={feedLayout} />

        {bottomSpacer > 0 && (
          <div
            style={{ height: bottomSpacer, flexShrink: 0 }}
            aria-hidden="true"
            data-testid="feed-bottom-spacer"
          />
        )}
      </div>
    );
  },
);
