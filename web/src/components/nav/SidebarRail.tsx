import type { Person } from "@/lib/api";
import { formatBadgeCount } from "@/lib/notifications/notifications-api";
import type { AppRoute } from "@/lib/navigation/route-types";
import { cn } from "@/lib/utils";
import { House, Inbox, type LucideIcon, MessageSquare, Search, Sparkles } from "lucide-react";
import { AccountMenu } from "./AccountMenu";
import type { SidebarProps } from "./sidebar-types";
import { useSidebarContent } from "./useSidebarContent";

type SidebarRailProps = {
  p: SidebarProps;
  me: Person;
  route: AppRoute;
  rail: boolean;
  sidebarContent: ReturnType<typeof useSidebarContent>;
};

type RailInboxButtonProps = {
  p: SidebarProps;
  route: AppRoute;
  otherNotifications: number;
  waiting: number;
  inboxPlace: {
    route: AppRoute;
    label: string;
    icon: LucideIcon;
    views: AppRoute["view"][];
    flag?: string;
    anyFlags?: { flag: string; route: AppRoute }[];
  };
};

function RailInboxButton({ p, route, otherNotifications, waiting, inboxPlace }: RailInboxButtonProps) {
  return (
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
  );
}

type RailRoomsButtonProps = {
  route: AppRoute;
  rail: boolean;
  hasUnreadOtherChats: boolean;
  handleChatsRailClick: () => void;
};

function RailRoomsButton({ route, rail, hasUnreadOtherChats, handleChatsRailClick }: RailRoomsButtonProps) {
  return (
    <button
      type="button"
      className={cn("whisper-btn", route.view === "space" && "on")}
      aria-current={route.view === "space" ? "page" : undefined}
      aria-expanded={route.view === "space" ? !rail : undefined}
      aria-label={rail && hasUnreadOtherChats ? "Chats and spaces, unread updates" : "Chats and spaces"}
      title={
        route.view === "space" ? (rail ? "Show chat list (⌘\\)" : "Hide chat list (⌘\\)") : "Chats & Spaces"
      }
      onClick={handleChatsRailClick}
    >
      <MessageSquare size={17} />
      {rail && hasUnreadOtherChats && <span className="nav-rail-dot" aria-hidden="true" />}
    </button>
  );
}

export function SidebarRail({ p, me, route, rail, sidebarContent }: SidebarRailProps) {
  const {
    otherNotifications,
    waiting,
    homePlace,
    inboxPlace,
    toolPlaces,
    homeRoute,
    hasUnreadOtherChats,
    handleChatsRailClick,
  } = sidebarContent;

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
          <RailInboxButton
            p={p}
            route={route}
            otherNotifications={otherNotifications}
            waiting={waiting}
            inboxPlace={inboxPlace}
          />
        )}

        <RailRoomsButton
          route={route}
          rail={rail}
          hasUnreadOtherChats={hasUnreadOtherChats}
          handleChatsRailClick={handleChatsRailClick}
        />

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
