import { MessageSquare } from "lucide-react";

import {
  formatModelShortName,
  THINKING_LABELS,
  type Approval,
  type Artifact,
  type Message,
  type ModelsCatalog,
  type Person,
  type RoomMemory,
  type StreamDraft,
  type ThinkingLevel,
} from "@/lib/api";
import type { AgentQuestion } from "@/lib/questions/question-types";
import { time } from "@/lib/format/times";
import { nameOf } from "@/lib/format/avatars";
import type { CitationTarget } from "@/lib/citations/cite-locate";

import { QuestionCard } from "../question/QuestionCard";
import { FeedApproval } from "./FeedApproval";
import { ThreadSummaryBar } from "./ThreadSummaryBar";
import { ActBtn } from "./ActBtn";
import { AgentCard } from "./AgentCard";
import { AgentTurn } from "./AgentTurn";
import { ChatMessage } from "./ChatMessage";

type EventMessageProps = {
  message: Message;
  onOpenArtifact: ((artifactId: string) => void) | undefined;
  artifactId: string | undefined;
};

function EventMessage({ message, onOpenArtifact, artifactId }: EventMessageProps) {
  return (
    <div className="msg-event">
      <span>{String(message.body?.text ?? message.body?.event ?? "Space update")}</span>
      {artifactId && onOpenArtifact && (
        <button
          type="button"
          className="link-btn"
          style={{ marginLeft: 8 }}
          onClick={() => onOpenArtifact(artifactId)}
        >
          Open file
        </button>
      )}
      <span className="lbl" style={{ marginLeft: 8 }}>
        {time(message.created_at)}
      </span>
    </div>
  );
}

export function MessageRow({
  message,
  me,
  people,
  files,
  approvals = [],
  taskStatuses = {},
  taskDurations,
  draft,
  modelsCatalog,
  pinnedMemory,
  focused,
  threadUnread,
  inThread = false,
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
}: {
  message: Message;
  me: string;
  people: Person[];
  files: Artifact[];
  approvals?: Approval[];
  taskStatuses?: Record<string, string>;
  taskDurations?: Record<string, number>;
  draft?: StreamDraft;
  modelsCatalog?: ModelsCatalog;
  pinnedMemory?: RoomMemory;
  focused?: boolean;
  threadUnread?: boolean;
  inThread?: boolean;
  onInspectCitation?: (target: CitationTarget) => void;
  onOpenArtifact?: (artifactId: string) => void;
  onOpenThread?: (message: Message) => void;
  onOpenTask?: (taskId: string) => void;
  onCancelTask?: (taskId: string) => void;
  onPin?: (message: Message) => void;
  onUnpin?: (memoryId: string) => void;
  onShare?: (message: Message) => void;
  onDiverge?: (message: Message) => void;
  onLineage?: (message: Message) => void;
  onApprovalDecided?: (updated: Approval) => void;
  onQuestionAnswered?: () => void;
  onRerun?: (message: Message) => void;
}) {
  if (message.kind === "event") {
    const artifactId = message.body?.artifact_id as string | undefined;
    return <EventMessage message={message} onOpenArtifact={onOpenArtifact} artifactId={artifactId} />;
  }

  if (message.kind === "approval") {
    return (
      <FeedApproval
        message={message}
        approvals={approvals}
        taskStatus={message.task_id ? taskStatuses[message.task_id] : undefined}
        compact={inThread}
        onDecided={onApprovalDecided}
      />
    );
  }

  if (message.kind === "question") {
    return (
      <QuestionCard
        question={message.body as AgentQuestion}
        compact={inThread}
        onAnswered={onQuestionAnswered}
      />
    );
  }

  if (message.kind === "agent") {
    return (
      <AgentCard
        message={message}
        people={people}
        files={files}
        modelsCatalog={modelsCatalog}
        pinnedMemory={pinnedMemory}
        focused={focused}
        threadUnread={threadUnread}
        inThread={inThread}
        onInspectCitation={onInspectCitation}
        onOpenArtifact={onOpenArtifact}
        onOpenThread={onOpenThread}
        onPin={onPin}
        onUnpin={onUnpin}
        onShare={onShare}
        onDiverge={onDiverge}
        onLineage={onLineage}
        onRerun={onRerun}
      />
    );
  }

  const isMe = message.author === me;
  const displayName = String(message.body?.author_name || nameOf(people, message.author));
  const replyBtn =
    !inThread && onOpenThread ? (
      <ActBtn
        icon={<MessageSquare size={13} />}
        label={`Reply${message.reply_count ? ` (${message.reply_count})` : ""}`}
        onClick={() => onOpenThread(message)}
      />
    ) : null;
  const threadBar =
    !inThread && onOpenThread ? (
      <ThreadSummaryBar message={message} people={people} unread={threadUnread} onOpen={onOpenThread} />
    ) : null;

  if (message.kind === "task" && message.task_id) {
    const rawModel = String(message.body?.model_id || message.body?.model_used || "");
    const rawThink = String(message.body?.thinking_level || "") as ThinkingLevel | "";
    const meta = [
      rawModel ? formatModelShortName(rawModel, modelsCatalog) : "",
      rawThink && rawThink in THINKING_LABELS ? THINKING_LABELS[rawThink] : "",
    ]
      .filter(Boolean)
      .join(" · ");

    return (
      <AgentTurn
        message={message}
        files={files}
        taskStatuses={taskStatuses}
        taskDurations={taskDurations}
        draft={draft}
        focused={focused}
        inThread={inThread}
        onOpenArtifact={onOpenArtifact}
        onOpenTask={onOpenTask}
        onCancelTask={onCancelTask}
        isMe={isMe}
        displayName={displayName}
        replyBtn={replyBtn}
        threadBar={threadBar}
        meta={meta}
      />
    );
  }

  const text = String(message.body?.text ?? message.body?.prompt ?? "");
  const attachedArtifactId = message.body?.artifact_id as string | undefined;
  const attachedName = message.body?.file_name as string | undefined;
  const showChatActions = Boolean(replyBtn || onPin || (!inThread && onDiverge));

  return (
    <ChatMessage
      message={message}
      files={files}
      pinnedMemory={pinnedMemory}
      focused={focused}
      inThread={inThread}
      onOpenArtifact={onOpenArtifact}
      onPin={onPin}
      onUnpin={onUnpin}
      onDiverge={onDiverge}
      isMe={isMe}
      displayName={displayName}
      replyBtn={replyBtn}
      threadBar={threadBar}
      text={text}
      attachedArtifactId={attachedArtifactId}
      attachedName={attachedName}
      showChatActions={showChatActions}
    />
  );
}
