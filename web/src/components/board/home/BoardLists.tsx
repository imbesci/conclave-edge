import {
  AtSign,
  Bell,
  CheckCircle2,
  CircleHelp,
  ListChecks,
  MessageSquare,
  ShieldCheck,
  TriangleAlert,
  type LucideIcon,
} from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";

import { api, getCachedInbox, getCacheEpoch, setCachedInbox, type InboxData, type Space } from "@/lib/api";
import { notificationsApi, parseNotificationLink } from "@/lib/notifications/notifications-api";
import { type NotificationItem } from "@/lib/notifications/notification-types";
import type { AppRoute } from "@/lib/navigation/route-types";
import { preview } from "@/lib/format/preview";
import { useVisibleInterval } from "@/lib/interface/visibility-poll";
import { ago } from "@/lib/widgets/amounts";

type Item = {
  key: string;
  icon: LucideIcon;
  text: string;
  where?: string | null;
  route: AppRoute;
  notificationId?: string;
};

const SHOWN = 5;

export function waitingFor(d: InboxData): Item[] {
  const inbox: AppRoute = { view: "inbox" };
  const reviews: [unknown[] | undefined, string, string][] = [
    [d.page_shares, "page to check before it is shared", "pages to check before they are shared"],
    [
      d.widget_shares,
      "widget or board to check before it is shared",
      "widgets and boards to check before they are shared",
    ],
    [d.feature_requests, "feature change to decide", "feature changes to decide"],
    [d.calculator_promotions, "calculator to review", "calculators to review"],
    [
      [
        ...(d.memory_change_requests ?? []),
        ...(d.memory_shares_pending ?? []),
        ...(d.memory_graduation_ready ?? []),
      ],
      "memory change to review",
      "memory changes to review",
    ],
  ];
  return [
    ...d.approvals.map((a): Item => ({
      key: a.approval_id,
      icon: ShieldCheck,
      text: `Approve ${a.tool.replace(/^.*\./, "").replace(/_/g, " ")}`,
      where: a.space_name,
      route: { view: "inbox", approvalId: a.approval_id },
    })),
    ...(d.questions ?? [])
      .filter((q) => q.status === "pending")
      .map((q): Item => ({
        key: q.question_id,
        icon: CircleHelp,
        text: preview(q.spec.question, 120),
        where: q.space_name,
        route: inbox,
      })),
    ...reviews.flatMap(([list, one, many]): Item[] =>
      list?.length
        ? [
            {
              key: one,
              icon: ListChecks,
              text: `${list.length} ${list.length === 1 ? one : many}`,
              route: inbox,
            },
          ]
        : [],
    ),
    ...d.mentions.map((m): Item => ({
      key: m.message_id,
      icon: AtSign,
      text: `${m.author_name}: ${preview(m.text, 100)}`,
      where: m.space_name,
      route: { view: "space", spaceId: m.space_id, messageId: m.message_id },
    })),
  ];
}

const newsIcon = (n: NotificationItem) =>
  n.severity === "alert" || n.kind === "task.failed"
    ? TriangleAlert
    : n.category === "replies"
      ? MessageSquare
      : n.category === "finished"
        ? CheckCircle2
        : Bell;

export function newsFor(unread: NotificationItem[], waiting: Item[]): Item[] {
  const listed = (n: NotificationItem) =>
    waiting.some((w) => n.link.includes(w.key)) ||
    (n.link === "/inbox" && waiting.some((w) => w.route.view === "inbox"));
  return unread
    .filter((n) => !listed(n))
    .sort((a, b) => Number(b.severity === "alert") - Number(a.severity === "alert"))
    .map((n): Item => ({
      key: n.notification_id,
      icon: newsIcon(n),
      text: n.title,
      where: n.space_name && !n.title.includes(n.space_name) ? n.space_name : null,
      route: parseNotificationLink(n.link),
      notificationId: n.notification_id,
    }));
}

export function InboxWidget({
  navigate,
  liveVersion,
  onRead,
}: {
  navigate: (route: AppRoute) => void;
  liveVersion?: number;
  onRead?: () => void;
}) {
  const [data, setData] = useState<InboxData | undefined>(() => getCachedInbox());
  const [news, setNews] = useState<{ items: NotificationItem[]; more: boolean }>();
  const [failed, setFailed] = useState(false);
  const asked = useRef(0);
  const load = useCallback(async () => {
    const epoch = getCacheEpoch();
    const ask = ++asked.current;
    try {
      const [fresh, unread] = await Promise.all([
        api.inbox(),
        notificationsApi.list({ unread: true, limit: 40 }),
      ]);
      if (ask !== asked.current) return;
      setCachedInbox(fresh, epoch);
      setData(fresh);
      setNews({ items: unread.items, more: Boolean(unread.next) });
      setFailed(false);
    } catch {
      if (ask === asked.current) setFailed(true);
    }
  }, []);
  useEffect(() => void load(), [load, liveVersion]);
  useVisibleInterval(load, 60_000);
  const waiting = data ? waitingFor(data) : [];
  const items = [...waiting, ...newsFor(news?.items ?? [], waiting)];
  if (!items.length) {
    if (failed)
      return <p className="widget-note">Couldn't load your inbox. It is tried again in a minute.</p>;
    return <p className="widget-note">{data && news ? "You're all caught up." : "Loading…"}</p>;
  }
  const open = (item: Item) => {
    if (item.notificationId) {
      void notificationsApi
        .mark({ ids: [item.notificationId], action: "read" })
        .then(onRead)
        .catch(() => undefined);
    }
    navigate(item.route);
  };
  const left = items.length - SHOWN;
  return (
    <div className="widget-list">
      {items.slice(0, SHOWN).map((item) => (
        <button key={item.key} type="button" title={item.text} onClick={() => open(item)}>
          <item.icon size={14} />
          <span>{item.text}</span>
          {item.where && <small>{item.where}</small>}
        </button>
      ))}
      {left > 0 && (
        <button
          type="button"
          className="is-more"
          onClick={() =>
            navigate(waiting.length > SHOWN ? { view: "inbox" } : { view: "notifications", tab: "list" })
          }
        >
          {news?.more ? `More than ${left} others` : `${left} more`}
        </button>
      )}
    </div>
  );
}

const STATE: Partial<Record<NonNullable<Space["activity_state"]>, string>> = {
  working: "Working",
  needs_input: "Needs you",
};

export function RecentWidget({ spaces, navigate }: { spaces: Space[]; navigate: (route: AppRoute) => void }) {
  const recent = spaces
    .filter((s) => s.member && !s.archived_at)
    .sort((a, b) => String(b.last_activity_at ?? "").localeCompare(String(a.last_activity_at ?? "")))
    .slice(0, SHOWN);
  if (!recent.length) return <p className="widget-note">No chats yet. Ask something above to start one.</p>;
  return (
    <div className="widget-list">
      {recent.map((s) => (
        <button
          key={s.space_id}
          type="button"
          onClick={() => navigate({ view: "space", spaceId: s.space_id })}
        >
          <span>{s.name}</span>
          <small>
            {STATE[s.activity_state ?? "idle"] ?? (s.last_activity_at ? ago(s.last_activity_at) : "")}
          </small>
        </button>
      ))}
    </div>
  );
}
