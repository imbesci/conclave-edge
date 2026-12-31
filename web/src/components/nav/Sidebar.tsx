import {
  AppWindow,
  Archive,
  ArchiveRestore,
  BellOff,
  Brain,
  Calculator,
  ChevronRight,
  ChevronsUpDown,
  Hash,
  House,
  Inbox,
  Loader2,
  LogOut,
  MessageSquare,
  Moon,
  PanelLeft,
  Pencil,
  Plus,
  Search,
  Settings,
  Shapes,
  Shield,
  SlidersHorizontal,
  Sparkles,
  Sun,
  Table2,
  Workflow,
  X,
  type LucideIcon,
} from "lucide-react";
import { MatrixLoader } from "@/components/affectui/thinking-state";
import { type JSX, useEffect, useMemo, useRef, useState, type ReactNode } from "react";

import type { Person, Space } from "@/lib/api";
import { useFeatures } from "@/lib/feature-flags";
import { pickRows } from "@/lib/nav";
import { formatBadgeCount, type RoomUnread } from "@/lib/notifications";
import type { AppRoute } from "@/lib/router";
import { cn } from "@/lib/utils";
import { Avatar } from "../ui/primitives";

const PLACES: {
  label: string;
  icon: LucideIcon;
  route: AppRoute;
  views: AppRoute["view"][];
  flag?: string;
  anyFlags?: { flag: string; route: AppRoute }[];
}[] = [
  { label: "Home", icon: House, route: { view: "board" }, views: ["board"], flag: "board" },
  { label: "Inbox", icon: Inbox, route: { view: "inbox" }, views: ["inbox", "notifications", "digest"] },
  { label: "Memories", icon: Brain, route: { view: "memories" }, views: ["memories"], flag: "memory" },
  {
    label: "Data rooms",
    icon: Table2,
    route: { view: "grids" },
    views: ["grids", "grid"],
    flag: "data_rooms",
  },
  {
    label: "Calculators",
    icon: Calculator,
    route: { view: "scenarios" },
    views: ["scenarios", "scenario", "calculator-builder"],
    flag: "calculators",
  },
  {
    label: "Diagrams",
    icon: Shapes,
    route: { view: "diagrams" },
    views: ["diagrams", "diagram"],
    flag: "diagrams",
  },
  { label: "Pages", icon: AppWindow, route: { view: "pages" }, views: ["pages", "page"], flag: "pages" },
  {
    label: "Automations",
    icon: Workflow,
    route: { view: "workflows" },
    views: ["workflows", "monitors", "skills"],
    anyFlags: [
      { flag: "workflows", route: { view: "workflows" } },
      { flag: "monitors", route: { view: "monitors" } },
      { flag: "skills", route: { view: "skills" } },
    ],
  },
];

const CHATS_SHOWN = 5;
const SPACES_SHOWN = 8;
const FILTER_FROM = 12;

type SidebarProps = {
  me: Person;
  route: AppRoute;
  spaces: Space[];
  activeSpaceId: string | null;
  lastSpaceId?: string | null;
  unreadBySpace: Record<string, RoomUnread | undefined>;
  unreadCap: number;
  approvals: number;
  notifications: number;
  approvalNotifications?: number;
  hasAdmin: boolean;
  isDark: boolean;
  devSignIn: boolean;
  collapsed: boolean;
  mobileOpen: boolean;
  resizing: boolean;
  width: number;
  navRef: React.RefObject<HTMLElement | null>;
  onShowArchived: (show: boolean) => void;
  onCollapse: (collapsed: boolean) => void;
  onCloseMobile: () => void;
  onResizeStart: (e: React.PointerEvent) => void;
  onNavigate: (route: AppRoute) => void;
  onSearch: () => void;
  onNewChat: () => void;
  onRename: (space: Space, name: string) => void;
  onArchive: (space: Space, archived: boolean) => void;
  onToggleTheme: () => void;
  onPreferences: () => void;
  onSignOut: () => void;
  onHoverSpace: (spaceId: string) => void;
  onHoverPlace: (view: AppRoute["view"]) => void;
  onHoverEnd: () => void;
};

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

type UseSidebarListsOptions = {
  p: SidebarProps;
  activeSpaceId: string | null;
  chats: Space[];
  closed: Space[];
  open: { archived: boolean; closed: boolean };
  reveal: (next: Partial<{ archived: boolean; closed: boolean }>) => void;
  archived: Space[];
  shared: Space[];
  isUnread: (s: Space) => boolean;
  row: (s: Space) => JSX.Element;
};

function useSidebarLists({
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
}: UseSidebarListsOptions) {
  const mustShow = (s: Space) =>
    s.space_id === activeSpaceId ||
    isUnread(s) ||
    s.activity_state === "working" ||
    s.activity_state === "needs_input";
  const [expandedAll, setExpandedAll] = useState({ chats: false, spaces: false });
  const chatAndSpaceLists = (
    <div className="nav-lists">
      <Section
        id="chats"
        title="Chats"
        spaces={chats}
        shown={CHATS_SHOWN}
        mustShow={mustShow}
        row={row}
        forceOpen={open.archived}
        all={expandedAll.chats}
        onToggleAll={() => setExpandedAll((prev) => ({ ...prev, chats: !prev.chats }))}
        add={{ label: "New personal session", onClick: p.onNewChat }}
        empty="No chats yet"
        footer={
          <>
            {open.archived &&
              archived.map((s) => (
                <div key={s.space_id} className="session-item is-archived">
                  <button
                    type="button"
                    className={cn("ri", s.space_id === activeSpaceId && "on")}
                    aria-current={s.space_id === activeSpaceId ? "page" : undefined}
                    onClick={() => p.onNavigate({ view: "space", spaceId: s.space_id })}
                  >
                    <span className="ri-slot">
                      <Archive size={13} />
                    </span>
                    <span className="ri-lbl">{s.name}</span>
                  </button>
                  <div className="session-hover-acts">
                    <button
                      type="button"
                      className="icon-tiny"
                      title="Restore session"
                      aria-label={`Restore ${s.name}`}
                      onClick={() => p.onArchive(s, false)}
                    >
                      <ArchiveRestore size={13} />
                    </button>
                  </div>
                </div>
              ))}
            {p.mobileOpen && (
              <button
                type="button"
                className="nav-more"
                aria-expanded={open.archived}
                onClick={() => reveal({ archived: !open.archived })}
              >
                {open.archived ? (archived.length ? "Hide archived" : "Nothing archived. Hide") : "Archived"}
              </button>
            )}
          </>
        }
      />
      <Section
        id="spaces"
        title="Spaces"
        spaces={shared}
        shown={SPACES_SHOWN}
        mustShow={mustShow}
        row={row}
        forceOpen={open.closed}
        all={expandedAll.spaces}
        onToggleAll={() => setExpandedAll((prev) => ({ ...prev, spaces: !prev.spaces }))}
        add={{ label: "Start a shared space", onClick: () => p.onNavigate({ view: "new-room" }) }}
        empty="No shared spaces yet"
        footer={
          <>
            {open.closed && closed.map(row)}
            <button
              type="button"
              className="nav-more"
              aria-expanded={open.closed}
              onClick={() => reveal({ closed: !open.closed })}
            >
              {open.closed ? (closed.length ? "Hide closed" : "Nothing closed. Hide") : "Closed"}
            </button>
          </>
        }
      />
    </div>
  );
  return chatAndSpaceLists;
}

function useSidebarContent({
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

type ExpandedSidebarProps = {
  p: SidebarProps;
  me: Person;
  route: AppRoute;
  rail: boolean;
  open: { archived: boolean; closed: boolean };
  reveal: (next: Partial<{ archived: boolean; closed: boolean }>) => void;
  archived: Space[];
  otherNotifications: number;
  waiting: number;
  homePlace:
    | {
        route: AppRoute;
        label: string;
        icon: LucideIcon;
        views: AppRoute["view"][];
        flag?: string;
        anyFlags?: { flag: string; route: AppRoute }[];
      }
    | undefined;
  inboxPlace:
    | {
        route: AppRoute;
        label: string;
        icon: LucideIcon;
        views: AppRoute["view"][];
        flag?: string;
        anyFlags?: { flag: string; route: AppRoute }[];
      }
    | undefined;
  toolPlaces: {
    route: AppRoute;
    label: string;
    icon: LucideIcon;
    views: AppRoute["view"][];
    flag?: string;
    anyFlags?: { flag: string; route: AppRoute }[];
  }[];
  homeRoute: AppRoute;
  hasUnreadOtherChats: boolean;
  handleChatsRailClick: () => void;
  chatAndSpaceLists: JSX.Element;
};

type SidebarRailProps = {
  p: SidebarProps;
  me: Person;
  route: AppRoute;
  rail: boolean;
  otherNotifications: number;
  waiting: number;
  homePlace:
    | {
        route: AppRoute;
        label: string;
        icon: LucideIcon;
        views: AppRoute["view"][];
        flag?: string;
        anyFlags?: { flag: string; route: AppRoute }[];
      }
    | undefined;
  inboxPlace:
    | {
        route: AppRoute;
        label: string;
        icon: LucideIcon;
        views: AppRoute["view"][];
        flag?: string;
        anyFlags?: { flag: string; route: AppRoute }[];
      }
    | undefined;
  toolPlaces: {
    route: AppRoute;
    label: string;
    icon: LucideIcon;
    views: AppRoute["view"][];
    flag?: string;
    anyFlags?: { flag: string; route: AppRoute }[];
  }[];
  homeRoute: AppRoute;
  hasUnreadOtherChats: boolean;
  handleChatsRailClick: () => void;
};

function SidebarRail({
  p,
  me,
  route,
  rail,
  otherNotifications,
  waiting,
  homePlace,
  inboxPlace,
  toolPlaces,
  homeRoute,
  hasUnreadOtherChats,
  handleChatsRailClick,
}: SidebarRailProps) {
  return (
    <div className="whisper-rail">
      <div className="whisper-rail-icons">
        <button
          type="button"
          className="whisper-brand"
          title={rail ? "Expand chat list (⌘\\)" : "Conclave"}
          aria-label={rail ? "Expand sidebar" : "Conclave home"}
          onClick={() => (rail ? p.onCollapse(false) : p.onNavigate(homeRoute))}
        >
          <Sparkles size={16} />
        </button>

        <button
          type="button"
          className="whisper-btn"
          data-testid="sidebar-search-btn"
          title="Search or run a command (⌘K)"
          aria-label="Search everything"
          onClick={p.onSearch}
        >
          <Search size={17} />
          <span className="sr-only">Search</span>
        </button>

        {homePlace && (
          <button
            type="button"
            className={cn("whisper-btn", route.view === "board" && "on")}
            aria-current={route.view === "board" ? "page" : undefined}
            title={homePlace.label}
            onClick={() => p.onNavigate(homePlace.route)}
          >
            <House size={17} />
            <span className="sr-only">{homePlace.label}</span>
          </button>
        )}

        {inboxPlace && (
          <button
            type="button"
            className={cn("whisper-btn", inboxPlace.views.includes(route.view) && "on")}
            aria-current={inboxPlace.views.includes(route.view) ? "page" : undefined}
            title={
              waiting > 0
                ? `Inbox (${[p.approvals && `${p.approvals} to approve`, otherNotifications && `${otherNotifications} unread`].filter(Boolean).join(", ")})`
                : "Inbox"
            }
            onMouseEnter={() => p.onHoverPlace(inboxPlace.route.view)}
            onMouseLeave={p.onHoverEnd}
            onClick={() => p.onNavigate(inboxPlace.route)}
          >
            <Inbox size={17} />
            <span className="sr-only">{inboxPlace.label}</span>
            {waiting > 0 && (
              <span
                className={cn("nav-rail-badge", p.approvals > 0 && "is-warn")}
                aria-label={`${waiting} waiting`}
              >
                {formatBadgeCount(waiting, p.unreadCap)}
              </span>
            )}
          </button>
        )}

        <button
          type="button"
          className={cn("whisper-btn", route.view === "space" && "on")}
          aria-current={route.view === "space" ? "page" : undefined}
          aria-expanded={route.view === "space" ? !rail : undefined}
          aria-label={rail && hasUnreadOtherChats ? "Chats and spaces, unread updates" : "Chats and spaces"}
          title={
            route.view === "space"
              ? rail
                ? "Show chat list (⌘\\)"
                : "Hide chat list (⌘\\)"
              : "Chats & Spaces"
          }
          onClick={handleChatsRailClick}
        >
          <MessageSquare size={17} />
          {rail && hasUnreadOtherChats && <span className="nav-rail-dot" aria-hidden="true" />}
        </button>

        {toolPlaces.length > 0 && <div className="whisper-sep" role="separator" />}

        {toolPlaces.map((place) => {
          const on = place.views.includes(route.view);
          return (
            <button
              key={place.label}
              type="button"
              className={cn("whisper-btn", on && "on")}
              aria-current={on ? "page" : undefined}
              title={place.label}
              onMouseEnter={() => p.onHoverPlace(place.route.view)}
              onMouseLeave={p.onHoverEnd}
              onClick={() => p.onNavigate(place.route)}
            >
              <place.icon size={17} />
              <span className="sr-only">{place.label}</span>
            </button>
          );
        })}
      </div>

      <AccountMenu {...p} rail={true} me={me} />
    </div>
  );
}

function ExpandedSidebar({
  p,
  me,
  route,
  rail,
  open,
  reveal,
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
}: ExpandedSidebarProps) {
  return (
    <nav
      ref={p.navRef}
      className={cn("nav is-whisper", rail && "is-rail", p.resizing && "sidebar-resizing")}
      style={{ "--nav-w": rail ? "56px" : `${p.width}px` } as React.CSSProperties}
      aria-label="Workspace navigation"
    >
      {!rail && (
        <div
          className="nav-resizer"
          role="separator"
          aria-orientation="vertical"
          aria-label="Resize navigation sidebar"
          onPointerDown={p.onResizeStart}
        />
      )}

      <SidebarRail
        p={p}
        me={me}
        route={route}
        rail={rail}
        otherNotifications={otherNotifications}
        waiting={waiting}
        homePlace={homePlace}
        inboxPlace={inboxPlace}
        toolPlaces={toolPlaces}
        homeRoute={homeRoute}
        hasUnreadOtherChats={hasUnreadOtherChats}
        handleChatsRailClick={handleChatsRailClick}
      />

      {!rail && (
        <div className="whisper-drawer">
          <div className="whisper-drawer-head">
            <span className="whisper-drawer-brand">Conclave</span>
            <div className="whisper-drawer-acts">
              <button
                type="button"
                className="whisper-new-btn"
                title="New personal session"
                aria-label="New personal session"
                onClick={p.onNewChat}
              >
                <Plus size={14} />
              </button>
              <button
                type="button"
                className="icon-tiny nav-collapse"
                title="Hide chat list (⌘\\)"
                aria-label="Collapse sidebar"
                onClick={() => p.onCollapse(true)}
              >
                <PanelLeft size={14} />
              </button>
            </div>
          </div>

          {chatAndSpaceLists}

          <div className="whisper-drawer-foot">
            <button
              type="button"
              className="whisper-foot-btn"
              aria-expanded={open.archived}
              onClick={() => reveal({ archived: !open.archived })}
            >
              {open.archived
                ? archived.length
                  ? `Hide archived (${archived.length})`
                  : "No archived"
                : "Archived"}
            </button>
            <button
              type="button"
              className="whisper-foot-kbd"
              title="Search or run a command (⌘K)"
              onClick={p.onSearch}
            >
              ⌘K
            </button>
          </div>
        </div>
      )}
    </nav>
  );
}

export function Sidebar(p: SidebarProps) {
  const { me, route, spaces, activeSpaceId } = p;
  const features = useFeatures();
  const visiblePlaces = useMemo(
    () =>
      PLACES.flatMap((place) => {
        if (place.flag && features[place.flag] === false) return [];
        if (place.anyFlags) {
          const first = place.anyFlags.find((c) => features[c.flag] !== false);
          if (!first) return [];
          return [{ ...place, route: first.route }];
        }
        return [place];
      }),
    [features],
  );
  const rail = p.collapsed && !p.mobileOpen;
  const mine = useMemo(() => spaces.filter((s) => s.member), [spaces]);
  const chats = useMemo(() => {
    const list = mine.filter((s) => s.kind === "personal" && !s.archived_at);
    const busy = (s: Space) => s.activity_state === "working" || s.activity_state === "needs_input";
    return [...list.filter(busy), ...list.filter((s) => !busy(s))];
  }, [mine]);
  const closed = useMemo(() => mine.filter((s) => s.kind !== "personal" && s.archived_at), [mine]);
  const [open, setOpen] = useState({ archived: false, closed: false });
  const reveal = (next: Partial<typeof open>) => {
    const now = { ...open, ...next };
    setOpen(now);
    p.onShowArchived(now.archived || now.closed);
  };
  const {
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
  } = useSidebarContent({ p, route, activeSpaceId, visiblePlaces, mine, chats, closed, open, reveal });
  if (p.mobileOpen) {
    return (
      <nav
        ref={p.navRef}
        tabIndex={-1}
        role="dialog"
        aria-modal={true}
        className={cn("nav mobile-open", p.resizing && "sidebar-resizing")}
        aria-label="Workspace navigation"
      >
        <div className="nav-top">
          <div className="nav-brand-row">
            <button
              type="button"
              className="nav-brand"
              aria-label="Conclave home"
              onClick={() => p.onNavigate(homeRoute)}
            >
              <span className="brand-mark sm">
                <Sparkles size={13} />
              </span>
              <strong>Conclave</strong>
            </button>
            <button
              type="button"
              className="icon-tiny"
              aria-label="Close navigation"
              onClick={p.onCloseMobile}
            >
              <X size={16} />
            </button>
          </div>

          <button
            type="button"
            className="ri"
            data-testid="sidebar-search-btn"
            title="Search or run a command (⌘K)"
            aria-label="Search everything"
            onClick={p.onSearch}
          >
            <Search size={15} />
            <span className="ri-lbl">Search</span>
          </button>
          {visiblePlaces.map((place) => {
            const on = place.views.includes(route.view);
            const count = place.label === "Inbox" ? waiting : 0;
            return (
              <button
                key={place.label}
                type="button"
                className={cn("ri", on && "on")}
                aria-current={on ? "page" : undefined}
                onMouseEnter={() => p.onHoverPlace(place.route.view)}
                onMouseLeave={p.onHoverEnd}
                onClick={() => p.onNavigate(place.route)}
              >
                <place.icon size={15} />
                <span className="ri-lbl">{place.label}</span>
                {count > 0 && (
                  <span
                    className={cn("ri-badge", p.approvals > 0 ? "warn" : "mention")}
                    title={[
                      p.approvals && `${p.approvals} to approve`,
                      otherNotifications && `${otherNotifications} unread`,
                    ]
                      .filter(Boolean)
                      .join(", ")}
                  >
                    {formatBadgeCount(waiting, p.unreadCap)}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {chatAndSpaceLists}

        <AccountMenu {...p} rail={false} me={me} />
      </nav>
    );
  }
  return (
    <ExpandedSidebar
      p={p}
      me={me}
      route={route}
      rail={rail}
      open={open}
      reveal={reveal}
      archived={archived}
      otherNotifications={otherNotifications}
      waiting={waiting}
      homePlace={homePlace}
      inboxPlace={inboxPlace}
      toolPlaces={toolPlaces}
      homeRoute={homeRoute}
      hasUnreadOtherChats={hasUnreadOtherChats}
      handleChatsRailClick={handleChatsRailClick}
      chatAndSpaceLists={chatAndSpaceLists}
    />
  );
}

function Section({
  id,
  title,
  spaces,
  shown,
  mustShow,
  row,
  forceOpen,
  all,
  onToggleAll,
  add,
  empty,
  footer,
}: {
  id: string;
  title: string;
  spaces: Space[];
  shown: number;
  mustShow: (s: Space) => boolean;
  row: (s: Space) => ReactNode;
  forceOpen?: boolean;
  all: boolean;
  onToggleAll: () => void;
  add: { label: string; onClick: () => void };
  empty: string;
  footer?: ReactNode;
}) {
  const key = `conclave.nav.${id}`;
  const [open, setOpen] = useState(() => {
    try {
      return localStorage.getItem(key) !== "closed";
    } catch {
      return true;
    }
  });
  const isOpen = open || Boolean(forceOpen);
  const [filter, setFilter] = useState("");
  const wanted = filter.trim().toLowerCase();
  const rows = wanted
    ? spaces.filter((s) => s.name.toLowerCase().includes(wanted))
    : all
      ? spaces
      : pickRows(spaces, shown, mustShow);
  const hidden = spaces.length - rows.length;
  const toggle = () => {
    const next = !isOpen;
    setOpen(next);
    try {
      localStorage.setItem(key, next ? "open" : "closed");
    } catch {}
  };
  return (
    <section className="nav-sec" aria-label={title}>
      <div className="nav-sec-head">
        <button type="button" className="nav-sec-title" aria-expanded={isOpen} onClick={toggle}>
          {title}
          <ChevronRight size={12} className={cn("nav-sec-chev", isOpen && "is-open")} />
        </button>
        <button
          type="button"
          className="icon-tiny"
          title={add.label}
          aria-label={add.label}
          onClick={add.onClick}
        >
          <Plus size={14} />
        </button>
      </div>
      {isOpen && (
        <div className="nav-group">
          {all && spaces.length > FILTER_FROM && (
            <input
              className="nav-filter"
              value={filter}
              autoFocus
              placeholder={`Filter ${title.toLowerCase()}…`}
              aria-label={`Filter ${title.toLowerCase()}`}
              onChange={(e) => setFilter(e.target.value)}
              onKeyDown={(e) => {
                if (e.key !== "Escape") return;
                e.stopPropagation();
                if (filter) setFilter("");
                else onToggleAll();
              }}
            />
          )}
          {rows.map(row)}
          {rows.length === 0 && <div className="nav-empty">{wanted ? "No match" : empty}</div>}
          {!wanted && (hidden > 0 || (all && spaces.length > shown)) && (
            <button
              type="button"
              className="nav-more"
              aria-expanded={all}
              onClick={() => {
                onToggleAll();
                setFilter("");
              }}
            >
              {all ? "Show fewer" : `Show ${hidden} more`}
            </button>
          )}
          {footer}
        </div>
      )}
    </section>
  );
}

function SpaceRow({
  space,
  active,
  unread,
  room,
  cap,
  onOpen,
  onHover,
  onHoverEnd,
  onRename,
  onArchive,
}: {
  space: Space;
  active: boolean;
  unread: boolean;
  room?: RoomUnread;
  cap: number;
  onOpen: () => void;
  onHover: () => void;
  onHoverEnd: () => void;
  onRename?: (name: string) => void;
  onArchive?: () => void;
}) {
  const working = space.activity_state === "working";
  const needsYou = space.activity_state === "needs_input";
  const [draft, setDraft] = useState<string | null>(null);
  const save = () => {
    if (draft !== null) onRename?.(draft);
    setDraft(null);
  };
  if (draft !== null) {
    return (
      <form
        className="session-item"
        onSubmit={(e) => {
          e.preventDefault();
          save();
        }}
      >
        <input
          autoFocus
          className="nav-filter"
          aria-label={`Rename ${space.name}`}
          value={draft}
          onFocus={(e) => e.target.select()}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={save}
          onKeyDown={(e) => {
            if (e.key !== "Escape") return;
            e.stopPropagation();
            setDraft(null);
          }}
        />
      </form>
    );
  }
  return (
    <div
      className={cn("session-item", active && "is-active")}
      onMouseEnter={onHover}
      onMouseLeave={onHoverEnd}
    >
      <button
        type="button"
        className={cn("ri", active && "on", !active && unread && "is-unread", room?.muted && "is-muted")}
        aria-current={active ? "page" : undefined}
        title={space.name}
        onClick={onOpen}
      >
        {(working || needsYou || space.kind === "division") && (
          <span className="ri-slot">
            {working ? (
              <span aria-label="Working" className="inline-flex items-center justify-center">
                <MatrixLoader size={12} active />
              </span>
            ) : needsYou ? (
              <span className="nav-needs-you" title="Waiting for you" aria-label="Waiting for you" />
            ) : (
              <Hash size={13} />
            )}
          </span>
        )}
        <span className="ri-lbl">{space.name}</span>
        {(!active || space.kind !== "personal") && (
          <RoomBadges room={room} cap={cap} personal={space.kind === "personal"} />
        )}
      </button>
      {onRename && onArchive && (
        <div className="session-hover-acts">
          <button
            type="button"
            className="icon-tiny"
            title="Rename"
            aria-label={`Rename ${space.name}`}
            onClick={() => setDraft(space.name)}
          >
            <Pencil size={12} />
          </button>
          <button
            type="button"
            className="icon-tiny"
            title="Archive session"
            aria-label="Archive session"
            onClick={onArchive}
          >
            <Archive size={12} />
          </button>
        </div>
      )}
    </div>
  );
}

function RoomBadges({ room, cap, personal }: { room?: RoomUnread; cap: number; personal: boolean }) {
  if (!room) return null;
  const showUnread = !room.muted && room.unread > 0;
  const showDot = !room.muted && ((personal && showUnread) || (!showUnread && room.marked_unread));
  const showMentions = room.mentions > 0;
  if (!room.muted && !showUnread && !showDot && !showMentions) return null;
  return (
    <span className="ri-badges">
      {room.muted && <BellOff size={11} className="text-muted-foreground shrink-0" aria-label="Muted" />}
      {showMentions && (
        <span className="ri-badge mention" aria-label={`${room.mentions} unread mentions`}>
          @{formatBadgeCount(room.mentions, cap)}
        </span>
      )}
      {showDot && <span className="unread-dot" aria-label="Unread update" />}
      {showUnread && !personal && (
        <span className="ri-badge" aria-label={`${room.unread} unread messages`}>
          {formatBadgeCount(room.unread, cap)}
        </span>
      )}
    </span>
  );
}

function AccountMenu({
  me,
  route,
  rail,
  hasAdmin,
  isDark,
  devSignIn,
  onNavigate,
  onPreferences,
  onToggleTheme,
  onSignOut,
  onHoverPlace,
  onHoverEnd,
}: SidebarProps & { rail: boolean }) {
  const [open, setOpen] = useState(false);
  const boxRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    boxRef.current?.querySelector<HTMLButtonElement>(".nav-menu button")?.focus();
    const away = (e: PointerEvent) => {
      if (!boxRef.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", away, true);
    return () => document.removeEventListener("pointerdown", away, true);
  }, [open]);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const onKeyDown = (e: React.KeyboardEvent) => {
    if (!open) return;
    if (e.key === "Escape") {
      e.stopPropagation();
      setOpen(false);
      triggerRef.current?.focus();
      return;
    }
    const step = e.key === "ArrowDown" ? 1 : e.key === "ArrowUp" ? -1 : 0;
    if (!step) return;
    e.preventDefault();
    const items = [...(boxRef.current?.querySelectorAll<HTMLButtonElement>(".nav-menu button") ?? [])];
    const at = items.indexOf(document.activeElement as HTMLButtonElement);
    items[(at + step + items.length) % items.length]?.focus();
  };
  const pick = (act: () => void) => () => {
    setOpen(false);
    act();
  };
  const place = (view: AppRoute["view"], label: string, icon: ReactNode, act: () => void) => (
    <button
      type="button"
      role="menuitem"
      className={cn("ri", route.view === view && "on")}
      aria-current={route.view === view ? "page" : undefined}
      onMouseEnter={() => onHoverPlace(view)}
      onMouseLeave={onHoverEnd}
      onClick={pick(act)}
    >
      {icon}
      <span className="ri-lbl">{label}</span>
    </button>
  );
  const here = ["preferences", "admin", "compliance"].includes(route.view);
  return (
    <div className="me" ref={boxRef} onKeyDown={onKeyDown}>
      <div className="nav-menu" role="menu" aria-label="Account" hidden={!open}>
        {place("preferences", "Preferences", <Settings size={15} />, onPreferences)}
        {place("compliance", "Compliance", <Shield size={15} />, () => onNavigate({ view: "compliance" }))}
        {hasAdmin &&
          place("admin", "Admin config", <SlidersHorizontal size={15} />, () =>
            onNavigate({ view: "admin", tab: "approvals" }),
          )}
        <div className="nav-menu-sep" role="separator" />
        <button
          type="button"
          role="menuitem"
          className="ri"
          aria-label="Toggle theme"
          onClick={pick(onToggleTheme)}
        >
          {isDark ? <Sun size={15} /> : <Moon size={15} />}
          <span className="ri-lbl">{isDark ? "Light mode" : "Dark mode"}</span>
        </button>
        <button type="button" role="menuitem" className="ri" aria-label="Sign out" onClick={pick(onSignOut)}>
          <LogOut size={15} />
          <span className="ri-lbl">{devSignIn ? "Switch user" : "Sign out"}</span>
        </button>
      </div>
      <button
        ref={triggerRef}
        type="button"
        className={cn("nav-account", here && "on")}
        data-testid="account-menu-btn"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={`${me.display_name}, account menu`}
        title={rail ? me.display_name : undefined}
        onClick={() => setOpen(!open)}
      >
        <Avatar pid={me.principal_id} name={me.display_name} />
        {rail ? (
          <span className="sr-only">{me.display_name}</span>
        ) : (
          <>
            <span className="ri-lbl">{me.display_name}</span>
            <ChevronsUpDown size={13} />
          </>
        )}
      </button>
    </div>
  );
}
