import { notificationsApi, parseNotificationLink } from "@/lib/notifications/notifications-api";
import { type NotificationItem } from "@/lib/notifications/notification-types";
import type { AppRoute, NotificationTab } from "@/lib/navigation/route-types";
import {
  type Dispatch,
  type SetStateAction,
  type RefObject,
  useRef,
  useState,
  useCallback,
  useEffect,
} from "react";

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

type UseNotificationLoadingOptions = {
  setItems: Dispatch<SetStateAction<NotificationItem[]>>;
  itemsRef: RefObject<NotificationItem[]>;
  unreadOnly: boolean;
  category: string;
  filterKey: string;
  shownFilter: RefObject<string | null>;
};

function useNotificationLoading({
  setItems,
  itemsRef,
  unreadOnly,
  category,
  filterKey,
  shownFilter,
}: UseNotificationLoadingOptions) {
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
  return { nextCursor, loading, loadingMore, error, loadList };
}

export function useNotificationList({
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
  const { nextCursor, loading, loadingMore, error, loadList } = useNotificationLoading({
    setItems,
    itemsRef,
    unreadOnly,
    category,
    filterKey,
    shownFilter,
  });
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
