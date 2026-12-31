import { formatBadgeCount } from "@/lib/notifications/notifications-api";
import { type NotificationItem } from "@/lib/notifications/notification-types";
import type { Dispatch, SetStateAction } from "react";
import { useNotificationList } from "./useNotificationList";
import { NotificationRows } from "./NotificationRows";
import { Button } from "@/components/ui/Button";
import { Bell, Loader2, RefreshCw } from "lucide-react";
import { Banner } from "@/components/ui/Banner";
import { EmptyState } from "@/components/ui/EmptyState";
import { ListSkeleton } from "@/components/ui/Skeleton";
import { SegmentedControl } from "@/components/ui/SegmentedControl";

export const CATEGORY_FILTERS = [
  { id: "", label: "All types" },
  { id: "approvals", label: "Approvals" },
  { id: "alerts", label: "Alerts" },
  { id: "mentions", label: "Mentions" },
  { id: "replies", label: "Replies" },
  { id: "finished", label: "Finished work" },
  { id: "decisions", label: "Decisions" },
];
export type NotificationListSectionProps = {
  unreadCount: number;
  cap: number;
  items: NotificationItem[];
  unreadOnly: boolean;
  setUnreadOnly: Dispatch<SetStateAction<boolean>>;
  category: string;
  setCategory: Dispatch<SetStateAction<string>>;
  notificationList: ReturnType<typeof useNotificationList>;
  mutateOne: (item: NotificationItem, action: "read" | "unread" | "clear") => Promise<void>;
};
export function NotificationListSection({
  unreadCount,
  cap,
  items,
  unreadOnly,
  setUnreadOnly,
  category,
  setCategory,
  notificationList,
  mutateOne,
}: NotificationListSectionProps) {
  const { nextCursor, loading, loadingMore, error, loadList, handleOpen } = notificationList;

  return (
    <div className="flex flex-col gap-3.5">
      <div className="page-filters">
        <SegmentedControl
          label="Read status filter"
          value={unreadOnly ? "unread" : "all"}
          onChange={(v) => setUnreadOnly(v === "unread")}
          items={[
            { id: "all", label: "All" },
            {
              id: "unread",
              label: "Unread",
              count: unreadCount > 0 ? formatBadgeCount(unreadCount, cap) : undefined,
            },
          ]}
        />
        <div className="at-end">
          <select
            className="version-select"
            aria-label="Category filter"
            value={category}
            onChange={(e) => setCategory(e.target.value)}
          >
            {CATEGORY_FILTERS.map((cat) => (
              <option key={cat.id || "all"} value={cat.id}>
                {cat.label}
              </option>
            ))}
          </select>
          <Button
            size="icon"
            variant="ghost"
            disabled={loading}
            title="Refresh"
            aria-label="Refresh notifications"
            onClick={() => void loadList()}
          >
            <RefreshCw size={14} className={loading ? "animate-spin" : undefined} />
          </Button>
        </div>
      </div>

      {error && (
        <Banner
          tone="danger"
          role="alert"
          action={
            <Button size="sm" variant="outline" onClick={() => void loadList()}>
              Retry
            </Button>
          }
        >
          {error}
        </Banner>
      )}

      {loading && items.length === 0 ? (
        <ListSkeleton rows={5} />
      ) : !error && items.length === 0 ? (
        <EmptyState
          icon={<Bell size={20} />}
          title={unreadOnly ? "No unread notifications" : "No notifications yet"}
          description={
            unreadOnly
              ? "You have caught up on everything here."
              : "Mentions, approvals, alerts, and finished work will show up here."
          }
        />
      ) : (
        <NotificationRows items={items} handleOpen={handleOpen} mutateOne={mutateOne} />
      )}

      {nextCursor && (
        <div className="mt-3.5 flex justify-center">
          <Button
            size="sm"
            variant="outline"
            disabled={loadingMore}
            onClick={() => void loadList({ append: true, cursor: nextCursor })}
          >
            {loadingMore ? (
              <>
                <Loader2 size={13} className="animate-spin" /> Loading…
              </>
            ) : (
              "Load older notifications"
            )}
          </Button>
        </div>
      )}
    </div>
  );
}
