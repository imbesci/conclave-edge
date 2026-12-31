import type { AppRoute } from "@/lib/navigation/route-types";
import { useState, useRef, useCallback } from "react";
import { useAppState } from "./useAppState";
import { usePendingApprovals } from "./usePendingApprovals";
import { useSpaceList } from "./useSpaceList";

export function useSpaceNavigation(
  appState: ReturnType<typeof useAppState>,
  navigate: (next: AppRoute, replace?: boolean, opts?: { confirmed?: boolean }) => void,
) {
  const {
    calculatorsEnabledRef,
    pagesEnabledRef,
    boardEnabledRef,
    setSpaces,
    me,
    sessionRef,
    setPendingApprovals,
    lastToolApprovalsRef,
    lastFeatRequestsRef,
    lastCalcPromoRef,
    lastPageSharesRef,
    lastWidgetSharesRef,
  } = appState;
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
  const { pendingAskedAtRef, refreshPending } = pendingApprovalsState;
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
  const handleOpenTask = useCallback((tid: string) => navigate({ view: "task", taskId: tid }), [navigate]);
  const handleOpenInbox = useCallback(() => navigate({ view: "inbox" }), [navigate]);
  const handleOpenSkills = useCallback(() => navigate({ view: "skills" }), [navigate]);
  const handleOpenCompliance = useCallback(() => navigate({ view: "compliance" }), [navigate]);
  const handleOpenAdmin = useCallback(() => navigate({ view: "admin", tab: "roles" }), [navigate]);
  const handleOpenPreferences = useCallback(() => navigate({ view: "preferences" }), [navigate]);
  const handleOpenNewRoom = useCallback(() => navigate({ view: "new-room" }), [navigate]);
  return {
    pendingApprovalsState,
    reauthOverlay,
    setReauthOverlay,
    showArchived,
    setShowArchived,
    spacesAskedAtRef,
    spacesAskRef,
    spaceList,
    handleOpenTask,
    handleOpenInbox,
    handleOpenSkills,
    handleOpenCompliance,
    handleOpenAdmin,
    handleOpenPreferences,
    handleOpenNewRoom,
  };
}
