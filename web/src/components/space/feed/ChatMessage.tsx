import { Avatar } from "@/components/ui/Avatar";
import type { Message, Artifact, RoomMemory } from "@/lib/api";
import { cn } from "@/lib/utils";
import { time } from "@/lib/format/times";
import { AlertTriangle, FileText, GitBranch, Pin } from "lucide-react";
import type { JSX } from "react";
import { ActBtn } from "./ActBtn";
import { AttachmentList } from "./AttachmentList";

type ChatMessageBodyProps = {
  message: Message;
  files: Artifact[];
  pinnedMemory: RoomMemory | undefined;
  inThread: boolean;
  onOpenArtifact: ((artifactId: string) => void) | undefined;
  onPin: ((message: Message) => void) | undefined;
  onUnpin: ((memoryId: string) => void) | undefined;
  onDiverge: ((message: Message) => void) | undefined;
  displayName: string;
  replyBtn: JSX.Element | null;
  threadBar: JSX.Element | null;
  text: string;
  attachedArtifactId: string | undefined;
  attachedName: string | undefined;
  showChatActions: boolean;
};
function ChatMessageBody({
  message,
  files,
  pinnedMemory,
  inThread,
  onOpenArtifact,
  onPin,
  onUnpin,
  onDiverge,
  displayName,
  replyBtn,
  threadBar,
  text,
  attachedArtifactId,
  attachedName,
  showChatActions,
}: ChatMessageBodyProps) {
  return (
    <div className="msg-chat-body">
      <div className="msg-chat-meta">
        <strong>{displayName}</strong>
        <span className="lbl">{time(message.created_at)}</span>
      </div>
      {Boolean(message.body?.error) && (
        <div className="alert-box" style={{ marginBottom: 6 }}>
          <AlertTriangle size={13} style={{ marginRight: 5 }} />
          {String(message.body.error)}
        </div>
      )}
      {text && <div className="msg-chat-text">{text}</div>}
      {attachedArtifactId && onOpenArtifact && (
        <button
          type="button"
          className="chip"
          title={attachedName || "Open attachment"}
          style={{ marginTop: 6 }}
          onClick={() => onOpenArtifact(attachedArtifactId)}
        >
          <FileText size={12} />
          <span>{attachedName || "Open attachment"}</span>
        </button>
      )}
      <AttachmentList attachments={message.body?.attachments} files={files} onOpenArtifact={onOpenArtifact} />
      {threadBar}
      {showChatActions && (
        <div className="msg-chat-actions">
          {replyBtn}
          {onPin && (
            <ActBtn
              icon={<Pin size={13} />}
              label={pinnedMemory ? "Pinned" : "Pin"}
              title={pinnedMemory ? "Pinned for the agents. Click to unpin." : "Pin for the agents"}
              active={Boolean(pinnedMemory)}
              onClick={() => (pinnedMemory && onUnpin ? onUnpin(pinnedMemory.memory_id) : onPin(message))}
            />
          )}
          {!inThread && onDiverge && (
            <ActBtn
              icon={<GitBranch size={13} />}
              label="Branch into a new chat"
              onClick={() => onDiverge(message)}
            />
          )}
        </div>
      )}
    </div>
  );
}
type ChatMessageProps = {
  message: Message;
  files: Artifact[];
  pinnedMemory: RoomMemory | undefined;
  focused: boolean | undefined;
  inThread: boolean;
  onOpenArtifact: ((artifactId: string) => void) | undefined;
  onPin: ((message: Message) => void) | undefined;
  onUnpin: ((memoryId: string) => void) | undefined;
  onDiverge: ((message: Message) => void) | undefined;
  isMe: boolean;
  displayName: string;
  replyBtn: JSX.Element | null;
  threadBar: JSX.Element | null;
  text: string;
  attachedArtifactId: string | undefined;
  attachedName: string | undefined;
  showChatActions: boolean;
};
export function ChatMessage({
  message,
  files,
  pinnedMemory,
  focused,
  inThread,
  onOpenArtifact,
  onPin,
  onUnpin,
  onDiverge,
  isMe,
  displayName,
  replyBtn,
  threadBar,
  text,
  attachedArtifactId,
  attachedName,
  showChatActions,
}: ChatMessageProps) {
  return (
    <div
      id={inThread ? undefined : `msg-${message.message_id}`}
      className={cn("msg-chat", isMe && "is-me", inThread && "in-thread", focused && "msg-focus-ring")}
    >
      <Avatar pid={message.author} name={displayName} />
      <ChatMessageBody
        message={message}
        files={files}
        pinnedMemory={pinnedMemory}
        inThread={inThread}
        onOpenArtifact={onOpenArtifact}
        onPin={onPin}
        onUnpin={onUnpin}
        onDiverge={onDiverge}
        displayName={displayName}
        replyBtn={replyBtn}
        threadBar={threadBar}
        text={text}
        attachedArtifactId={attachedArtifactId}
        attachedName={attachedName}
        showChatActions={showChatActions}
      />
    </div>
  );
}
