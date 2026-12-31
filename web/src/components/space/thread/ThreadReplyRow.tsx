import type { Person, Artifact, Approval, ModelsCatalog, RoomMemory, StreamDraft, Message } from "@/lib/api";
import type { CitationTarget } from "@/lib/citations/cite-locate";
import { cn } from "@/lib/utils";
import { MessageRow } from "../feed/Feed";

type ThreadReplyRowProps = {
  me: string;
  people: Person[];
  files: Artifact[];
  approvals: Approval[];
  taskStatuses: Record<string, string>;
  modelsCatalog: ModelsCatalog | undefined;
  pinnedByMessageId: Map<string, RoomMemory> | undefined;
  streams: StreamDraft[];
  onOpenArtifact: ((artifactId: string) => void) | undefined;
  onInspectCitation: ((target: CitationTarget) => void) | undefined;
  onOpenTask: ((taskId: string) => void) | undefined;
  onCancelTask: ((taskId: string) => void) | undefined;
  onPin: ((message: Message) => void) | undefined;
  onUnpin: ((memoryId: string) => void) | undefined;
  onShare: ((message: Message) => void) | undefined;
  onLineage: ((message: Message) => void) | undefined;
  onApprovalDecided: ((updated: Approval) => void) | undefined;
  onQuestionAnswered: (() => void) | undefined;
  focusedReplyId: string | null;
  m: Message;
};
export function ThreadReplyRow({
  me,
  people,
  files,
  approvals,
  taskStatuses,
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
  focusedReplyId,
  m,
}: ThreadReplyRowProps) {
  return (
    <div
      id={`thread-msg-${m.message_id}`}
      data-message-id={m.message_id}
      data-highlighted={focusedReplyId === m.message_id ? "true" : undefined}
      className={cn("thread-msg-slot", focusedReplyId === m.message_id && "is-search-focus")}
    >
      <MessageRow
        inThread
        message={m}
        me={me}
        people={people}
        files={files}
        approvals={approvals}
        taskStatuses={taskStatuses}
        draft={m.kind === "task" ? streams.find((d) => d.task_id === m.task_id) : undefined}
        modelsCatalog={modelsCatalog}
        pinnedMemory={pinnedByMessageId?.get(m.message_id)}
        focused={focusedReplyId === m.message_id}
        onInspectCitation={onInspectCitation}
        onOpenArtifact={onOpenArtifact}
        onOpenTask={onOpenTask}
        onCancelTask={onCancelTask}
        onPin={onPin}
        onUnpin={onUnpin}
        onShare={onShare}
        onLineage={onLineage}
        onApprovalDecided={onApprovalDecided}
        onQuestionAnswered={onQuestionAnswered}
      />
    </div>
  );
}
