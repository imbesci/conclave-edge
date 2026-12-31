import { useUnread } from "@/components/notifications/unread/useUnread";
import type { SpaceViewHandle } from "@/components/space/room/room-types";
import {
  api,
  bearerToken,
  setCacheOwner,
  signedInAs,
  signInAs,
  type ModelsCatalog,
  type Person,
  type Space,
  type ThemePreference,
  type UserPreferences,
  type UserPreferencesPatch,
} from "@/lib/api";
import { type FeatureFlagMap, featureFlagsApi } from "@/lib/account/feature-flags";
import { dropPushOfOthers } from "@/lib/notifications/browser-push";
import { startsOnBoard, preferencesBeforeLoad } from "@/lib/account/preferences";
import { routePath } from "@/lib/navigation/route-path";
import { parseRoute } from "@/lib/navigation/parse-route";
import { type AppRoute } from "@/lib/navigation/route-types";
import { loadRecentSpaceIds } from "@/lib/search/recent-spaces";
import { type Dispatch, type SetStateAction, type RefObject, useCallback } from "react";

type RestoreRouteAfterSignInOptions = {
  setRoute: Dispatch<SetStateAction<AppRoute>>;
  routeRef: RefObject<AppRoute>;
  historyIdxRef: RefObject<number>;
  person: Person;
  switchedPrincipal: boolean;
  spList: Space[];
  prefs: UserPreferences | null;
};
export function restoreRouteAfterSignIn({
  setRoute,
  routeRef,
  historyIdxRef,
  person,
  switchedPrincipal,
  spList,
  prefs,
}: RestoreRouteAfterSignInOptions) {
  const curRoute = switchedPrincipal
    ? { view: "root" as const }
    : parseRoute(window.location.pathname, window.location.search, window.location.hash);
  if (curRoute.view === "root") {
    const firstPersonal = spList.find((s) => s.member && s.kind === "personal" && !s.archived_at);
    const firstAny = firstPersonal ?? spList.find((s) => s.member && !s.archived_at);
    const home =
      person.features?.board !== false && startsOnBoard(prefs ?? preferencesBeforeLoad(person.principal_id));
    if (home || firstAny) {
      const nextRoute: AppRoute = home ? { view: "board" } : { view: "space", spaceId: firstAny!.space_id };
      routeRef.current = nextRoute;
      setRoute(nextRoute);
      window.history.replaceState({ __conclaveIdx: historyIdxRef.current }, "", routePath(nextRoute));
    } else {
      routeRef.current = { view: "inbox" };
      setRoute({ view: "inbox" });
    }
  } else {
    routeRef.current = curRoute;
    setRoute(curRoute);
  }
}
type UseBootstrapSessionOptions = {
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
  spaceViewRef: RefObject<SpaceViewHandle | null>;
  setAuthMode: Dispatch<SetStateAction<"dev" | "alb" | "entra">>;
  setAuthChecked: Dispatch<SetStateAction<boolean>>;
  setUnreachable: Dispatch<SetStateAction<boolean>>;
  setSignInCount: Dispatch<SetStateAction<number>>;
  setAuthError: Dispatch<SetStateAction<string | undefined>>;
};
export function useBootstrapSession({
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
}: UseBootstrapSessionOptions) {
  const bootstrapSession = useCallback(
    async (isReauthAttempt = false) => {
      let session = ++sessionRef.current;
      const current = () => sessionRef.current === session;
      try {
        const cfg = await api.authConfig().catch(() => null);
        if (!current()) return;
        if (!cfg) {
          if (isReauthAttempt) setAuthError("Can't reach Conclave. Try again.");
          else setUnreachable(true);
          setAuthChecked(true);
          return;
        }
        setUnreachable(false);
        setAuthMode(cfg.mode);
        if (cfg.mode !== "dev" && signedInAs()) signInAs(null);

        if (cfg.mode === "dev" && !signedInAs() && !bearerToken()) {
          setMe(null);
          setAuthChecked(true);
          return;
        }
        if (cfg.mode === "entra" && !bearerToken()) {
          setMe(null);
          setAuthChecked(true);
          return;
        }

        const person = await api.me();
        if (!current()) return;
        const prevPid = me?.principal_id ?? null;
        const switchedPrincipal = Boolean(prevPid && prevPid !== person.principal_id);

        if (switchedPrincipal) {
          forgetPerson();
          session = sessionRef.current;
        }

        setCacheOwner(person.principal_id);
        void dropPushOfOthers(person.principal_id);
        if (prevPid !== person.principal_id) setUserPrefs(preferencesBeforeLoad(person.principal_id));
        setMe(person);
        setUserFeatures(person.features ?? {});
        setScopedPilots([]);
        setScopedPilotsLoaded(false);
        setSpaceFeatures(null);
        void featureFlagsApi
          .effective()
          .then((res) => {
            if (current()) {
              setUserFeatures(res.features);
              setScopedPilots(res.scoped_pilots ?? []);
              setScopedPilotsLoaded(true);
            }
          })
          .catch(() => {
            if (current()) setScopedPilotsLoaded(true);
          });
        setAuthError(undefined);
        setReauthOverlay(false);
        setAuthChecked(true);
        setRecentSpaceIds(loadRecentSpaceIds(person.principal_id));

        spacesAskedAtRef.current = Date.now();
        const [spList, models, prefs] = await Promise.all([
          api.spaces(showArchived),
          api.models().catch(() => undefined),
          api.preferences().catch(() => null),
        ]);
        if (!current()) return;
        setSpaces(spList);
        setModelsCatalog(models);
        if (prefs) {
          setUserPrefs(prefs);
          setUserPrefsLoaded(true);
          let localTheme: ThemePreference | null = null;
          if (!prefs.updated_at && !switchedPrincipal) {
            try {
              const raw = localStorage.getItem("conclave-theme");
              if (raw === "dark" || raw === "system") localTheme = raw;
            } catch {}
          }
          if (localTheme) {
            applyThemeFromServer(localTheme);
            void updateUserPreferences({ theme: localTheme }).catch(() => undefined);
          } else {
            applyThemeFromServer(prefs.theme);
          }
        } else {
          setUserPrefs(preferencesBeforeLoad(person.principal_id));
          setUserPrefsLoaded(true);
        }
        void refreshPending();

        if (isReauthAttempt && !switchedPrincipal) {
          spaceViewRef.current?.reconnectLive();
          unread.reconnectLive();
          setSignInCount((n) => n + 1);
          return;
        }

        restoreRouteAfterSignIn({
          setRoute,
          routeRef,
          historyIdxRef,
          person,
          switchedPrincipal,
          spList,
          prefs,
        });
      } catch (err: any) {
        if (!current()) return;
        setAuthChecked(true);
        if (isReauthAttempt) {
          setAuthError((err as Error).message || "Sign-in failed.");
          return;
        }
        if (err?.status === 401) {
          setMe(null);
          setAuthError(undefined);
        } else {
          setAuthError((err as Error).message || "Unable to connect to Conclave.");
        }
      }
    },
    [me?.principal_id, showArchived, forgetPerson, refreshPending],
  );
  return bootstrapSession;
}
