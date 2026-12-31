import { TooltipProvider } from "../components/ui/Tooltip";
import { Loader2 } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Toaster } from "sonner";

import { type Person, type Space } from "@/lib/api";
import { can, seesAdmin, seesPlatform } from "@/lib/account/access";
import { FeaturesProvider, type FeatureFlagMap } from "@/lib/account/feature-flags";
import { configureToastDefaults } from "@/lib/interface/toast-config";
import { routePath } from "@/lib/navigation/route-path";
import { parseRoute } from "@/lib/navigation/parse-route";
import { type AppRoute } from "@/lib/navigation/route-types";
import { NavigateContext } from "@/lib/navigation/navigate-context";
import { UserPreferencesContext } from "@/lib/account/preferences";
import { useTheme } from "@/lib/interface/theme";
import "../components/notifications/notifications.css";
import { EvidenceProvider } from "../components/viewers/evidence/EvidenceViewer";
import { CommandPalette } from "../components/ui/command-palette/CommandPalette";
import { SignIn } from "../components/sign-in/SignIn";
import { NAV_WIDTH_KEY } from "./app-types";
import { useNavLayout } from "./hooks/useNavLayout";
import { useShellActions } from "./hooks/useShellActions";
import { useNotificationUpdates } from "./hooks/useNotificationUpdates";
import { useSpaceList } from "./hooks/useSpaceList";
import { usePendingApprovals } from "./hooks/usePendingApprovals";
import { useWorkspaceActions } from "./hooks/useWorkspaceActions";
import { ServerUnreachable } from "./ServerUnreachable";
import { MobileTopBar } from "./MobileTopBar";
import { ShortcutsDialog } from "./ShortcutsDialog";
import { useNavHistory } from "./hooks/useNavHistory";
import { useShellState } from "./hooks/useShellState";
import { AppNavigation } from "./AppNavigation";
import { AppMain } from "./AppMain";

function readNavWidth(): number {
  try {
    const raw = Number(localStorage.getItem(NAV_WIDTH_KEY));
    if (Number.isFinite(raw) && raw >= 288 && raw <= 420) return raw;
  } catch {}
  return 316;
}

export function App() {
  configureToastDefaults();
  const {
    isDark,
    toggle: toggleTheme,
    applyFromServer: applyThemeFromServer,
    setPersistHandler: setThemePersistHandler,
  } = useTheme();
  const [route, setRoute] = useState<AppRoute>(() =>
    parseRoute(window.location.pathname, window.location.search, window.location.hash),
  );
  const routeRef = useRef<AppRoute>(route);
  routeRef.current = route;
  const calculatorsEnabledRef = useRef(true);
  const [userFeatures, setUserFeatures] = useState<FeatureFlagMap>({});
  calculatorsEnabledRef.current = userFeatures.calculators !== false;
  const pagesEnabledRef = useRef(true);
  pagesEnabledRef.current = userFeatures.pages !== false;
  const boardEnabledRef = useRef(true);
  boardEnabledRef.current = userFeatures.board !== false;
  const [navWidth, setNavWidth] = useState<number>(readNavWidth);
  const navLayout = useNavLayout(navWidth);
  const { effectiveNavWidth, mobileNavOpen, cmdOpen, setCmdOpen, closeMobileNav } = navLayout;
  const activeSpaceId = route.view === "space" ? route.spaceId : null;
  const [lastSpaceId, setLastSpaceId] = useState<string | null>(activeSpaceId);
  useEffect(() => {
    if (activeSpaceId) setLastSpaceId(activeSpaceId);
  }, [activeSpaceId]);
  const [spaces, setSpaces] = useState<Space[]>([]);
  const activeSpace = useMemo(
    () => (activeSpaceId ? (spaces.find((s) => s.space_id === activeSpaceId) ?? null) : null),
    [activeSpaceId, spaces],
  );
  const [me, setMe] = useState<Person | null>(null);
  const myId = me?.principal_id ?? "";
  const spaceContext = useMemo(() => ({ spaceId: activeSpaceId ?? "", me: myId }), [activeSpaceId, myId]);
  const lastSpaceIdRef = useRef<string | null>(null);
  if (activeSpaceId) lastSpaceIdRef.current = activeSpaceId;
  const hasAdminRole = seesAdmin(me);
  const canPlat = seesPlatform(me);
  const mayManageKeys = can(me, "keys.manage");
  const { navRef, historyIdxRef, navigate } = useNavHistory({
    setRoute,
    routeRef,
    navLayout,
  });
  const sessionRef = useRef(0);
  const [pendingApprovals, setPendingApprovals] = useState(0);
  const lastToolApprovalsRef = useRef(0);
  const lastFeatRequestsRef = useRef(0);
  const lastCalcPromoRef = useRef(0);
  const lastPageSharesRef = useRef(0);
  const lastWidgetSharesRef = useRef(0);
  const pendingApprovalsState = usePendingApprovals({
    sessionRef,
    setPendingApprovals,
    lastToolApprovalsRef,
    lastFeatRequestsRef,
    lastCalcPromoRef,
    lastPageSharesRef,
    lastWidgetSharesRef,
    calculatorsEnabledRef,
    pagesEnabledRef,
    boardEnabledRef,
  });
  const { pendingAskedAtRef, pendingAskRef, refreshPending } = pendingApprovalsState;
  const [reauthOverlay, setReauthOverlay] = useState(false);
  const [showArchived, setShowArchived] = useState(false);
  const spacesAskedAtRef = useRef(0);
  const spacesAskRef = useRef({ asked: 0, shown: 0 });
  const spaceList = useSpaceList({
    sessionRef,
    me,
    reauthOverlay,
    setReauthOverlay,
    setSpaces,
    showArchived,
    navigate,
    spacesAskedAtRef,
    spacesAskRef,
    pendingAskedAtRef,
    refreshPending,
  });
  const { refreshSpaces, handleAuthExpired, handleSelectSpace } = spaceList;
  const handleOpenTask = useCallback((tid: string) => navigate({ view: "task", taskId: tid }), [navigate]);
  const handleOpenInbox = useCallback(() => navigate({ view: "inbox" }), [navigate]);
  const handleOpenSkills = useCallback(() => navigate({ view: "skills" }), [navigate]);
  const handleOpenCompliance = useCallback(() => navigate({ view: "compliance" }), [navigate]);
  const handleOpenAdmin = useCallback(() => navigate({ view: "admin", tab: "roles" }), [navigate]);
  const handleOpenPreferences = useCallback(() => navigate({ view: "preferences" }), [navigate]);
  const handleOpenNewRoom = useCallback(() => navigate({ view: "new-room" }), [navigate]);
  const shellState = useShellState({
    applyThemeFromServer,
    setThemePersistHandler,
    route,
    setRoute,
    routeRef,
    userFeatures,
    setUserFeatures,
    setCmdOpen,
    activeSpaceId,
    spaces,
    setSpaces,
    me,
    setMe,
    lastSpaceIdRef,
    historyIdxRef,
    navigate,
    sessionRef,
    setPendingApprovals,
    lastToolApprovalsRef,
    lastFeatRequestsRef,
    lastCalcPromoRef,
    pendingAskRef,
    refreshPending,
    reauthOverlay,
    setReauthOverlay,
    showArchived,
    setShowArchived,
    spacesAskedAtRef,
    spacesAskRef,
    spaceList,
  });
  const {
    userPrefsValue,
    unread,
    hasUnreadRooms,
    recentSpaceIds,
    setSearchDraft,
    setPendingPrompt,
    forgetPerson,
    sessionBootstrap,
  } = shellState;
  const {
    spaceViewRef,
    authMode,
    authChecked,
    setAuthChecked,
    unreachable,
    signInCount,
    authError,
    setAuthError,
    bootstrapSession,
  } = sessionBootstrap;
  const handleNotificationsChanged = useNotificationUpdates({
    sessionRef,
    me,
    reauthOverlay,
    shellState,
    showArchived,
    activeSpaceId,
    spacesAskedAtRef,
    pendingApprovalsState,
    refreshSpaces,
    bootstrapSession,
  });
  const workspaceActions = useWorkspaceActions({
    spaceViewRef,
    lastSpaceIdRef,
    route,
    spaces,
    setSearchDraft,
    setPendingPrompt,
    showArchived,
    activeSpaceId,
    navigate,
    refreshSpaces,
    unread,
  });
  const { handleOpenSearchPage, handleAskAgent, handleNewPersonalSession } = workspaceActions;
  const hoverTimerRef = useRef<number | undefined>(undefined);
  const [navResizing, setNavResizing] = useState(false);
  const shellActions = useShellActions({
    hoverTimerRef,
    setMe,
    setAuthError,
    setReauthOverlay,
    setRoute,
    routeRef,
    historyIdxRef,
    setNavWidth,
    setNavResizing,
    effectiveNavWidth,
    forgetPerson,
  });

  const cancelHoverPrefetch = () => window.clearTimeout(hoverTimerRef.current);
  if (!authChecked) {
    return (
      <div className="signin">
        <div className="lbl" style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <Loader2 size={15} className="animate-spin" /> Connecting to Conclave…
        </div>
      </div>
    );
  }
  if (!me && unreachable) {
    return <ServerUnreachable setAuthChecked={setAuthChecked} bootstrapSession={bootstrapSession} />;
  }
  if (!me) {
    return (
      <>
        <SignIn authMode={authMode} error={authError} onSignedIn={() => void bootstrapSession(false)} />
        <Toaster
          theme={isDark ? "dark" : "light"}
          position="top-right"
          richColors
          closeButton
          duration={2500}
          toastOptions={{ classNames: { toast: "conclave-toast", closeButton: "conclave-toast-close" } }}
        />
      </>
    );
  }
  return (
    <TooltipProvider delayDuration={200}>
      <FeaturesProvider features={userFeatures}>
        <UserPreferencesContext value={userPrefsValue}>
          <NavigateContext value={navigate}>
            <EvidenceProvider
              key={me.principal_id}
              me={me.principal_id}
              routeKey={routePath(route)}
              escapeDisabled={cmdOpen}
            >
              <div className="app">
                {route.view !== "space" && route.view !== "page" && (
                  <MobileTopBar
                    route={route}
                    navLayout={navLayout}
                    navigate={navigate}
                    unread={unread}
                    hasUnreadRooms={hasUnreadRooms}
                  />
                )}

                {mobileNavOpen && (
                  <div className="mobile-nav-scrim" aria-hidden="true" onClick={closeMobileNav} />
                )}

                {route.view !== "page" && (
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
                )}

                <AppMain
                  route={route}
                  activeSpace={activeSpace}
                  navLayout={navLayout}
                  isDark={isDark}
                  toggleTheme={toggleTheme}
                  pendingApprovals={pendingApprovals}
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
            </EvidenceProvider>
          </NavigateContext>
        </UserPreferencesContext>
      </FeaturesProvider>
    </TooltipProvider>
  );
}
