import { CheckCheck, SlidersHorizontal } from "lucide-react";
import { type Dispatch, type SetStateAction, useRef, useState } from "react";
import { toast } from "sonner";

import type { FeatureViewProps } from "@/lib/account/features";
import { notificationsApi } from "@/lib/notifications/notifications-api";
import { type NotificationItem } from "@/lib/notifications/notification-types";
import type { AppRoute, NotificationTab } from "@/lib/navigation/route-types";
import { Page } from "../../ui/Page";
import { Button } from "@/components/ui/Button";
import { MorningBriefPanel } from "../settings/MorningBriefPanel";
import { NotificationSettingsPanel } from "../settings/NotificationSettingsPanel";
import { NotificationListSection } from "./NotificationListSection";
import { useNotificationList } from "./useNotificationList";
import type { Person } from "@/lib/api";

type NotificationsViewProps = FeatureViewProps & {
  tab?: NotificationTab;
  settings?: boolean;
  liveVersion?: number;
  unreadCount?: number;
  cap?: number;
  onChanged?: () => void;
};

type NotificationsPageProps = {
  me: Person;
  navigate: (route: AppRoute, replace?: boolean) => void;
  unreadCount: number;
  cap: number;
  activeTab: NotificationTab;
  items: NotificationItem[];
  setTab: (next: NotificationTab) => void;
  unreadOnly: boolean;
  setUnreadOnly: Dispatch<SetStateAction<boolean>>;
  category: string;
  setCategory: Dispatch<SetStateAction<string>>;
  notificationList: ReturnType<typeof useNotificationList>;
  mutateOne: (item: NotificationItem, action: "read" | "unread" | "clear") => Promise<void>;
  busyAll: boolean;
  handleMarkAllRead: () => Promise<void>;
};

function NotificationsPage({
  me,
  navigate,
  unreadCount,
  cap,
  activeTab,
  items,
  setTab,
  unreadOnly,
  setUnreadOnly,
  category,
  setCategory,
  notificationList,
  mutateOne,
  busyAll,
  handleMarkAllRead,
}: NotificationsPageProps) {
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
          notificationList={notificationList}
          mutateOne={mutateOne}
        />
      )}
    </Page>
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
  const notificationList = useNotificationList({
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
    <NotificationsPage
      me={me}
      navigate={navigate}
      unreadCount={unreadCount}
      cap={cap}
      activeTab={activeTab}
      items={items}
      setTab={setTab}
      unreadOnly={unreadOnly}
      setUnreadOnly={setUnreadOnly}
      category={category}
      setCategory={setCategory}
      notificationList={notificationList}
      mutateOne={mutateOne}
      busyAll={busyAll}
      handleMarkAllRead={handleMarkAllRead}
    />
  );
}
