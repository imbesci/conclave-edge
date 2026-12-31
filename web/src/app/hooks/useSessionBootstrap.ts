import { useUnread } from "@/components/notifications/unread/useUnread";
import type { SpaceViewHandle } from "@/components/space/room/room-types";
import type {
  ThemePreference,
  Space,
  Person,
  UserPreferences,
  UserPreferencesPatch,
  ModelsCatalog,
} from "@/lib/api";
import type { FeatureFlagMap } from "@/lib/account/feature-flags";
import type { AppRoute } from "@/lib/navigation/route-types";
import { type Dispatch, type SetStateAction, type RefObject, useRef, useState } from "react";
import { useBootstrapSession } from "./useBootstrapSession";

type UseSessionBootstrapOptions = {
  applyThemeFromServer: (next: ThemePreference) => void;
  setRoute: Dispatch<SetStateAction<AppRoute>>;
  routeRef: RefObject<AppRoute>;
  setUserFeatures: Dispatch<SetStateAction<FeatureFlagMap>>;
  setSpaces: Dispatch<SetStateAction<Space[]>>;
  me: Person | null;
  setMe: Dispatch<SetStateAction<Person | null>>;
  historyIdxRef: RefObject<number>;
  sessionRef: RefObject<number>;
  refreshPending: () => Promise<void>;
  setReauthOverlay: Dispatch<SetStateAction<boolean>>;
  showArchived: boolean;
  spacesAskedAtRef: RefObject<number>;
  setUserPrefs: Dispatch<SetStateAction<UserPreferences>>;
  setUserPrefsLoaded: Dispatch<SetStateAction<boolean>>;
  setScopedPilots: Dispatch<SetStateAction<string[]>>;
  setScopedPilotsLoaded: Dispatch<SetStateAction<boolean>>;
  updateUserPreferences: (patch: UserPreferencesPatch) => Promise<UserPreferences | null>;
  unread: ReturnType<typeof useUnread>;
  setSpaceFeatures: Dispatch<SetStateAction<{ spaceId: string; map: FeatureFlagMap } | null>>;
  setRecentSpaceIds: Dispatch<SetStateAction<string[]>>;
  setModelsCatalog: Dispatch<SetStateAction<ModelsCatalog | undefined>>;
  forgetPerson: () => void;
};

export function useSessionBootstrap({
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
}: UseSessionBootstrapOptions): {
  spaceViewRef: RefObject<SpaceViewHandle | null>;
  authMode: "dev" | "alb" | "entra";
  authChecked: boolean;
  setAuthChecked: Dispatch<SetStateAction<boolean>>;
  unreachable: boolean;
  signInCount: number;
  authError: string | undefined;
  setAuthError: Dispatch<SetStateAction<string | undefined>>;
  bootstrapSession: (isReauthAttempt?: boolean) => Promise<void>;
} {
  const spaceViewRef = useRef<SpaceViewHandle>(null);
  const [authMode, setAuthMode] = useState<"dev" | "alb" | "entra">("dev");
  const [authChecked, setAuthChecked] = useState(false);
  const [unreachable, setUnreachable] = useState(false);
  const [signInCount, setSignInCount] = useState(0);
  const [authError, setAuthError] = useState<string | undefined>(undefined);
  const bootstrapSession = useBootstrapSession({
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
    spaceViewRef,
    setAuthMode,
    setAuthChecked,
    setUnreachable,
    setSignInCount,
    setAuthError,
  });
  return {
    spaceViewRef,
    authMode,
    authChecked,
    setAuthChecked,
    unreachable,
    signInCount,
    authError,
    setAuthError,
    bootstrapSession,
  };
}
