import { Button } from "@/components/ui/Button";
import type { Message, Artifact, Approval, StreamDraft } from "@/lib/api";
import { Link2, MessageSquare, X } from "lucide-react";
import { ChatRunSwimlane } from "../run-swimlane/ChatRunSwimlane";
import { useThreadMessages } from "./hooks/useThreadMessages";

type ThreadTitleProps = {
  spaceKind: "personal" | "private" | "division" | undefined;
  spaceEpoch: number | undefined;
  rootMessage: Message;
  isPersonal: boolean;
  replies: Message[];
  hiddenFrom: { principal_id: string; display_name: string }[];
  threadNotice: string;
};
export function ThreadTitle({
  spaceKind,
  spaceEpoch,
  rootMessage,
  isPersonal,
  replies,
  hiddenFrom,
  threadNotice,
}: ThreadTitleProps) {
  return (
    <div style={{ minWidth: 0 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
        <MessageSquare size={14} className="text-blue-500 shrink-0" />
        <strong>Thread</strong>
        {replies.length > 0 && (
          <span className="lbl">
            {replies.length} {replies.length === 1 ? "reply" : "replies"}
          </span>
        )}
      </div>
      <div className="lbl" style={{ fontSize: 11, marginTop: 1 }}>
        {isPersonal
          ? "Agent sees context up to this message"
          : hiddenFrom.length > 0 ||
              Boolean(threadNotice) ||
              (spaceKind === "private" && spaceEpoch != null && rootMessage.epoch < spaceEpoch)
            ? "Replies stay here · started before a room membership change"
            : "Replies stay here · agent sees context up to this message"}
      </div>
    </div>
  );
}
type ThreadHeaderActionsProps = {
  me: string;
  files: Artifact[];
  approvals: Approval[];
  taskStatuses: Record<string, string>;
  streams: StreamDraft[];
  onClose: () => void;
  onOpenTask: ((taskId: string) => void) | undefined;
  onCancelTask: ((taskId: string) => void) | undefined;
  onTaskLineage: ((taskId: string) => void) | undefined;
  replies: Message[];
  loadError: string | null;
  copyThreadLink: () => void;
};
export function ThreadHeaderActions({
  me,
  files,
  approvals,
  taskStatuses,
  streams,
  onClose,
  onOpenTask,
  onCancelTask,
  onTaskLineage,
  replies,
  loadError,
  copyThreadLink,
}: ThreadHeaderActionsProps) {
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 2 }}>
      {!loadError && (
        <ChatRunSwimlane
          inThread
          me={me}
          messages={replies}
          streams={streams}
          taskStatuses={taskStatuses}
          approvals={approvals}
          files={files}
          onOpenTask={onOpenTask}
          onCancelTask={onCancelTask}
          onLineage={onTaskLineage}
        />
      )}
      <Button
        size="icon"
        variant="ghost"
        title="Copy thread link"
        aria-label="Copy thread link"
        onClick={copyThreadLink}
      >
        <Link2 size={13} />
      </Button>
      <Button size="icon" variant="ghost" aria-label="Close thread" onClick={onClose}>
        <X size={14} />
      </Button>
    </div>
  );
}
type ThreadDrawerHeadProps = {
  me: string;
  spaceKind: "personal" | "private" | "division" | undefined;
  spaceEpoch: number | undefined;
  rootMessage: Message;
  files: Artifact[];
  approvals: Approval[];
  taskStatuses: Record<string, string>;
  streams: StreamDraft[];
  onClose: () => void;
  onOpenTask: ((taskId: string) => void) | undefined;
  onCancelTask: ((taskId: string) => void) | undefined;
  onTaskLineage: ((taskId: string) => void) | undefined;
  isPersonal: boolean;
  threadNotice: string;
  threadMessages: ReturnType<typeof useThreadMessages>;
  copyThreadLink: () => void;
};
export function ThreadDrawerHead({
  me,
  spaceKind,
  spaceEpoch,
  rootMessage,
  files,
  approvals,
  taskStatuses,
  streams,
  onClose,
  onOpenTask,
  onCancelTask,
  onTaskLineage,
  isPersonal,
  threadNotice,
  threadMessages,
  copyThreadLink,
}: ThreadDrawerHeadProps) {
  const { replies, loadError, hiddenFrom } = threadMessages;

  return (
    <div className="drawer-head">
      <ThreadTitle
        spaceKind={spaceKind}
        spaceEpoch={spaceEpoch}
        rootMessage={rootMessage}
        isPersonal={isPersonal}
        replies={replies}
        hiddenFrom={hiddenFrom}
        threadNotice={threadNotice}
      />
      <ThreadHeaderActions
        me={me}
        files={files}
        approvals={approvals}
        taskStatuses={taskStatuses}
        streams={streams}
        onClose={onClose}
        onOpenTask={onOpenTask}
        onCancelTask={onCancelTask}
        onTaskLineage={onTaskLineage}
        replies={replies}
        loadError={loadError}
        copyThreadLink={copyThreadLink}
      />
    </div>
  );
}
