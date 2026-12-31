import type { Message, Person } from "@/lib/api";
import { time } from "@/lib/format/times";
import { nameOf } from "@/lib/format/avatars";
import { MessageSquare } from "lucide-react";

export function ThreadSummaryBar({
  message,
  people,
  unread,
  onOpen,
}: {
  message: Message;
  people: Person[];
  unread?: boolean;
  onOpen: (m: Message) => void;
}) {
  const count = message.reply_count ?? 0;
  if (count <= 0) return null;
  const lastAuthor = message.last_reply_by
    ? message.last_reply_by.startsWith("agent")
      ? "Agent"
      : nameOf(people, message.last_reply_by)
    : null;
  return (
    <button
      type="button"
      className="thread-summary-bar"
      data-testid={`thread-summary-${message.message_id}`}
      onClick={() => onOpen(message)}
    >
      <MessageSquare size={12} style={{ color: "var(--brand-accent)" }} />
      <strong>
        {count} {count === 1 ? "reply" : "replies"}
      </strong>
      {lastAuthor && (
        <span className="lbl">
          Last reply by {lastAuthor}
          {message.last_reply_at ? ` · ${time(message.last_reply_at)}` : ""}
        </span>
      )}
      {unread && <span className="unread-dot" aria-label="Unread replies" />}
    </button>
  );
}
