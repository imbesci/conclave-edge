import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import type { NotificationItem } from "@/lib/notifications/notification-types";
import { cn } from "@/lib/utils";
import { dateTime } from "@/lib/format/times";
import {
  Check,
  Circle,
  Trash2,
  AlertTriangle,
  AtSign,
  Bell,
  CheckCircle2,
  MessageCircleQuestion,
  MessageSquare,
  ShieldCheck,
  Sun,
} from "lucide-react";

export function NotificationIcon({ item }: { item: NotificationItem }) {
  if (item.severity === "alert") return <AlertTriangle size={14} />;
  if (item.kind.startsWith("question.")) return <MessageCircleQuestion size={14} />;
  if (item.severity === "action") return <ShieldCheck size={14} />;
  if (item.category === "mentions") return <AtSign size={14} />;
  if (item.category === "replies") return <MessageSquare size={14} />;
  if (item.category === "finished" || item.category === "decisions") return <CheckCircle2 size={14} />;
  if (item.kind === "brief") return <Sun size={14} />;
  return <Bell size={14} />;
}
type NotificationRowsProps = {
  items: NotificationItem[];
  handleOpen: (item: NotificationItem) => void;
  mutateOne: (item: NotificationItem, action: "read" | "unread" | "clear") => Promise<void>;
};

export function NotificationRows({ items, handleOpen, mutateOne }: NotificationRowsProps) {
  return (
    <div className="border-y border-border divide-y divide-border" role="list">
      {items.map((item) => (
        <article
          key={item.notification_id}
          role="listitem"
          className={cn(
            "group relative flex items-start justify-between gap-3 py-3 pr-2 pl-4 transition-colors duration-150 hover:bg-[var(--hover)] max-[540px]:gap-1",
            !item.read && "is-unread bg-[color-mix(in_srgb,var(--accent-bg)_32%,transparent)]",
            item.severity === "alert" && "is-alert",
          )}
        >
          <button
            type="button"
            className="flex min-w-0 flex-1 cursor-pointer items-start gap-2.5 border-0 bg-transparent p-0 text-left text-inherit focus-visible:rounded-md focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--brand-accent)]"
            onClick={() => handleOpen(item)}
          >
            <span
              className={cn(
                "mt-px inline-flex size-7 shrink-0 items-center justify-center rounded-lg border",
                item.severity === "alert"
                  ? "border-[var(--alert-line)] bg-[var(--alert-bg)] text-[var(--alert-ink)]"
                  : item.severity === "action"
                    ? "border-[var(--warn-line)] bg-[var(--warn-bg)] text-[var(--warn-ink)]"
                    : "border-[var(--line)] bg-[var(--panel)] text-[var(--muted-text)]",
              )}
              aria-hidden="true"
            >
              <NotificationIcon item={item} />
            </span>
            <span className="flex min-w-0 flex-1 flex-col gap-1">
              <span className="flex flex-wrap items-start gap-[7px]">
                <span className="inline-flex min-w-0 max-w-full items-center gap-[7px]">
                  {!item.read && (
                    <span
                      className="absolute top-[25px] left-1 size-[7px] shrink-0 rounded-full bg-[var(--brand-accent)]"
                      aria-label="Unread"
                    />
                  )}
                  <span
                    className={cn(
                      "text-[13.5px] [overflow-wrap:anywhere]",
                      item.read ? "font-medium text-[var(--soft)]" : "font-semibold text-[var(--text)]",
                    )}
                  >
                    {item.title}
                  </span>
                </span>
                {item.count > 1 && <Badge variant="secondary">{item.count}</Badge>}
                {item.settled && (
                  <span className="inline-flex items-center gap-1 self-center text-[12px] text-[var(--muted-text)]">
                    <Check size={11} />
                    {item.settled}
                  </span>
                )}
              </span>
              {item.body && (
                <p className="m-0 line-clamp-2 text-[12.5px] leading-[1.45] text-[var(--muted-text)] [overflow-wrap:anywhere]">
                  {item.body}
                </p>
              )}
              <span className="flex min-w-0 max-w-full flex-wrap items-center gap-x-3.5 text-[11.5px] text-[var(--muted-text)] [overflow-wrap:anywhere]">
                {item.space_name && <span>{item.space_name}</span>}
                <span>{dateTime(item.updated_at)}</span>
              </span>
            </span>
          </button>

          <div className="flex shrink-0 items-center gap-1 [@media(hover:hover)]:opacity-0 [@media(hover:hover)]:group-hover:opacity-100 [@media(hover:hover)]:group-focus-within:opacity-100">
            <Button
              size="icon"
              variant="ghost"
              title={item.read ? "Mark as unread" : "Mark as read"}
              aria-label={item.read ? "Mark as unread" : "Mark as read"}
              onClick={() => void mutateOne(item, item.read ? "unread" : "read")}
            >
              {item.read ? <Circle size={13} /> : <Check size={13} />}
            </Button>
            <Button
              size="icon"
              variant="ghost"
              title="Clear notification"
              aria-label="Clear notification"
              onClick={() => void mutateOne(item, "clear")}
            >
              <Trash2 size={13} />
            </Button>
          </div>
        </article>
      ))}
    </div>
  );
}
