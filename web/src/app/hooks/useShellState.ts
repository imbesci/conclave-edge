import { useUnread } from "@/components/notifications/unread/useUnread";
import type { ThemePreference, Space, Person, UserPreferences, Skill, ModelsCatalog } from "@/lib/api";
import { clearDrafts } from "@/lib/rooms/drafts";
import type { FeatureFlagMap } from "@/lib/account/feature-flags";
import { clearClientCaches } from "@/lib/http/cache-epoch";
import { clearPendingSends } from "@/lib/rooms/pending-sends/clear-pending-sends";
import { DEFAULT_USER_PREFERENCES } from "@/lib/account/preferences";
import type { AppRoute } from "@/lib/navigation/route-types";
import { type Dispatch, type SetStateAction, type RefObject, useState, useRef, useCallback } from "react";
import { useActiveSpace } from "./useActiveSpace";
import { useSessionBootstrap } from "./useSessionBootstrap";
import { useSpaceList } from "./useSpaceList";
import { useUserPreferenceUpdates } from "./useUserPreferenceUpdates";

type UseShellStateOptions = {
  applyThemeFromServer: (next: ThemePreference) => void;
  setThemePersistHandler: (fn: ((next: ThemePreference) => void) | null) => void;
  route: AppRoute;
  setRoute: Dispatch<SetStateAction<AppRoute>>;
  routeRef: RefObject<AppRoute>;
  userFeatures: FeatureFlagMap;
  setUserFeatures: Dispatch<SetStateAction<FeatureFlagMap>>;
  setCmdOpen: Dispatch<SetStateAction<boolean>>;
  activeSpaceId: string | null;
  spaces: Space[];
  setSpaces: Dispatch<SetStateAction<Space[]>>;
  me: Person | null;
  setMe: Dispatch<SetStateAction<Person | null>>;
  lastSpaceIdRef: RefObject<string | null>;
  historyIdxRef: RefObject<number>;
  navigate: (next: AppRoute, replace?: boolean, opts?: { confirmed?: boolean }) => void;
  sessionRef: RefObject<number>;
  setPendingApprovals: Dispatch<SetStateAction<number>>;
  lastToolApprovalsRef: RefObject<number>;
  lastFeatRequestsRef: RefObject<number>;
  lastCalcPromoRef: RefObject<number>;
  pendingAskRef: RefObject<{ asked: number; shown: number }>;
  refreshPending: () => Promise<void>;
  reauthOverlay: boolean;
  setReauthOverlay: Dispatch<SetStateAction<boolean>>;
  showArchived: boolean;
  setShowArchived: Dispatch<SetStateAction<boolean>>;
  spacesAskedAtRef: RefObject<number>;
  spacesAskRef: RefObject<{ asked: number; shown: number }>;
  spaceList: ReturnType<typeof useSpaceList>;
};

function useShellPreferences({
  applyThemeFromServer,
  setThemePersistHandler,
  route,
  userFeatures,
  setUserFeatures,
  activeSpaceId,
  spaces,
  me,
  navigate,
  sessionRef,
  reauthOverlay,
  spaceList,
}: UseShellStateOptions) {
  const { handleAuthExpired, handleToldRoomsChanged, handleToldPendingChanged } = spaceList;

  const [userPrefs, setUserPrefs] = useState<UserPreferences>(DEFAULT_USER_PREFERENCES);
  const [userPrefsLoaded, setUserPrefsLoaded] = useState(false);
  const prefWriteSeqRef = useRef(0);
  const [scopedPilots, setScopedPilots] = useState<string[]>([]);
  const [scopedPilotsLoaded, setScopedPilotsLoaded] = useState(false);
  const [featuresVersion, setFeaturesVersion] = useState(0);
  const userPreferenceUpdates = useUserPreferenceUpdates({
    applyThemeFromServer,
    setThemePersistHandler,
    sessionRef,
    me,
    userPrefs,
    setUserPrefs,
    userPrefsLoaded,
    setUserPrefsLoaded,
    prefWriteSeqRef,
    setUserFeatures,
    setScopedPilots,
    setScopedPilotsLoaded,
    setFeaturesVersion,
  });
  const { handleFeaturesChanged } = userPreferenceUpdates;
  const unread = useUnread({
    me,
    reauthOverlay,
    onAuthExpired: handleAuthExpired,
    onRoomsChanged: handleToldRoomsChanged,
    onPendingChanged: handleToldPendingChanged,
    onFeaturesChanged: handleFeaturesChanged,
    navigate,
  });
  const [spaceFeatures, setSpaceFeatures] = useState<{ spaceId: string; map: FeatureFlagMap } | null>(null);
  const activeSpace = useActiveSpace({
    me,
    route,
    spaces,
    userFeatures,
    scopedPilots,
    scopedPilotsLoaded,
    spaceFeatures,
    setSpaceFeatures,
    featuresVersion,
    activeSpaceId,
    navigate,
    unread,
  });
  const [recentSpaceIds, setRecentSpaceIds] = useState<string[]>([]);
  const [searchDraft, setSearchDraft] = useState({ q: "", opened: 0 });
  const [pendingPrompt, setPendingPrompt] = useState<{
    id: number;
    text: string;
    skill?: Skill;
    send?: boolean;
  } | null>(null);
  const [modelsCatalog, setModelsCatalog] = useState<ModelsCatalog | undefined>(undefined);
  return {
    setUserPrefs,
    setUserPrefsLoaded,
    setScopedPilots,
    setScopedPilotsLoaded,
    userPreferenceUpdates,
    unread,
    setSpaceFeatures,
    activeSpace,
    recentSpaceIds,
    setRecentSpaceIds,
    searchDraft,
    setSearchDraft,
    pendingPrompt,
    setPendingPrompt,
    modelsCatalog,
    setModelsCatalog,
  };
}

function useShellPerson(options: UseShellStateOptions) {
  const {
    applyThemeFromServer,
    setRoute,
    routeRef,
    setUserFeatures,
    setCmdOpen,
    setSpaces,
    me,
    setMe,
    lastSpaceIdRef,
    historyIdxRef,
    sessionRef,
    setPendingApprovals,
    lastToolApprovalsRef,
    lastFeatRequestsRef,
    lastCalcPromoRef,
    pendingAskRef,
    refreshPending,
    setReauthOverlay,
    showArchived,
    setShowArchived,
    spacesAskedAtRef,
    spacesAskRef,
  } = options;
  const shellPreferences = useShellPreferences(options);
  const {
    setUserPrefs,
    setUserPrefsLoaded,
    setScopedPilots,
    setScopedPilotsLoaded,
    userPreferenceUpdates,
    unread,
    setSpaceFeatures,
    setRecentSpaceIds,
    setSearchDraft,
    setPendingPrompt,
    setModelsCatalog,
  } = shellPreferences;
  const { updateUserPreferences, userPrefsValue } = userPreferenceUpdates;
  const forgetPerson = useCallback(() => {
    sessionRef.current += 1;
    spacesAskRef.current = { asked: 0, shown: 0 };
    pendingAskRef.current = { asked: 0, shown: 0 };
    clearClientCaches();
    clearDrafts();
    clearPendingSends();
    setSpaces([]);
    setPendingApprovals(0);
    lastToolApprovalsRef.current = 0;
    lastFeatRequestsRef.current = 0;
    lastCalcPromoRef.current = 0;
    setUserFeatures({});
    setScopedPilots([]);
    setScopedPilotsLoaded(false);
    setSpaceFeatures(null);
    setModelsCatalog(undefined);
    setUserPrefs(DEFAULT_USER_PREFERENCES);
    setUserPrefsLoaded(false);
    setSearchDraft({ q: "", opened: 0 });
    setPendingPrompt(null);
    setShowArchived(false);
    setRecentSpaceIds([]);
    setCmdOpen(false);
    lastSpaceIdRef.current = null;
  }, []);
  const sessionBootstrap = useSessionBootstrap({
    applyThemeFromServer,
    setRoute,
    routeRef,
    setUserFeatures,
    setSpaces,
    me,
    setMe,
    historyIdxRef,
    sessionRef,
    refreshPending,
    setReauthOverlay,
    showArchived,
    spacesAskedAtRef,
    setUserPrefs,
    setUserPrefsLoaded,
    setScopedPilots,
    setScopedPilotsLoaded,
    updateUserPreferences,
    unread,
    setSpaceFeatures,
    setRecentSpaceIds,
    setModelsCatalog,
    forgetPerson,
  });
  return { shellPreferences, userPrefsValue, forgetPerson, sessionBootstrap };
}

export function useShellState(options: UseShellStateOptions) {
  const { shellPreferences, userPrefsValue, forgetPerson, sessionBootstrap } = useShellPerson(options);
  const {
    unread,
    recentSpaceIds,
    setRecentSpaceIds,
    searchDraft,
    setSearchDraft,
    pendingPrompt,
    setPendingPrompt,
    modelsCatalog,
    setModelsCatalog,
    activeSpace,
  } = shellPreferences;
  const { hasUnreadRooms, activeSpaceFeatures } = activeSpace;
  return {
    userPrefsValue,
    unread,
    hasUnreadRooms,
    activeSpaceFeatures,
    recentSpaceIds,
    setRecentSpaceIds,
    searchDraft,
    setSearchDraft,
    pendingPrompt,
    setPendingPrompt,
    modelsCatalog,
    setModelsCatalog,
    forgetPerson,
    sessionBootstrap,
  };
}
