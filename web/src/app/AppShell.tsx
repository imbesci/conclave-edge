import { CommandPalette } from "@/components/ui/command-palette/CommandPalette";
import type { Person, Space } from "@/lib/api";
import type { AppRoute } from "@/lib/navigation/route-types";
import { Toaster } from "sonner";
import { AppMain } from "./AppMain";
import { AppNavigation } from "./AppNavigation";
import { useAppSession } from "./hooks/useAppSession";
import { useAppState } from "./hooks/useAppState";
import { useSpaceNavigation } from "./hooks/useSpaceNavigation";
import { MobileTopBar } from "./MobileTopBar";
import { ShortcutsDialog } from "./ShortcutsDialog";

type AppShellProps = {
  appState: ReturnType<typeof useAppState>;
  me: Person;
  spaceNavigation: ReturnType<typeof useSpaceNavigation>;
  appSession: ReturnType<typeof useAppSession>;
};
type ShellNavigationProps = {
  appState: AppShellProps["appState"];
  me: Person;
  spaceNavigation: AppShellProps["spaceNavigation"];
  appSession: AppShellProps["appSession"];
  route: AppShellProps["appState"]["route"];
  unread: AppShellProps["appSession"]["shellState"]["unread"];
  authMode: "dev" | "alb" | "entra";
};
function ShellNavigation({
  appState,
  me,
  spaceNavigation,
  appSession,
  route,
  unread,
  authMode,
}: ShellNavigationProps) {
  const {
    navLayout,
    activeSpaceId,
    lastSpaceId,
    spaces,
    hasAdminRole,
    canPlat,
    mayManageKeys,
    pendingApprovals,
    themeState,
    navHistory,
  } = appState;
  const { setShowArchived, handleOpenPreferences } = spaceNavigation;
  const { workspaceActions, navResizing, shellActions, cancelHoverPrefetch } = appSession;
  const { isDark, toggle: toggleTheme } = themeState;
  const { navRef, navigate } = navHistory;
  return (
    <AppNavigation
      isDark={isDark}
      toggleTheme={toggleTheme}
      route={route}
      navLayout={navLayout}
      activeSpaceId={activeSpaceId}
      lastSpaceId={lastSpaceId}
      spaces={spaces}
      me={me}
      hasAdminRole={hasAdminRole}
      canPlat={canPlat}
      mayManageKeys={mayManageKeys}
      navRef={navRef}
      navigate={navigate}
      pendingApprovals={pendingApprovals}
      setShowArchived={setShowArchived}
      handleOpenPreferences={handleOpenPreferences}
      unread={unread}
      authMode={authMode}
      workspaceActions={workspaceActions}
      navResizing={navResizing}
      shellActions={shellActions}
      cancelHoverPrefetch={cancelHoverPrefetch}
    />
  );
}
type MainAreaProps = {
  appState: AppShellProps["appState"];
  me: Person;
  spaceNavigation: AppShellProps["spaceNavigation"];
  appSession: AppShellProps["appSession"];
  navigate: (next: AppRoute, replace?: boolean, opts?: { confirmed?: boolean }) => void;
  refreshSpaces: (archived?: boolean, withPending?: boolean) => Promise<Space[] | null>;
  sessionBootstrap: AppShellProps["appSession"]["shellState"]["sessionBootstrap"];
};
function MainArea({
  appState,
  me,
  spaceNavigation,
  appSession,
  navigate,
  refreshSpaces,
  sessionBootstrap,
}: MainAreaProps) {
  const { route, spaces, spaceContext, lastSpaceIdRef, hasAdminRole, navLayout } = appState;
  const { showArchived, spaceList, handleOpenTask } = spaceNavigation;
  const { shellState, handleNotificationsChanged, workspaceActions } = appSession;
  const { mobileNavOpen, openMobileNav } = navLayout;
  const { spaceViewRef, signInCount } = sessionBootstrap;
  return (
    <AppMain
      route={route}
      mobileNavOpen={mobileNavOpen}
      openMobileNav={openMobileNav}
      spaces={spaces}
      me={me}
      spaceContext={spaceContext}
      lastSpaceIdRef={lastSpaceIdRef}
      hasAdminRole={hasAdminRole}
      navigate={navigate}
      showArchived={showArchived}
      spaceList={spaceList}
      refreshSpaces={refreshSpaces}
      handleOpenTask={handleOpenTask}
      shellState={shellState}
      spaceViewRef={spaceViewRef}
      signInCount={signInCount}
      handleNotificationsChanged={handleNotificationsChanged}
      workspaceActions={workspaceActions}
    />
  );
}
type ShellPaletteProps = {
  appState: AppShellProps["appState"];
  spaceNavigation: AppShellProps["spaceNavigation"];
  workspaceActions: AppShellProps["appSession"]["workspaceActions"];
  navigate: (next: AppRoute, replace?: boolean, opts?: { confirmed?: boolean }) => void;
  recentSpaceIds: string[];
};
function ShellPalette({
  appState,
  spaceNavigation,
  workspaceActions,
  navigate,
  recentSpaceIds,
}: ShellPaletteProps) {
  const { spaces, activeSpace, hasAdminRole, pendingApprovals, navLayout } = appState;
  const {
    handleOpenInbox,
    handleOpenSkills,
    handleOpenCompliance,
    handleOpenAdmin,
    handleOpenNewRoom,
    spaceList,
  } = spaceNavigation;
  const { cmdOpen, setCmdOpen } = navLayout;
  const { handleAuthExpired, handleSelectSpace } = spaceList;
  const { handleOpenSearchPage, handleAskAgent, handleNewPersonalSession } = workspaceActions;
  return (
    <CommandPalette
      open={cmdOpen}
      onOpenChange={setCmdOpen}
      spaces={spaces}
      recentSpaceIds={recentSpaceIds}
      currentSpace={activeSpace}
      hasAdminRole={hasAdminRole}
      pendingApprovals={pendingApprovals}
      onNavigate={navigate}
      onSelectSpace={handleSelectSpace}
      onNewPersonal={() => void handleNewPersonalSession()}
      onNewRoom={handleOpenNewRoom}
      onOpenInbox={handleOpenInbox}
      onOpenSkills={handleOpenSkills}
      onOpenCompliance={handleOpenCompliance}
      onOpenAdmin={handleOpenAdmin}
      onOpenSearchPage={handleOpenSearchPage}
      onAskAgent={handleAskAgent}
      onAuthExpired={handleAuthExpired}
    />
  );
}
export function AppShell({ appState, me, spaceNavigation, appSession }: AppShellProps) {
  const { themeState, route, navLayout, navHistory } = appState;
  const { reauthOverlay, spaceList } = spaceNavigation;
  const { shellState, workspaceActions } = appSession;
  const { isDark } = themeState;
  const { mobileNavOpen, closeMobileNav } = navLayout;
  const { navigate } = navHistory;
  const { refreshSpaces } = spaceList;
  const { unread, hasUnreadRooms, recentSpaceIds, sessionBootstrap } = shellState;
  const { authMode } = sessionBootstrap;
  return (
    <div className="app">
      {route.view !== "space" && route.view !== "page" && (
        <MobileTopBar
          navLayout={navLayout}
          navigate={navigate}
          unread={unread}
          hasUnreadRooms={hasUnreadRooms}
        />
      )}

      {mobileNavOpen && <div className="mobile-nav-scrim" aria-hidden="true" onClick={closeMobileNav} />}

      {route.view !== "page" && (
        <ShellNavigation
          appState={appState}
          me={me}
          spaceNavigation={spaceNavigation}
          appSession={appSession}
          route={route}
          unread={unread}
          authMode={authMode}
        />
      )}

      <MainArea
        appState={appState}
        me={me}
        spaceNavigation={spaceNavigation}
        appSession={appSession}
        navigate={navigate}
        refreshSpaces={refreshSpaces}
        sessionBootstrap={sessionBootstrap}
      />

      <ShellPalette
        appState={appState}
        spaceNavigation={spaceNavigation}
        workspaceActions={workspaceActions}
        navigate={navigate}
        recentSpaceIds={recentSpaceIds}
      />

      {reauthOverlay && <ShortcutsDialog sessionBootstrap={sessionBootstrap} />}

      <Toaster
        theme={isDark ? "dark" : "light"}
        position="top-right"
        richColors
        closeButton
        duration={2500}
        toastOptions={{
          classNames: { toast: "conclave-toast", closeButton: "conclave-toast-close" },
        }}
      />
    </div>
  );
}
