import {
  AppWindow,
  Brain,
  Calculator,
  House,
  Inbox,
  Search,
  Shapes,
  Sparkles,
  Table2,
  Workflow,
  X,
  type LucideIcon,
} from "lucide-react";
import { type ReactElement, useMemo, useState } from "react";

import type { Person, Space } from "@/lib/api";
import { useFeatures } from "@/lib/account/feature-flags";
import { formatBadgeCount } from "@/lib/notifications/notifications-api";
import type { AppRoute } from "@/lib/navigation/route-types";
import { cn } from "@/lib/utils";
import type { SidebarProps } from "./sidebar-types";
import { useSidebarContent } from "./useSidebarContent";
import { ExpandedSidebar } from "./ExpandedSidebar";
import { AccountMenu } from "./AccountMenu";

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

type SidebarDrawerProps = {
  p: SidebarProps;
  me: Person;
  route: AppRoute;
  visiblePlaces: {
    route: AppRoute;
    label: string;
    icon: LucideIcon;
    views: AppRoute["view"][];
    flag?: string;
    anyFlags?: { flag: string; route: AppRoute }[];
  }[];
  otherNotifications: number;
  waiting: number;
  homeRoute: AppRoute;
  chatAndSpaceLists: ReactElement;
};

function SidebarDrawer({
  p,
  me,
  route,
  visiblePlaces,
  otherNotifications,
  waiting,
  homeRoute,
  chatAndSpaceLists,
}: SidebarDrawerProps) {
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
          <button type="button" className="icon-tiny" aria-label="Close navigation" onClick={p.onCloseMobile}>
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
  const sidebarContent = useSidebarContent({
    p,
    route,
    activeSpaceId,
    visiblePlaces,
    mine,
    chats,
    closed,
    open,
    reveal,
  });
  const { otherNotifications, waiting, homeRoute, chatAndSpaceLists } = sidebarContent;
  if (p.mobileOpen) {
    return (
      <SidebarDrawer
        p={p}
        me={me}
        route={route}
        visiblePlaces={visiblePlaces}
        otherNotifications={otherNotifications}
        waiting={waiting}
        homeRoute={homeRoute}
        chatAndSpaceLists={chatAndSpaceLists}
      />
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
      sidebarContent={sidebarContent}
    />
  );
}
