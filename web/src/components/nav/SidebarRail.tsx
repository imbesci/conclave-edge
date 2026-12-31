import { ConclaveMark } from "../ui/ConclaveMark";
import { Tip } from "../ui/Tooltip";
import type { Person } from "@/lib/api";
import { formatBadgeCount } from "@/lib/notifications/notifications-api";
import type { AppRoute } from "@/lib/navigation/route-types";
import { cn } from "@/lib/utils";
import { House, Inbox, MessageSquare, Search } from "lucide-react";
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
        <Tip label="Conclave Inbox" side="right">
          <button
            type="button"
            className="whisper-brand"
            aria-label={rail ? "Expand sidebar" : "Conclave home"}
            onClick={() => (rail ? p.onCollapse(false) : p.onNavigate(homeRoute))}
          >
            <ConclaveMark size={18} />
          </button>
        </Tip>

        <Tip label="Search & commands" shortcut="⌘K" side="right">
          <button
            type="button"
            className="whisper-btn"
            data-testid="sidebar-search-btn"
            aria-label="Search everything"
            onClick={p.onSearch}
          >
            <Search size={17} />
            <span className="sr-only">Search</span>
          </button>
        </Tip>

        {homePlace && (
          <Tip label={homePlace.label} side="right">
            <button
              type="button"
              className={cn("whisper-btn", route.view === "board" && "on")}
              aria-current={route.view === "board" ? "page" : undefined}
              aria-label={homePlace.label}
              onClick={() => p.onNavigate(homePlace.route)}
            >
              <House size={17} />
              <span className="sr-only">{homePlace.label}</span>
            </button>
          </Tip>
        )}

        {inboxPlace &&
          (() => {
            const inboxSummary =
              waiting > 0
                ? `Inbox (${[p.approvals && `${p.approvals} to approve`, otherNotifications && `${otherNotifications} unread`].filter(Boolean).join(", ")})`
                : "Inbox";
            return (
              <Tip label={inboxSummary} side="right">
                <button
                  type="button"
                  className={cn("whisper-btn", inboxPlace.views.includes(route.view) && "on")}
                  aria-current={inboxPlace.views.includes(route.view) ? "page" : undefined}
                  aria-label={inboxSummary}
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
              </Tip>
            );
          })()}

        <Tip
          label={
            route.view === "space" ? (rail ? "Show Chats & Spaces" : "Hide Chats & Spaces") : "Chats & Spaces"
          }
          shortcut="⌘\"
          side="right"
        >
          <button
            type="button"
            className={cn("whisper-btn", route.view === "space" && "on")}
            aria-current={route.view === "space" ? "page" : undefined}
            aria-expanded={route.view === "space" ? !rail : undefined}
            aria-label={rail && hasUnreadOtherChats ? "Chats and spaces, unread updates" : "Chats and spaces"}
            onClick={handleChatsRailClick}
          >
            <MessageSquare size={17} />
            {rail && hasUnreadOtherChats && <span className="nav-rail-dot" aria-hidden="true" />}
          </button>
        </Tip>

        {toolPlaces.length > 0 && <div className="whisper-sep" role="separator" />}

        {toolPlaces.map((place) => {
          const on = place.views.includes(route.view);
          return (
            <Tip key={place.label} label={place.label} side="right">
              <button
                type="button"
                className={cn("whisper-btn", on && "on")}
                aria-current={on ? "page" : undefined}
                onMouseEnter={() => p.onHoverPlace(place.route.view)}
                onMouseLeave={p.onHoverEnd}
                onClick={() => p.onNavigate(place.route)}
              >
                <place.icon size={17} />
                <span className="sr-only">{place.label}</span>
              </button>
            </Tip>
          );
        })}
      </div>

      <AccountMenu {...p} rail={true} me={me} />
    </div>
  );
}
