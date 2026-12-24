import {
  AlertTriangle,
  AtSign,
  Bell,
  Check,
  CheckCheck,
  CheckCircle2,
  Circle,
  Loader2,
  MessageSquare,
  RefreshCw,
  ShieldCheck,
  SlidersHorizontal,
  Sun,
  Trash2,
} from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";

import type { FeatureViewProps } from "@/lib/features";
import {
  formatBadgeCount,
  notificationsApi,
  parseNotificationLink,
  type NotificationItem,
} from "@/lib/notifications";
import type { NotificationTab } from "@/lib/router";
import { cn, dateTime } from "@/lib/utils";
import { Badge, Button } from "../ui/primitives";
import { MorningBriefPanel } from "./MorningBriefPanel";
import { NotificationSettingsPanel } from "./NotificationSettingsPanel";
import "./notifications.css";

const CATEGORY_FILTERS: { id: string; label: string }[] = [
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
  if (item.severity === "action") return <ShieldCheck size={14} />;
  if (item.category === "mentions") return <AtSign size={14} />;
  if (item.category === "replies") return <MessageSquare size={14} />;
  if (item.category === "finished" || item.category === "decisions") {
    return <CheckCircle2 size={14} />;
  }
  if (item.kind === "brief") return <Sun size={14} />;
  return <Bell size={14} />;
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
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [unreadOnly, setUnreadOnly] = useState(false);
  const [category, setCategory] = useState("");
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busyAll, setBusyAll] = useState(false);

  const setTab = (next: NotificationTab) => {
    navigate({ view: "notifications", tab: next, settings: next === "settings" });
  };

  const listSeq = useRef(0);
  const filterKey = `${unreadOnly}|${category}`;
  const shownFilter = useRef<string | null>(null);

  const loadList = useCallback(
    async (opts?: { append?: boolean; cursor?: string }) => {
      const append = Boolean(opts?.append);
      // An answer for a filter that is no longer chosen must not land in the list.
      const seq = ++listSeq.current;
      const sameList = shownFilter.current === filterKey;
      if (append) setLoadingMore(true);
      else if (!sameList) setLoading(true);
      setError(null);
      try {
        const page = await notificationsApi.list({
          unread: unreadOnly,
          category,
          before: opts?.cursor,
          limit: 40,
        });
        if (listSeq.current !== seq) return;
        shownFilter.current = filterKey;
        if (append) {
          setItems((prev) => {
            const have = new Set(prev.map((x) => x.notification_id));
            return [...prev, ...page.items.filter((x) => !have.has(x.notification_id))];
          });
          setNextCursor(page.next);
          return;
        }
        // Something new arrived: refresh the top and keep the older pages that were already loaded.
        const last = page.items[page.items.length - 1];
        const at = sameList && last ? itemsRef.current.findIndex((x) => x.notification_id === last.notification_id) : -1;
        const older = at >= 0 ? itemsRef.current.slice(at + 1) : [];
        setItems([...page.items, ...older]);
        if (older.length === 0) setNextCursor(page.next);
      } catch (err: any) {
        if (listSeq.current !== seq) return;
        if (err?.status === 403 || err?.status === 404) {
          setError("You do not have access to view notifications.");
        } else {
          setError((err as Error).message || "Could not load notifications.");
        }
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
    if (activeTab === "list") {
      void loadList();
    }
  }, [activeTab, loadList, liveVersion]);

  const handleOpen = async (item: NotificationItem) => {
    if (!item.read) {
      setItems((prev) =>
        prev.map((x) => (x.notification_id === item.notification_id ? { ...x, read: true } : x)),
      );
      void notificationsApi
        .mark({ ids: [item.notification_id], action: "read" })
        .then(() => onChanged?.())
        .catch(() => undefined);
    }
    if (item.link) {
      navigate(parseNotificationLink(item.link));
    }
  };

  const handleToggleRead = async (item: NotificationItem) => {
    const action = item.read ? "unread" : "read";
    try {
      await notificationsApi.mark({ ids: [item.notification_id], action });
      setItems((prev) => {
        if (unreadOnly && action === "read") {
          return prev.filter((x) => x.notification_id !== item.notification_id);
        }
        return prev.map((x) =>
          x.notification_id === item.notification_id ? { ...x, read: action === "read" } : x,
        );
      });
      onChanged?.();
    } catch (err) {
      toast.error((err as Error).message || "Could not update notification");
    }
  };

  const handleClear = async (item: NotificationItem) => {
    try {
      await notificationsApi.mark({ ids: [item.notification_id], action: "clear" });
      setItems((prev) => prev.filter((x) => x.notification_id !== item.notification_id));
      onChanged?.();
    } catch (err) {
      toast.error((err as Error).message || "Could not clear notification");
    }
  };

  const handleMarkAllRead = async () => {
    if (busyAll) return;
    setBusyAll(true);
    try {
      await notificationsApi.mark({ all: true, action: "read" });
      setItems((prev) =>
        unreadOnly ? [] : prev.map((x) => ({ ...x, read: true })),
      );
      onChanged?.();
      toast.success("All notifications marked as read");
    } catch (err) {
      toast.error((err as Error).message || "Could not mark all notifications as read");
    } finally {
      setBusyAll(false);
    }
  };

  return (
    <div className="page-view" data-testid="conclave-notifications">
      <div className="page-inner">
        <header className="page-head head">
          <div className="ntf-head-row" style={{ width: "100%" }}>
            <div>
              <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <Bell size={18} />
                <h1 style={{ margin: 0 }}>Notifications</h1>
                {unreadCount > 0 && (
                  <Badge variant="accent">{formatBadgeCount(unreadCount, cap)} unread</Badge>
                )}
              </div>
              <p className="lbl" style={{ margin: "4px 0 0" }}>
                Approvals, alerts, mentions, finished work, and your morning brief.
              </p>
            </div>
          </div>
        </header>

        <div className="tab-strip" role="tablist" aria-label="Notifications sections" style={{ marginBottom: 16 }}>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "list"}
            className={cn(activeTab === "list" && "on")}
            onClick={() => setTab("list")}
          >
            <Bell size={13} style={{ marginRight: 5 }} />
            Activity
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "brief"}
            className={cn(activeTab === "brief" && "on")}
            onClick={() => setTab("brief")}
          >
            <Sun size={13} style={{ marginRight: 5 }} />
            Morning brief
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "settings"}
            className={cn(activeTab === "settings" && "on")}
            onClick={() => setTab("settings")}
          >
            <SlidersHorizontal size={13} style={{ marginRight: 5 }} />
            Settings
          </button>
        </div>

        {activeTab === "brief" && (
          <MorningBriefPanel
            navigate={navigate}
            onOpenSettings={() => setTab("settings")}
          />
        )}

        {activeTab === "settings" && <NotificationSettingsPanel me={me.principal_id} />}

        {activeTab === "list" && (
          <div>
            <div className="ntf-toolbar">
              <div className="ntf-filter-row" role="group" aria-label="Read status filter">
                <button
                  type="button"
                  className={cn("ntf-pill", !unreadOnly && "on")}
                  aria-pressed={!unreadOnly}
                  onClick={() => setUnreadOnly(false)}
                >
                  All
                </button>
                <button
                  type="button"
                  className={cn("ntf-pill", unreadOnly && "on")}
                  aria-pressed={unreadOnly}
                  onClick={() => setUnreadOnly(true)}
                >
                  Unread
                </button>
              </div>

              <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={busyAll || unreadCount === 0}
                  onClick={() => void handleMarkAllRead()}
                >
                  <CheckCheck size={13} />
                  Mark all read
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={loading}
                  aria-label="Refresh notifications"
                  onClick={() => void loadList()}
                >
                  <RefreshCw size={13} className={loading ? "animate-spin" : undefined} />
                </Button>
              </div>
            </div>

            <div className="ntf-filter-row" role="group" aria-label="Category filter" style={{ marginBottom: 14 }}>
              {CATEGORY_FILTERS.map((cat) => (
                <button
                  key={cat.id || "all"}
                  type="button"
                  className={cn("ntf-pill", category === cat.id && "on")}
                  aria-pressed={category === cat.id}
                  onClick={() => setCategory(cat.id)}
                >
                  {cat.label}
                </button>
              ))}
            </div>

            {error && (
              <div className="alert-box" role="alert" style={{ marginBottom: 12, display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10 }}>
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
              <div className="ntf-list" role="list">
                {items.map((item) => (
                  <article
                    key={item.notification_id}
                    role="listitem"
                    className={cn(
                      "ntf-row",
                      !item.read && "is-unread",
                      item.severity === "alert" && "is-alert",
                    )}
                  >
                    <button
                      type="button"
                      className="ntf-row-main"
                      onClick={() => void handleOpen(item)}
                    >
                      <span className={cn("ntf-ico", `sev-${item.severity}`)} aria-hidden="true">
                        <NotificationIcon item={item} />
                      </span>
                      <span className="ntf-body-col">
                        <span className="ntf-title-line">
                          <span className="ntf-title-head">
                            {!item.read && <span className="ntf-dot" aria-label="Unread" />}
                            <span className="ntf-title">{item.title}</span>
                          </span>
                          {item.count > 1 && <Badge variant="secondary">{item.count}</Badge>}
                          {item.settled && (
                            <span className="ntf-settled">
                              <Check size={11} />
                              {item.settled}
                            </span>
                          )}
                        </span>
                        {item.body && <p className="ntf-snippet">{item.body}</p>}
                        <span className="ntf-meta">
                          {item.space_name && <span>{item.space_name}</span>}
                          <span>{dateTime(item.updated_at)}</span>
                        </span>
                      </span>
                    </button>

                    <div className="ntf-row-actions">
                      <Button
                        size="icon"
                        variant="ghost"
                        title={item.read ? "Mark as unread" : "Mark as read"}
                        aria-label={item.read ? "Mark as unread" : "Mark as read"}
                        onClick={() => void handleToggleRead(item)}
                      >
                        {item.read ? <Circle size={13} /> : <Check size={13} />}
                      </Button>
                      <Button
                        size="icon"
                        variant="ghost"
                        title="Clear notification"
                        aria-label="Clear notification"
                        onClick={() => void handleClear(item)}
                      >
                        <Trash2 size={13} />
                      </Button>
                    </div>
                  </article>
                ))}
              </div>
            )}

            {nextCursor && (
              <div style={{ display: "flex", justifyContent: "center", marginTop: 14 }}>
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
        )}
      </div>
    </div>
  );
}
