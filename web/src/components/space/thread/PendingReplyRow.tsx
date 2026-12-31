import { removeThreadPendingReply } from "@/lib/pending-sends";
import { nameOf } from "@/lib/utils";
import { OptimisticMessageRow } from "../feed/OptimisticMessageRow";
import type { PendingReplyRowProps } from "./thread-types";

export function PendingReplyRow({
  me,
  people,
  isPersonal,
  setText,
  chooseAudience,
  inputRef,
  setRole,
  threadReplying,
  p,
}: PendingReplyRowProps) {
  const { dispatchReply, setCheckAnswer, streamingTaskIds } = threadReplying;

  return (
    <div className="thread-msg-slot">
      <OptimisticMessageRow
        inThread
        me={me}
        displayName={nameOf(people, me)}
        text={p.text}
        createdAt={p.createdAt}
        asAgent={p.asAgent}
        status={p.status === "sent" ? "sending" : p.status}
        showStartingIndicator={!p.resolvedTaskId || !streamingTaskIds.has(p.resolvedTaskId)}
        error={p.error}
        onRetry={() => void dispatchReply(p)}
        onEdit={() => {
          removeThreadPendingReply(p.me, p.rootMessageId, p.clientId);
          if (!isPersonal) chooseAudience(p.to);
          if (p.role) setRole(p.role);
          setCheckAnswer(p.checkAnswer);
          setText((prev) => {
            if (!prev.trim()) return p.text;
            if (prev.trim() === p.text.trim()) return prev;
            return `${p.text}\n${prev}`;
          });
          window.setTimeout(() => inputRef.current?.focus(), 0);
        }}
        onDismiss={() => removeThreadPendingReply(p.me, p.rootMessageId, p.clientId)}
      />
    </div>
  );
}
