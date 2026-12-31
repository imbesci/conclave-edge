import {
  type ThemePreference,
  type Person,
  type UserPreferences,
  type UserPreferencesPatch,
  api,
} from "@/lib/api";
import { type FeatureFlagMap, featureFlagsApi } from "@/lib/account/feature-flags";
import { rememberChatChoices } from "@/lib/account/preferences";
import { type RefObject, type Dispatch, type SetStateAction, useCallback, useEffect, useMemo } from "react";

type UseUserPreferenceUpdatesOptions = {
  applyThemeFromServer: (next: ThemePreference) => void;
  setThemePersistHandler: (fn: ((next: ThemePreference) => void) | null) => void;
  sessionRef: RefObject<number>;
  me: Person | null;
  userPrefs: UserPreferences;
  setUserPrefs: Dispatch<SetStateAction<UserPreferences>>;
  userPrefsLoaded: boolean;
  setUserPrefsLoaded: Dispatch<SetStateAction<boolean>>;
  prefWriteSeqRef: RefObject<number>;
  setUserFeatures: Dispatch<SetStateAction<FeatureFlagMap>>;
  setScopedPilots: Dispatch<SetStateAction<string[]>>;
  setScopedPilotsLoaded: Dispatch<SetStateAction<boolean>>;
  setFeaturesVersion: Dispatch<SetStateAction<number>>;
};
type UseUpdateUserPreferencesOptions = {
  applyThemeFromServer: (next: ThemePreference) => void;
  setThemePersistHandler: (fn: ((next: ThemePreference) => void) | null) => void;
  sessionRef: RefObject<number>;
  me: Person | null;
  userPrefs: UserPreferences;
  setUserPrefs: Dispatch<SetStateAction<UserPreferences>>;
  userPrefsLoaded: boolean;
  setUserPrefsLoaded: Dispatch<SetStateAction<boolean>>;
  prefWriteSeqRef: RefObject<number>;
};

function useUpdateUserPreferences({
  applyThemeFromServer,
  setThemePersistHandler,
  sessionRef,
  me,
  userPrefs,
  setUserPrefs,
  userPrefsLoaded,
  setUserPrefsLoaded,
  prefWriteSeqRef,
}: UseUpdateUserPreferencesOptions) {
  const updateUserPreferences = useCallback(
    async (patch: UserPreferencesPatch): Promise<UserPreferences | null> => {
      const session = sessionRef.current;
      const writeSeq = ++prefWriteSeqRef.current;
      setUserPrefs((prev) => ({
        ...prev,
        ...patch,
        extras: patch.extras ? { ...prev.extras, ...patch.extras } : prev.extras,
      }));
      try {
        const saved = await api.updatePreferences(patch);
        if (sessionRef.current === session && writeSeq === prefWriteSeqRef.current) {
          setUserPrefs(saved);
          setUserPrefsLoaded(true);
        }
        return saved;
      } catch (err) {
        if (sessionRef.current === session && writeSeq === prefWriteSeqRef.current) {
          void api
            .preferences()
            .then((fresh) => {
              if (sessionRef.current === session && writeSeq === prefWriteSeqRef.current) {
                setUserPrefs(fresh);
                applyThemeFromServer(fresh.theme);
              }
            })
            .catch(() => undefined);
        }
        throw err;
      }
    },
    [applyThemeFromServer],
  );

  useEffect(() => {
    if (typeof document === "undefined") return;
    if (userPrefs.density === "compact") {
      document.documentElement.dataset.density = "compact";
    } else {
      delete document.documentElement.dataset.density;
    }
  }, [userPrefs.density]);

  useEffect(() => {
    if (me && userPrefsLoaded && userPrefs.updated_at) rememberChatChoices(me.principal_id, userPrefs.extras);
  }, [me, userPrefsLoaded, userPrefs.updated_at, userPrefs.extras]);

  useEffect(() => {
    if (!me) {
      setThemePersistHandler(null);
      return;
    }
    const persistTheme = (next: ThemePreference) => {
      void updateUserPreferences({ theme: next }).catch(() => undefined);
    };
    setThemePersistHandler(persistTheme);
    return () => setThemePersistHandler(null);
  }, [me, setThemePersistHandler, updateUserPreferences]);

  const userPrefsValue = useMemo(
    () => ({
      preferences: userPrefs,
      loaded: userPrefsLoaded,
      updatePreferences: updateUserPreferences,
    }),
    [userPrefs, userPrefsLoaded, updateUserPreferences],
  );
  return { updateUserPreferences, userPrefsValue };
}

export function useUserPreferenceUpdates({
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
}: UseUserPreferenceUpdatesOptions) {
  const { updateUserPreferences, userPrefsValue } = useUpdateUserPreferences({
    applyThemeFromServer,
    setThemePersistHandler,
    sessionRef,
    me,
    userPrefs,
    setUserPrefs,
    userPrefsLoaded,
    setUserPrefsLoaded,
    prefWriteSeqRef,
  });

  const handleFeaturesChanged = useCallback((pushed?: FeatureFlagMap) => {
    setFeaturesVersion((v) => v + 1);
    if (pushed) {
      setUserFeatures(pushed);
    }
    const session = sessionRef.current;
    void featureFlagsApi
      .effective()
      .then((res) => {
        if (sessionRef.current === session) {
          setUserFeatures(res.features);
          setScopedPilots(res.scoped_pilots ?? []);
          setScopedPilotsLoaded(true);
        }
      })
      .catch(() => undefined);
  }, []);
  return { updateUserPreferences, userPrefsValue, handleFeaturesChanged };
}
