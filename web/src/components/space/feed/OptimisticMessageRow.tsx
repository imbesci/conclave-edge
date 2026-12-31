import { ThinkingState } from "@/components/affectui/thinking-state/thinking-state";
import { Avatar } from "@/components/ui/Avatar";
import { cn } from "@/lib/utils";
import { time } from "@/lib/format/times";
import { AlertTriangle, FileText } from "lucide-react";

export function OptimisticMessageRow({
  me,
  displayName,
  text,
  attachments = [],
  createdAt,
  asAgent = false,
  status,
  showStartingIndicator = true,
  error,
  inThread = false,
  onRetry,
  onEdit,
  onDismiss,
}: {
  me: string;
  displayName: string;
  text: string;
  attachments?: string[];
  createdAt: string;
  asAgent?: boolean;
  status: "uploading" | "sending" | "failed";
  showStartingIndicator?: boolean;
  error?: string;
  inThread?: boolean;
  onRetry: () => void;
  onEdit?: () => void;
  onDismiss: () => void;
}) {
  return (
    <div
      className={cn(
        "msg-chat is-me",
        inThread && "in-thread",
        status !== "failed" ? "is-optimistic" : "is-send-failed",
      )}
      data-testid="conclave-optimistic-message"
      data-send-status={status}
    >
      <Avatar pid={me} name={displayName} />
      <div className="msg-chat-body">
        <div className="msg-chat-meta">
          <strong>{displayName}</strong>
          <span className="lbl">
            {status === "uploading" ? "Uploading…" : status === "sending" ? "Sending…" : time(createdAt)}
          </span>
        </div>
        {text && <div className="msg-chat-text">{text}</div>}
        {attachments.length > 0 && (
          <div className="msg-attachments">
            {attachments.map((label, idx) => (
              <span key={`${label}-${idx}`} className="chip">
                <FileText size={12} />
                <span>{label}</span>
              </span>
            ))}
          </div>
        )}
        {status === "failed" && (
          <div className="msg-send-error" role="alert">
            <AlertTriangle size={13} className="shrink-0" />
            <span className="msg-send-error-text">{error || "Could not send message"}</span>
            <button type="button" className="link-btn" onClick={onRetry}>
              Retry
            </button>
            {onEdit && (
              <button type="button" className="link-btn" onClick={onEdit}>
                Edit
              </button>
            )}
            <button type="button" className="link-btn" onClick={onDismiss}>
              Dismiss
            </button>
          </div>
        )}
        {status !== "failed" && asAgent && showStartingIndicator && (
          <div className="trace-foot" style={{ marginTop: 6 }}>
            <ThinkingState
              status="thinking"
              title={status === "uploading" ? "Uploading files" : "Starting"}
              showTimer={false}
              collapsible={false}
              steps={[]}
            />
          </div>
        )}
      </div>
    </div>
  );
}
