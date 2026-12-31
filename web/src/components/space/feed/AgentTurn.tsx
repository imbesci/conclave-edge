import { Avatar } from "@/components/ui/Avatar";
import type { Message, Artifact, StreamDraft } from "@/lib/api";
import { cn } from "@/lib/utils";
import { time } from "@/lib/format/times";
import type { JSX } from "react";
import { AttachmentList } from "./AttachmentList";
import { TaskRun } from "./TaskRun";

type AgentTurnProps = {
  message: Message;
  files: Artifact[];
  taskStatuses: Record<string, string>;
  taskDurations: Record<string, number> | undefined;
  draft: StreamDraft | undefined;
  focused: boolean | undefined;
  inThread: boolean;
  onOpenArtifact: ((artifactId: string) => void) | undefined;
  onOpenTask: ((taskId: string) => void) | undefined;
  onCancelTask: ((taskId: string) => void) | undefined;
  isMe: boolean;
  displayName: string;
  replyBtn: JSX.Element | null;
  threadBar: JSX.Element | null;
  meta: string;
};
export function AgentTurn({
  message,
  files,
  taskStatuses,
  taskDurations,
  draft,
  focused,
  inThread,
  onOpenArtifact,
  onOpenTask,
  onCancelTask,
  isMe,
  displayName,
  replyBtn,
  threadBar,
  meta,
}: AgentTurnProps) {
  return (
    <div
      id={inThread ? undefined : `msg-${message.message_id}`}
      className={cn("task-turn", focused && "msg-focus-ring")}
    >
      <div className={cn("msg-chat", isMe && "is-me")}>
        <Avatar pid={message.author} name={displayName} />
        <div className="msg-chat-body">
          <div className="msg-chat-meta">
            <strong>{displayName}</strong>
            {message.body?.by_agent ? <span className="lbl">written by an agent</span> : null}
            <span className="lbl">{time(message.created_at)}</span>
          </div>
          <div className="msg-chat-text">
            {String(message.body?.prompt || message.body?.text || "Agent task")}
          </div>
          <AttachmentList
            attachments={message.body?.attachments}
            files={files}
            onOpenArtifact={onOpenArtifact}
          />
          {(meta || replyBtn) && (
            <div className="msg-chat-actions">
              {meta && <span className="turn-model-meta">{meta}</span>}
              {replyBtn}
            </div>
          )}
          {threadBar}
        </div>
      </div>
      <TaskRun
        taskId={message.task_id!}
        startedAt={message.created_at}
        knownStatus={taskStatuses[message.task_id!]}
        knownDurationMs={taskDurations?.[message.task_id!]}
        draft={draft}
        files={files}
        inThread={inThread}
        threadRootId={message.thread_root_id}
        onOpenTask={onOpenTask}
        onCancel={onCancelTask}
      />
    </div>
  );
}
