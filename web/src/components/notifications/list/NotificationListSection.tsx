import { formatBadgeCount } from "@/lib/notifications/notifications-api";
import { type NotificationItem } from "@/lib/notifications/notification-types";
import type { Dispatch, SetStateAction } from "react";
import { useNotificationList } from "./useNotificationList";
import { NotificationRows } from "./NotificationRows";
import { Button } from "@/components/ui/Button";
import { cn } from "@/lib/utils";
import { Bell, Loader2, RefreshCw } from "lucide-react";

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
type NotificationFiltersProps = {
  unreadCount: number;
  cap: number;
  unreadOnly: boolean;
  setUnreadOnly: Dispatch<SetStateAction<boolean>>;
  category: string;
  setCategory: Dispatch<SetStateAction<string>>;
  loading: boolean;
  loadList: (opts?: { append?: boolean; cursor?: string }) => Promise<void>;
};

function NotificationFilters({
  unreadCount,
  cap,
  unreadOnly,
  setUnreadOnly,
  category,
  setCategory,
  loading,
  loadList,
}: NotificationFiltersProps) {
  return (
    <div className="page-filters">
      <div className="seg" role="group" aria-label="Read status filter">
        {[false, true].map((only) => (
          <button
            key={String(only)}
            type="button"
            className={cn(unreadOnly === only && "on")}
            aria-pressed={unreadOnly === only}
            onClick={() => setUnreadOnly(only)}
          >
            {only ? "Unread" : "All"}
            {only && unreadCount > 0 && (
              <span className="seg-count">{formatBadgeCount(unreadCount, cap)}</span>
            )}
          </button>
        ))}
      </div>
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
  );
}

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
    <div>
      <NotificationFilters
        unreadCount={unreadCount}
        cap={cap}
        unreadOnly={unreadOnly}
        setUnreadOnly={setUnreadOnly}
        category={category}
        setCategory={setCategory}
        loading={loading}
        loadList={loadList}
      />

      {error && (
        <div className="alert-box mb-3 flex items-center justify-between gap-2.5" role="alert">
          <span>{error}</span>
          <Button size="sm" variant="outline" onClick={() => void loadList()}>
            Retry
          </Button>
        </div>
      )}

      {loading && items.length === 0 ? (
        <div className="empty-card" aria-live="polite">
          <Loader2 size={18} className="animate-spin" />
          <span className="lbl">Loading notifications…</span>
        </div>
      ) : !error && items.length === 0 ? (
        <div className="empty-card">
          <Bell size={22} className="text-muted-foreground" />
          <strong>{unreadOnly ? "No unread notifications" : "No notifications yet"}</strong>
          <span className="lbl">
            {unreadOnly
              ? "You have caught up on everything here."
              : "Mentions, approvals, alerts, and finished work will show up here."}
          </span>
        </div>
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
