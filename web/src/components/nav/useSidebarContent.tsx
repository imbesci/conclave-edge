import type { Space } from "@/lib/api";
import type { AppRoute } from "@/lib/navigation/route-types";
import { type LucideIcon } from "lucide-react";
import { useMemo } from "react";
import { SpaceRow } from "./SpaceRow";
import type { SidebarProps } from "./sidebar-types";
import { useSidebarLists } from "./useSidebarLists";

type UseSidebarContentOptions = {
  p: SidebarProps;
  route: AppRoute;
  activeSpaceId: string | null;
  visiblePlaces: {
    route: AppRoute;
    label: string;
    icon: LucideIcon;
    views: AppRoute["view"][];
    flag?: string;
    anyFlags?: { flag: string; route: AppRoute }[];
  }[];
  mine: Space[];
  chats: Space[];
  closed: Space[];
  open: { archived: boolean; closed: boolean };
  reveal: (next: Partial<{ archived: boolean; closed: boolean }>) => void;
};
export function useSidebarContent({
  p,
  route,
  activeSpaceId,
  visiblePlaces,
  mine,
  chats,
  closed,
  open,
  reveal,
}: UseSidebarContentOptions) {
  const archived = useMemo(() => mine.filter((s) => s.kind === "personal" && s.archived_at), [mine]);
  const shared = useMemo(
    () => [
      ...mine.filter((s) => s.kind === "division" && !s.archived_at),
      ...mine.filter((s) => s.kind === "private" && !s.archived_at),
    ],
    [mine],
  );
  const otherNotifications = Math.max(0, p.notifications - (p.approvalNotifications ?? 0));
  const waiting = p.approvals + otherNotifications;
  const unreadOf = (s: Space) => p.unreadBySpace[s.space_id];
  const isUnread = (s: Space) => {
    const r = unreadOf(s);
    return Boolean(r && (r.mentions > 0 || (!r.muted && (r.unread > 0 || r.marked_unread))));
  };
  const homePlace = visiblePlaces.find((pl) => pl.label === "Home");
  const inboxPlace = visiblePlaces.find((pl) => pl.label === "Inbox");
  const toolPlaces = visiblePlaces.filter((pl) => pl !== homePlace && pl !== inboxPlace);
  const homeRoute: AppRoute = homePlace?.route ?? { view: "inbox" };
  const hasUnreadOtherChats = useMemo(
    () =>
      mine.some(
        (s) =>
          !s.archived_at &&
          s.space_id !== activeSpaceId &&
          (s.activity_state === "needs_input" || isUnread(s)),
      ),
    [mine, activeSpaceId, p.unreadBySpace],
  );
  const handleChatsRailClick = () => {
    if (route.view === "space") {
      p.onCollapse(!p.collapsed);
      return;
    }
    if (p.collapsed) p.onCollapse(false);
    const preferredId = activeSpaceId || p.lastSpaceId;
    const target =
      (preferredId && mine.find((s) => s.space_id === preferredId && !s.archived_at)) ||
      chats[0] ||
      shared[0];
    if (target) p.onNavigate({ view: "space", spaceId: target.space_id });
    else p.onNewChat();
  };
  const row = (s: Space) => (
    <SpaceRow
      key={s.space_id}
      space={s}
      active={s.space_id === activeSpaceId}
      unread={isUnread(s)}
      room={unreadOf(s)}
      cap={p.unreadCap}
      onOpen={() => p.onNavigate({ view: "space", spaceId: s.space_id })}
      onHover={() => p.onHoverSpace(s.space_id)}
      onHoverEnd={p.onHoverEnd}
      onRename={s.kind === "personal" ? (name) => p.onRename(s, name) : undefined}
      onArchive={s.kind === "personal" ? () => p.onArchive(s, !s.archived_at) : undefined}
    />
  );
  const chatAndSpaceLists = useSidebarLists({
    p,
    activeSpaceId,
    chats,
    closed,
    open,
    reveal,
    archived,
    shared,
    isUnread,
    row,
  });
  return {
    archived,
    otherNotifications,
    waiting,
    homePlace,
    inboxPlace,
    toolPlaces,
    homeRoute,
    hasUnreadOtherChats,
    handleChatsRailClick,
    chatAndSpaceLists,
  };
}
