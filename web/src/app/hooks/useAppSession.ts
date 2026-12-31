import { useRef, useState } from "react";
import { useAppState } from "./useAppState";
import { useShellActions } from "./useShellActions";
import { useShellRooms } from "./useShellRooms";
import { useSpaceNavigation } from "./useSpaceNavigation";
import { useWorkspaceActions } from "./useWorkspaceActions";

function useShellSession(
  appState: ReturnType<typeof useAppState>,
  spaceNavigation: ReturnType<typeof useSpaceNavigation>,
) {
  const {
    route,
    setRoute,
    routeRef,
    setNavWidth,
    navLayout,
    activeSpaceId,
    spaces,
    setMe,
    lastSpaceIdRef,
    navHistory,
  } = appState;
  const { setReauthOverlay, showArchived } = spaceNavigation;
  const { effectiveNavWidth, setCmdOpen } = navLayout;
  const { historyIdxRef, navigate } = navHistory;
  const { refreshSpaces, shellState, handleNotificationsChanged } = useShellRooms(
    appState,
    spaceNavigation,
    setCmdOpen,
  );
  const { unread, setSearchDraft, setPendingPrompt, forgetPerson, sessionBootstrap } = shellState;
  const { spaceViewRef, setAuthError } = sessionBootstrap;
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
  return {
    shellState,
    handleNotificationsChanged,
    workspaceActions,
    navResizing,
    shellActions,
    cancelHoverPrefetch,
  };
}
export function useAppSession(
  appState: ReturnType<typeof useAppState>,
  spaceNavigation: ReturnType<typeof useSpaceNavigation>,
) {
  const {
    shellState,
    handleNotificationsChanged,
    workspaceActions,
    navResizing,
    shellActions,
    cancelHoverPrefetch,
  } = useShellSession(appState, spaceNavigation);

  return {
    shellState,
    handleNotificationsChanged,
    workspaceActions,
    navResizing,
    shellActions,
    cancelHoverPrefetch,
  };
}
