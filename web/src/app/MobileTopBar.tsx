import { mobilePageTitle } from "./mobile-page-title";
import { useUnread } from "@/components/notifications/unread/useUnread";
import { Button } from "@/components/ui/Button";
import { formatBadgeCount } from "@/lib/notifications/notifications-api";
import type { AppRoute } from "@/lib/navigation/route-types";
import { Bell, Command as CommandIcon, Menu } from "lucide-react";
import { useNavLayout } from "./hooks/useNavLayout";

type MobileTopBarProps = {
  route: AppRoute;
  navLayout: ReturnType<typeof useNavLayout>;
  navigate: (next: AppRoute, replace?: boolean, opts?: { confirmed?: boolean }) => void;
  unread: ReturnType<typeof useUnread>;
  hasUnreadRooms: boolean;
};
export function MobileTopBar({ route, navLayout, navigate, unread, hasUnreadRooms }: MobileTopBarProps) {
  const { mobileNavOpen, setCmdOpen, openMobileNav } = navLayout;

  return (
    <div className="mobile-bar" inert={mobileNavOpen || undefined}>
      <Button
        size="icon"
        variant="ghost"
        className="mobile-menu-btn"
        aria-label="Open navigation"
        onClick={openMobileNav}
      >
        <Menu size={17} />
        {hasUnreadRooms && (
          <>
            <span className="mobile-menu-dot" aria-hidden="true" />
            <span className="sr-only">Unread chats</span>
          </>
        )}
      </Button>
      <strong className="truncate text-[14px] font-semibold tracking-[-0.015em]">
        {mobilePageTitle(route)}
      </strong>
      <div className="flex items-center gap-1">
        <Button
          size="icon"
          variant="ghost"
          aria-label="Open notifications"
          onClick={() => navigate({ view: "notifications", tab: "list" })}
          style={{ position: "relative" }}
        >
          <Bell size={15} />
          {unread.notificationCount > 0 && (
            <span className="ri-badge mention mobile-bell-badge">
              {formatBadgeCount(unread.notificationCount, unread.cap)}
            </span>
          )}
        </Button>
        <Button
          size="icon"
          variant="ghost"
          aria-label="Open command palette"
          onClick={() => setCmdOpen(true)}
        >
          <CommandIcon size={15} />
        </Button>
      </div>
    </div>
  );
}
