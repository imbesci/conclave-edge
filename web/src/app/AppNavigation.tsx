import { Sidebar } from "@/components/nav/Sidebar";
import { useUnread } from "@/components/notifications/unread/useUnread";
import {
  type Space,
  type Person,
  prefetchSpace,
  prefetchInbox,
  prefetchCompliance,
  prefetchAdmin,
} from "@/lib/api";
import type { AppRoute } from "@/lib/navigation/route-types";
import type { RefObject, Dispatch, SetStateAction } from "react";
import { useNavLayout } from "./hooks/useNavLayout";
import { useShellActions } from "./hooks/useShellActions";
import { useWorkspaceActions } from "./hooks/useWorkspaceActions";

type AppNavigationProps = {
  isDark: boolean;
  toggleTheme: () => void;
  route: AppRoute;
  navLayout: ReturnType<typeof useNavLayout>;
  activeSpaceId: string | null;
  lastSpaceId: string | null;
  spaces: Space[];
  me: Person;
  hasAdminRole: boolean;
  canPlat: boolean;
  mayManageKeys: boolean;
  navRef: RefObject<HTMLElement | null>;
  navigate: (next: AppRoute, replace?: boolean, opts?: { confirmed?: boolean }) => void;
  pendingApprovals: number;
  setShowArchived: Dispatch<SetStateAction<boolean>>;
  handleOpenPreferences: () => void;
  unread: ReturnType<typeof useUnread>;
  authMode: "dev" | "alb" | "entra";
  workspaceActions: ReturnType<typeof useWorkspaceActions>;
  navResizing: boolean;
  shellActions: ReturnType<typeof useShellActions>;
  cancelHoverPrefetch: () => void;
};
export function AppNavigation({
  isDark,
  toggleTheme,
  route,
  navLayout,
  activeSpaceId,
  lastSpaceId,
  spaces,
  me,
  hasAdminRole,
  canPlat,
  mayManageKeys,
  navRef,
  navigate,
  pendingApprovals,
  setShowArchived,
  handleOpenPreferences,
  unread,
  authMode,
  workspaceActions,
  navResizing,
  shellActions,
  cancelHoverPrefetch,
}: AppNavigationProps) {
  const { navCollapsed, setNavCollapsed, effectiveNavWidth, mobileNavOpen, setCmdOpen, closeMobileNav } =
    navLayout;
  const { handleNewPersonalSession, handleRenameSession, handleArchiveSession } = workspaceActions;
  const { handleSignOut, startNavResize, scheduleHoverPrefetch } = shellActions;

  return (
    <Sidebar
      me={me}
      route={route}
      spaces={spaces}
      activeSpaceId={activeSpaceId}
      lastSpaceId={lastSpaceId}
      unreadBySpace={unread.unreadBySpace}
      unreadCap={unread.cap}
      approvals={pendingApprovals}
      notifications={unread.notificationCount}
      approvalNotifications={unread.approvalNotificationCount}
      hasAdmin={hasAdminRole}
      isDark={isDark}
      devSignIn={authMode === "dev"}
      collapsed={navCollapsed}
      mobileOpen={mobileNavOpen}
      resizing={navResizing}
      width={effectiveNavWidth}
      navRef={navRef}
      onShowArchived={setShowArchived}
      onCollapse={setNavCollapsed}
      onCloseMobile={closeMobileNav}
      onResizeStart={startNavResize}
      onNavigate={navigate}
      onSearch={() => setCmdOpen(true)}
      onNewChat={() => void handleNewPersonalSession()}
      onRename={(sp, name) => void handleRenameSession(sp, name)}
      onArchive={(sp, archived) => void handleArchiveSession(sp, archived)}
      onToggleTheme={toggleTheme}
      onPreferences={handleOpenPreferences}
      onSignOut={() => void handleSignOut()}
      onHoverSpace={(id) => scheduleHoverPrefetch(() => prefetchSpace(id))}
      onHoverPlace={(view) => {
        const fetch =
          view === "inbox"
            ? prefetchInbox
            : view === "compliance"
              ? prefetchCompliance
              : view === "admin"
                ? () => prefetchAdmin(canPlat, mayManageKeys)
                : null;
        if (fetch) scheduleHoverPrefetch(fetch);
      }}
      onHoverEnd={cancelHoverPrefetch}
    />
  );
}
