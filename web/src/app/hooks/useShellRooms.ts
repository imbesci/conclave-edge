import type { Dispatch, SetStateAction } from "react";
import { useAppState } from "./useAppState";
import { useNotificationUpdates } from "./useNotificationUpdates";
import { useShellState } from "./useShellState";
import { useSpaceNavigation } from "./useSpaceNavigation";

export function useShellRooms(
  appState: ReturnType<typeof useAppState>,
  spaceNavigation: ReturnType<typeof useSpaceNavigation>,
  setCmdOpen: Dispatch<SetStateAction<boolean>>,
) {
  const {
    route,
    setRoute,
    routeRef,
    userFeatures,
    setUserFeatures,
    activeSpaceId,
    spaces,
    setSpaces,
    me,
    setMe,
    lastSpaceIdRef,
    sessionRef,
    setPendingApprovals,
    lastToolApprovalsRef,
    lastFeatRequestsRef,
    lastCalcPromoRef,
    themeState,
    navHistory,
  } = appState;
  const {
    pendingApprovalsState,
    reauthOverlay,
    setReauthOverlay,
    showArchived,
    setShowArchived,
    spacesAskedAtRef,
    spacesAskRef,
    spaceList,
  } = spaceNavigation;
  const { applyFromServer: applyThemeFromServer, setPersistHandler: setThemePersistHandler } = themeState;
  const { historyIdxRef, navigate } = navHistory;
  const { pendingAskRef, refreshPending } = pendingApprovalsState;
  const { refreshSpaces } = spaceList;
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
  const { sessionBootstrap } = shellState;
  const { bootstrapSession } = sessionBootstrap;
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
  return { refreshSpaces, shellState, handleNotificationsChanged };
}
