import { ThinkingState } from "@/components/affectui/thinking-state/thinking-state";
import type { SourceRef } from "@/components/viewers/markdown/Markdown";
import type { Message } from "@/lib/api";
import type { AudienceMode, ReviewRole } from "@/lib/review/review-types";
import type { PendingThreadReply } from "@/lib/rooms/pending-sends/pending-types";
import type { RefObject, Dispatch, SetStateAction } from "react";
import { PendingReplyRow } from "./PendingReplyRow";
import type { SpaceThreadDrawerProps } from "./space-thread-drawer-props";
import { useThreadContent } from "./hooks/useThreadContent";
import { ThreadReplyRow } from "./ThreadReplyRow";
import { MessageSquare } from "lucide-react";
import { LiveStreamCard } from "../feed/LiveStreamCard";
import { useThreadReplying } from "./hooks/useThreadReplying";
import { ThreadAnchorCard } from "./ThreadAnchorCard";

type ThreadAnsweringRowProps = { showAgentSteps: boolean };
export function ThreadAnsweringRow({ showAgentSteps }: ThreadAnsweringRowProps) {
  return (
    <div className="thread-msg is-agent">
      <ThinkingState
        status="thinking"
        title={showAgentSteps ? "Thinking" : "Working"}
        showTimer={false}
        collapsible={false}
        steps={
          showAgentSteps
            ? [
                {
                  id: "thread-answering",
                  label: "Agent is answering in this thread…",
                  status: "active",
                },
              ]
            : []
        }
      />
    </div>
  );
}
type ReplyRowProps = { props: SpaceThreadDrawerProps; focusedReplyId: string | null; m: Message };
export function ReplyRow({ props, focusedReplyId, m }: ReplyRowProps) {
  const {
    me,
    people,
    files,
    approvals = [],
    taskStatuses = {},
    modelsCatalog,
    pinnedByMessageId,
    streams,
    onOpenArtifact,
    onInspectCitation,
    onOpenTask,
    onCancelTask,
    onPin,
    onUnpin,
    onShare,
    onLineage,
    onApprovalDecided,
    onQuestionAnswered,
  } = props;
  return (
    <ThreadReplyRow
      me={me}
      people={people}
      files={files}
      approvals={approvals}
      taskStatuses={taskStatuses}
      modelsCatalog={modelsCatalog}
      pinnedByMessageId={pinnedByMessageId}
      streams={streams}
      onOpenArtifact={onOpenArtifact}
      onInspectCitation={onInspectCitation}
      onOpenTask={onOpenTask}
      onCancelTask={onCancelTask}
      onPin={onPin}
      onUnpin={onUnpin}
      onShare={onShare}
      onLineage={onLineage}
      onApprovalDecided={onApprovalDecided}
      onQuestionAnswered={onQuestionAnswered}
      focusedReplyId={focusedReplyId}
      m={m}
    />
  );
}
type PendingRowProps = {
  props: SpaceThreadDrawerProps;
  threadContent: ReturnType<typeof useThreadContent>;
  chooseAudience: (next: AudienceMode) => void;
  inputRef: RefObject<HTMLTextAreaElement | null>;
  setRole: Dispatch<SetStateAction<ReviewRole>>;
  threadReplying: {
    effectiveAudience: {
      to: AudienceMode;
      role: ReviewRole | null;
      triggeredByMention: boolean;
      mentions: string[];
    };
    threadMentions: {
      willAskAgent: boolean;
      mention: { start: number; query: string } | null;
      setMention: Dispatch<SetStateAction<{ start: number; query: string } | null>>;
      mentionCandidates: { key: string; label: string; detail: string }[];
      mentionIdx: number;
      setMentionIdx: Dispatch<SetStateAction<number>>;
      detectMention: (val: string, cursor: number) => void;
    };
    applyMention: (item: { label: string }) => void;
    dispatchReply: (entry: PendingThreadReply) => Promise<void>;
    checkAnswer: boolean;
    setCheckAnswer: Dispatch<SetStateAction<boolean>>;
    sendReply: () => Promise<void>;
    copyThreadLink: () => void;
    visiblePendingReplies: PendingThreadReply[];
    streamingTaskIds: Set<string>;
    unstreamedPendingIds: string[];
    showAgentSteps: boolean;
    showAnswering: boolean;
    isLongRoot: boolean;
    rootRef: (id: string) => SourceRef | null;
  };
  p: PendingThreadReply;
};
export function PendingRow({
  props,
  threadContent,
  chooseAudience,
  inputRef,
  setRole,
  threadReplying,
  p,
}: PendingRowProps) {
  const { isPersonal, setText } = threadContent;
  const { me, people } = props;
  return (
    <PendingReplyRow
      me={me}
      people={people}
      isPersonal={isPersonal}
      setText={setText}
      chooseAudience={chooseAudience}
      inputRef={inputRef}
      setRole={setRole}
      threadReplying={threadReplying}
      p={p}
    />
  );
}
type ThreadBodyProps = {
  props: SpaceThreadDrawerProps;
  threadContent: ReturnType<typeof useThreadContent>;
  setRole: Dispatch<SetStateAction<ReviewRole>>;
  threadReplying: ReturnType<typeof useThreadReplying>;
};
export function ThreadBody({ props, threadContent, setRole, threadReplying }: ThreadBodyProps) {
  const { rootMessage, files, typingInThread = [], streams, startOf, onOpenTask, onCancelTask } = props;
  const { isPersonal, showingOlder, threadAudience, threadMessages } = threadContent;
  const { rootText, rootAuthorName, chooseAudience, scrollRef } = threadAudience;
  const { inputRef, replies, loading, loadError, rootExpanded, setRootExpanded, focusedReplyId, showNewest } =
    threadMessages;
  const { visiblePendingReplies, unstreamedPendingIds, showAgentSteps, showAnswering, isLongRoot, rootRef } =
    threadReplying;
  return (
    <div ref={scrollRef} className="thread-drawer-scroll">
      <ThreadAnchorCard
        rootMessage={rootMessage}
        rootText={rootText}
        rootAuthorName={rootAuthorName}
        rootExpanded={rootExpanded}
        setRootExpanded={setRootExpanded}
        isLongRoot={isLongRoot}
        rootRef={rootRef}
      />

      {loading && <div className="lbl">Loading replies…</div>}
      {loadError && (
        <div className="alert-box" role="alert">
          {loadError}
        </div>
      )}

      {!loading &&
        !loadError &&
        replies.length === 0 &&
        visiblePendingReplies.length === 0 &&
        streams.length === 0 &&
        unstreamedPendingIds.length === 0 && (
          <div className="thread-empty-hint">
            <MessageSquare size={14} className="text-blue-500 shrink-0" />
            <div>
              {isPersonal
                ? "Ask a follow-up here without cluttering the main session. The agent sees the conversation up to this message."
                : "Discuss this with teammates or ask the agent a follow-up without cluttering the main room."}
            </div>
          </div>
        )}

      {replies.map((m) => (
        <ReplyRow key={m.message_id} props={props} focusedReplyId={focusedReplyId} m={m} />
      ))}

      {showingOlder && (
        <button
          type="button"
          className="link-btn"
          style={{ alignSelf: "center", padding: "6px 0" }}
          onClick={() => void showNewest()}
        >
          There are newer replies · Show the newest
        </button>
      )}

      {visiblePendingReplies.map((p) => (
        <PendingRow
          key={p.clientId}
          props={props}
          threadContent={threadContent}
          chooseAudience={chooseAudience}
          inputRef={inputRef}
          setRole={setRole}
          threadReplying={threadReplying}
          p={p}
        />
      ))}

      {streams.map((draft) => (
        <LiveStreamCard
          key={draft.task_id}
          draft={draft}
          files={files}
          startedAt={startOf?.(draft.task_id)}
          showSteps={!replies.some((m) => m.kind === "task" && m.task_id === draft.task_id)}
          onOpenTask={onOpenTask}
          onCancel={onCancelTask}
        />
      ))}

      {showAnswering && <ThreadAnsweringRow showAgentSteps={showAgentSteps} />}

      {typingInThread.length > 0 && (
        <div className="lbl" style={{ padding: "2px 4px", fontSize: 11.5 }} data-testid="thread-typing">
          {typingInThread.map((p) => p.display_name).join(", ")} {typingInThread.length === 1 ? "is" : "are"}{" "}
          typing…
        </div>
      )}
    </div>
  );
}
