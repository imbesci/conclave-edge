import {
  AlertTriangle,
  AtSign,
  Bell,
  Check,
  CheckCheck,
  CheckCircle2,
  Circle,
  Loader2,
  MessageCircleQuestion,
  MessageSquare,
  RefreshCw,
  ShieldCheck,
  SlidersHorizontal,
  Sun,
  Trash2,
} from "lucide-react";
import {
  type Dispatch,
  type RefObject,
  type SetStateAction,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import { toast } from "sonner";

import type { FeatureViewProps } from "@/lib/features";
import {
  formatBadgeCount,
  notificationsApi,
  parseNotificationLink,
  type NotificationItem,
} from "@/lib/notifications";
import type { AppRoute, NotificationTab } from "@/lib/router";
import { cn, dateTime } from "@/lib/utils";
import { Page } from "../ui/Page";
import { Badge, Button } from "../ui/primitives";
import { MorningBriefPanel } from "./MorningBriefPanel";
import { NotificationSettingsPanel } from "./NotificationSettingsPanel";

const CATEGORY_FILTERS = [
  { id: "", label: "All types" },
  { id: "approvals", label: "Approvals" },
  { id: "alerts", label: "Alerts" },
  { id: "mentions", label: "Mentions" },
  { id: "replies", label: "Replies" },
  { id: "finished", label: "Finished work" },
  { id: "decisions", label: "Decisions" },
];

type NotificationsViewProps = FeatureViewProps & {
  tab?: NotificationTab;
  settings?: boolean;
  liveVersion?: number;
  unreadCount?: number;
  cap?: number;
  onChanged?: () => void;
};

function NotificationIcon({ item }: { item: NotificationItem }) {
  if (item.severity === "alert") return <AlertTriangle size={14} />;
  if (item.kind.startsWith("question.")) return <MessageCircleQuestion size={14} />;
  if (item.severity === "action") return <ShieldCheck size={14} />;
  if (item.category === "mentions") return <AtSign size={14} />;
  if (item.category === "replies") return <MessageSquare size={14} />;
  if (item.category === "finished" || item.category === "decisions") return <CheckCircle2 size={14} />;
  if (item.kind === "brief") return <Sun size={14} />;
  return <Bell size={14} />;
}

type UseNotificationListOptions = {
  navigate: (route: AppRoute, replace?: boolean) => void;
  liveVersion: number;
  onChanged: (() => void) | undefined;
  activeTab: NotificationTab;
  setItems: Dispatch<SetStateAction<NotificationItem[]>>;
  itemsRef: RefObject<NotificationItem[]>;
  unreadOnly: boolean;
  category: string;
};

function useNotificationList({
  navigate,
  liveVersion,
  onChanged,
  activeTab,
  setItems,
  itemsRef,
  unreadOnly,
  category,
}: UseNotificationListOptions) {
  const filterKey = `${unreadOnly}|${category}`;
  const shownFilter = useRef<string | null>(null);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const listSeq = useRef(0);
  const loadList = useCallback(
    async (opts?: { append?: boolean; cursor?: string }) => {
      const append = Boolean(opts?.append);
      const seq = ++listSeq.current;
      const sameList = shownFilter.current === filterKey;
      if (append) setLoadingMore(true);
      else if (!sameList) setLoading(true);
      setError(null);
      try {
        if (append) {
          const page = await notificationsApi.list({
            unread: unreadOnly,
            category,
            before: opts?.cursor,
            limit: 40,
          });
          if (listSeq.current !== seq) return;
          shownFilter.current = filterKey;
          setItems((prev) => {
            const have = new Set(prev.map((x) => x.notification_id));
            return [...prev, ...page.items.filter((x) => !have.has(x.notification_id))];
          });
          setNextCursor(page.next);
          return;
        }
        const target = sameList ? Math.max(40, itemsRef.current.length) : 40;
        const collected: NotificationItem[] = [];
        const seen = new Set<string>();
        let cursor: string | undefined;
        let next: string | null = null;
        for (let i = 0; i < 5 && collected.length < target; i++) {
          const page = await notificationsApi.list({
            unread: unreadOnly,
            category,
            before: cursor,
            limit: Math.min(100, Math.max(40, target - collected.length)),
          });
          if (listSeq.current !== seq) return;
          for (const item of page.items) {
            if (!seen.has(item.notification_id)) {
              seen.add(item.notification_id);
              collected.push(item);
            }
          }
          next = page.next;
          if (!next || page.items.length === 0) break;
          cursor = next;
        }
        shownFilter.current = filterKey;
        setItems(collected);
        setNextCursor(next);
      } catch (err: any) {
        if (listSeq.current !== seq) return;
        setError(
          err?.status === 403 || err?.status === 404
            ? "You do not have access to view notifications."
            : (err as Error).message || "Could not load notifications.",
        );
      } finally {
        if (listSeq.current === seq) {
          setLoading(false);
          setLoadingMore(false);
        }
      }
    },
    [unreadOnly, category, filterKey],
  );
  useEffect(() => {
    if (activeTab === "list") void loadList();
  }, [activeTab, loadList, liveVersion]);
  const handleOpen = (item: NotificationItem) => {
    if (!item.read) {
      setItems((prev) =>
        prev.map((x) => (x.notification_id === item.notification_id ? { ...x, read: true } : x)),
      );
      void notificationsApi
        .mark({ ids: [item.notification_id], action: "read" })
        .then(() => onChanged?.())
        .catch(() => undefined);
    }
    if (item.link) navigate(parseNotificationLink(item.link));
  };
  return { nextCursor, loading, loadingMore, error, loadList, handleOpen };
}

type NotificationListSectionProps = {
  unreadCount: number;
  cap: number;
  items: NotificationItem[];
  unreadOnly: boolean;
  setUnreadOnly: Dispatch<SetStateAction<boolean>>;
  category: string;
  setCategory: Dispatch<SetStateAction<string>>;
  nextCursor: string | null;
  loading: boolean;
  loadingMore: boolean;
  error: string | null;
  loadList: (opts?: { append?: boolean; cursor?: string }) => Promise<void>;
  handleOpen: (item: NotificationItem) => void;
  mutateOne: (item: NotificationItem, action: "read" | "unread" | "clear") => Promise<void>;
};

type NotificationRowsProps = {
  items: NotificationItem[];
  handleOpen: (item: NotificationItem) => void;
  mutateOne: (item: NotificationItem, action: "read" | "unread" | "clear") => Promise<void>;
};

function NotificationRows({ items, handleOpen, mutateOne }: NotificationRowsProps) {
  return (
    <div className="mt-3 flex flex-col border-t border-[var(--line)]" role="list">
      {items.map((item) => (
        <article
          key={item.notification_id}
          role="listitem"
          className={cn(
            "group relative flex items-start justify-between gap-3 border-b border-[var(--line)] py-3 pr-2 pl-[18px] transition-colors duration-150 hover:bg-[var(--hover)] max-[540px]:gap-1",
            !item.read && "is-unread",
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

function NotificationListSection({
  unreadCount,
  cap,
  items,
  unreadOnly,
  setUnreadOnly,
  category,
  setCategory,
  nextCursor,
  loading,
  loadingMore,
  error,
  loadList,
  handleOpen,
  mutateOne,
}: NotificationListSectionProps) {
  return (
    <div>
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

export function NotificationsView({
  me,
  tab,
  settings,
  navigate,
  liveVersion = 0,
  unreadCount = 0,
  cap = 100,
  onChanged,
}: NotificationsViewProps) {
  const activeTab: NotificationTab = tab ?? (settings ? "settings" : "list");
  const [items, setItems] = useState<NotificationItem[]>([]);
  const itemsRef = useRef(items);
  itemsRef.current = items;
  const setTab = (next: NotificationTab) =>
    navigate({ view: "notifications", tab: next, settings: next === "settings" });
  const [unreadOnly, setUnreadOnly] = useState(false);
  const [category, setCategory] = useState("");
  const { nextCursor, loading, loadingMore, error, loadList, handleOpen } = useNotificationList({
    navigate,
    liveVersion,
    onChanged,
    activeTab,
    setItems,
    itemsRef,
    unreadOnly,
    category,
  });
  const mutateOne = async (item: NotificationItem, action: "read" | "unread" | "clear") => {
    try {
      await notificationsApi.mark({ ids: [item.notification_id], action });
      setItems((prev) =>
        action === "clear" || (unreadOnly && action === "read")
          ? prev.filter((x) => x.notification_id !== item.notification_id)
          : prev.map((x) =>
              x.notification_id === item.notification_id ? { ...x, read: action === "read" } : x,
            ),
      );
      onChanged?.();
    } catch (err) {
      toast.error(
        (err as Error).message || `Could not ${action === "clear" ? "clear" : "update"} notification`,
      );
    }
  };
  const [busyAll, setBusyAll] = useState(false);
  const handleMarkAllRead = async () => {
    if (busyAll) return;
    setBusyAll(true);
    try {
      await notificationsApi.mark({ all: true, action: "read" });
      setItems((prev) => (unreadOnly ? [] : prev.map((x) => ({ ...x, read: true }))));
      onChanged?.();
      toast.success("All notifications marked as read");
    } catch (err) {
      toast.error((err as Error).message || "Could not mark all notifications as read");
    } finally {
      setBusyAll(false);
    }
  };
  return (
    <Page
      {...(activeTab === "settings"
        ? { title: "Notification settings" }
        : { hub: activeTab === "brief" ? ("brief" as const) : ("notifications" as const) })}
      width="text"
      testId="conclave-notifications"
      actions={
        activeTab === "settings" ? (
          <Button variant="outline" onClick={() => setTab("list")}>
            Done
          </Button>
        ) : (
          <>
            {activeTab === "list" && unreadCount > 0 && (
              <Button variant="outline" disabled={busyAll} onClick={() => void handleMarkAllRead()}>
                <CheckCheck size={14} /> Mark all read
              </Button>
            )}
            <Button
              size="icon"
              variant="ghost"
              title="Notification settings"
              aria-label="Notification settings"
              onClick={() => setTab("settings")}
            >
              <SlidersHorizontal size={15} />
            </Button>
          </>
        )
      }
    >
      {activeTab === "brief" && (
        <MorningBriefPanel navigate={navigate} onOpenSettings={() => setTab("settings")} />
      )}
      {activeTab === "settings" && <NotificationSettingsPanel me={me.principal_id} />}

      {activeTab === "list" && (
        <NotificationListSection
          unreadCount={unreadCount}
          cap={cap}
          items={items}
          unreadOnly={unreadOnly}
          setUnreadOnly={setUnreadOnly}
          category={category}
          setCategory={setCategory}
          nextCursor={nextCursor}
          loading={loading}
          loadingMore={loadingMore}
          error={error}
          loadList={loadList}
          handleOpen={handleOpen}
          mutateOne={mutateOne}
        />
      )}
    </Page>
  );
}
