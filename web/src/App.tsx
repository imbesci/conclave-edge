import * as Dialog from "@radix-ui/react-dialog";
import { Bell, Command as CommandIcon, Loader2, Menu } from "lucide-react";
import {
  type Dispatch,
  lazy,
  type RefObject,
  type SetStateAction,
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { Toaster, toast } from "sonner";

import { confirmDialog } from "@/lib/confirm";
import {
  api,
  bearerToken,
  clearClientCaches,
  invalidateSpaceCache,
  prefetchAdmin,
  prefetchCompliance,
  prefetchInbox,
  prefetchSpace,
  setBearerToken,
  setGraphToken,
  setCacheOwner,
  signedInAs,
  signInAs,
  type ModelsCatalog,
  type Person,
  type Skill,
  type Space,
  type ThemePreference,
  type UserPreferences,
  type UserPreferencesPatch,
} from "@/lib/api";
import { can, seesAdmin, seesPlatform } from "@/lib/access";
import { featureFlagsApi, featureForRoute, FeaturesProvider, type FeatureFlagMap } from "@/lib/feature-flags";
import { pagesApi } from "@/lib/pages";
import { widgetsApi } from "@/lib/widgets";
import { calculatorLibraryApi } from "@/lib/scenarios";
import {
  disableBrowserPush,
  dropPushOfOthers,
  formatBadgeCount,
  parseNotificationLink,
} from "@/lib/notifications";
import { clearDrafts } from "@/lib/drafts";
import { clearPendingSends } from "@/lib/pending-sends";
import { configureToastDefaults } from "@/lib/toast-config";
import { type NotificationTab, parseRoute, routePath, type AdminTab, type AppRoute } from "@/lib/router";
import { loadRecentSpaceIds, recordRecentSpace } from "@/lib/search";
import { NavigateContext } from "@/lib/navigate-context";
import { SpaceContext } from "@/lib/space-context";
import {
  DEFAULT_USER_PREFERENCES,
  preferencesBeforeLoad,
  startsOnBoard,
  rememberChatChoices,
  UserPreferencesContext,
} from "@/lib/preferences";
import { useTheme } from "@/lib/theme";
import { confirmDiscardUnsaved, hasAnyUnsavedChanges, ifDiscardable } from "@/lib/unsaved-guard";
import { useUnread } from "./components/notifications/useUnread";
import "./components/notifications/notifications.css";
import { SpaceView, type SpaceViewHandle } from "./components/space/SpaceView";
import { closeEvidencePanel, EvidenceProvider } from "./components/viewers/EvidenceViewer";
import { Sidebar } from "./components/nav/Sidebar";
import { CommandPalette } from "./components/ui/CommandPalette";
import { Button } from "./components/ui/primitives";
import { SignIn } from "./components/views/SignIn";

const AdminView = lazy(() => import("./components/admin/AdminView").then((m) => ({ default: m.AdminView })));
const ConnectFilesView = lazy(() =>
  import("./components/views/ConnectFilesView").then((m) => ({ default: m.ConnectFilesView })),
);
const ComplianceView = lazy(() =>
  import("./components/views/ComplianceView").then((m) => ({ default: m.ComplianceView })),
);
const InboxView = lazy(() => import("./components/views/InboxView").then((m) => ({ default: m.InboxView })));
const MemoriesView = lazy(() =>
  import("./components/views/MemoriesView").then((m) => ({ default: m.MemoriesView })),
);
const NewRoomView = lazy(() =>
  import("./components/views/NewRoomView").then((m) => ({ default: m.NewRoomView })),
);
const PreferencesView = lazy(() =>
  import("./components/views/PreferencesView").then((m) => ({ default: m.PreferencesView })),
);
const DigestView = lazy(() =>
  import("./components/views/DigestView").then((m) => ({ default: m.DigestView })),
);
const WorkflowsView = lazy(() =>
  import("./components/views/WorkflowsView").then((m) => ({ default: m.WorkflowsView })),
);
const SkillsView = lazy(() =>
  import("./components/views/SkillsView").then((m) => ({ default: m.SkillsView })),
);
const TaskDetailView = lazy(() =>
  import("./components/views/TaskDetailView").then((m) => ({ default: m.TaskDetailView })),
);

const GridsView = lazy(() => import("./components/grids/GridsView").then((m) => ({ default: m.GridsView })));
const GridView = lazy(() => import("./components/grids/GridView").then((m) => ({ default: m.GridView })));
const MonitorsView = lazy(() =>
  import("./components/monitors/MonitorsView").then((m) => ({ default: m.MonitorsView })),
);
const NotificationsView = lazy(() =>
  import("./components/notifications/NotificationsView").then((m) => ({ default: m.NotificationsView })),
);
const ScenariosView = lazy(() =>
  import("./components/scenarios/ScenariosView").then((m) => ({ default: m.ScenariosView })),
);
const ConnectChatView = lazy(() =>
  import("./components/notifications/ConnectChatView").then((m) => ({ default: m.ConnectChatView })),
);
const ScenarioView = lazy(() =>
  import("./components/scenarios/ScenarioView").then((m) => ({ default: m.ScenarioView })),
);
const CalculatorBuilderView = lazy(() =>
  import("./components/scenarios/CalculatorBuilderView").then((m) => ({
    default: m.CalculatorBuilderView,
  })),
);
const DiagramsView = lazy(() =>
  import("./components/diagrams/DiagramsView").then((m) => ({ default: m.DiagramsView })),
);
const DiagramView = lazy(() =>
  import("./components/diagrams/DiagramView").then((m) => ({ default: m.DiagramView })),
);
const BoardPage = lazy(() => import("./components/board/BoardPage").then((m) => ({ default: m.BoardPage })));
const PagesView = lazy(() => import("./components/pages/PagesView").then((m) => ({ default: m.PagesView })));
const PageView = lazy(() => import("./components/pages/PageView").then((m) => ({ default: m.PageView })));
const SearchView = lazy(() =>
  import("./components/search/SearchView").then((m) => ({ default: m.SearchView })),
);

const NAV_WIDTH_KEY = "conclave.navWidth";
const NAV_COLLAPSED_KEY = "conclave.navCollapsed";

function maxNavWidthForViewport(): number {
  if (typeof window === "undefined") return 420;
  return Math.min(420, Math.max(236, Math.floor(window.innerWidth * 0.32)));
}

function clampNavWidth(w: number): number {
  return Math.max(236, Math.min(maxNavWidthForViewport(), Math.round(w)));
}

function readNavWidth(): number {
  try {
    const raw = Number(localStorage.getItem(NAV_WIDTH_KEY));
    if (Number.isFinite(raw) && raw >= 236 && raw <= 420) return raw;
  } catch {}
  return 272;
}

const SPACES_POLL_MS = 5_000;
const SPACES_BACKUP_MS = 60_000;
const PENDING_POLL_MS = 60_000;
const PENDING_BACKUP_MS = 300_000;
const TOLD_SPREAD_MS = 1_000;
const TOLD_GAP_MS = 3_000;

function useNavLayout(navWidth: number) {
  const [navCollapsed, setNavCollapsed] = useState(() => {
    try {
      return localStorage.getItem(NAV_COLLAPSED_KEY) === "1";
    } catch {
      return false;
    }
  });
  const [viewportWidth, setViewportWidth] = useState<number>(() =>
    typeof window !== "undefined" ? window.innerWidth : 1440,
  );
  const effectiveNavWidth = navCollapsed
    ? 56
    : Math.max(236, Math.min(navWidth, Math.min(420, Math.max(236, Math.floor(viewportWidth * 0.32)))));
  useEffect(() => {
    try {
      localStorage.setItem(NAV_COLLAPSED_KEY, navCollapsed ? "1" : "0");
    } catch {}
  }, [navCollapsed]);
  useEffect(() => {
    document.documentElement.style.setProperty("--app-nav-w", `${effectiveNavWidth}px`);
  }, [effectiveNavWidth]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && !e.shiftKey && !e.altKey && e.key === "\\") {
        if (window.innerWidth <= 960) return;
        e.preventDefault();
        setNavCollapsed((c) => !c);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const mobileNavTriggerRef = useRef<HTMLElement | null>(null);
  const [cmdOpen, setCmdOpen] = useState(false);

  const openMobileNav = useCallback(() => {
    mobileNavTriggerRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setMobileNavOpen(true);
  }, []);
  const closeMobileNav = useCallback(() => {
    setMobileNavOpen(false);
    const trigger = mobileNavTriggerRef.current;
    mobileNavTriggerRef.current = null;
    if (trigger && trigger.isConnected) {
      window.setTimeout(() => trigger.focus(), 0);
    }
  }, []);
  useEffect(() => {
    if (!mobileNavOpen || cmdOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        closeMobileNav();
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [mobileNavOpen, cmdOpen, closeMobileNav]);
  return {
    navCollapsed,
    setNavCollapsed,
    setViewportWidth,
    effectiveNavWidth,
    mobileNavOpen,
    setMobileNavOpen,
    cmdOpen,
    setCmdOpen,
    openMobileNav,
    closeMobileNav,
  };
}

type UseAppNavigationOptions = {
  navRef: RefObject<HTMLElement | null>;
  lastWinWidthRef: RefObject<number>;
  setRoute: Dispatch<SetStateAction<AppRoute>>;
  routeRef: RefObject<AppRoute>;
  historyIdxRef: RefObject<number>;
  revertingPopRef: RefObject<boolean>;
  allowPopRef: RefObject<boolean>;
  navLayout: ReturnType<typeof useNavLayout>;
};

function useAppNavigation({
  navRef,
  lastWinWidthRef,
  setRoute,
  routeRef,
  historyIdxRef,
  revertingPopRef,
  allowPopRef,
  navLayout,
}: UseAppNavigationOptions) {
  const { setViewportWidth, mobileNavOpen, setMobileNavOpen } = navLayout;

  const navigate = useCallback((next: AppRoute, replace = false, opts?: { confirmed?: boolean }) => {
    const curUrl = routePath(routeRef.current);
    const url = routePath(next);
    if (!opts?.confirmed) {
      if (url !== curUrl) {
        ifDiscardable(() => {
          closeEvidencePanel({ force: true });
          navigateRef.current(next, replace, { confirmed: true });
        });
        return;
      } else if (!closeEvidencePanel()) {
        return;
      }
    }
    routeRef.current = next;
    setRoute(next);
    setMobileNavOpen(false);
    const browserUrl = `${window.location.pathname}${window.location.search}${window.location.hash}`;
    if (browserUrl !== url) {
      if (replace) {
        window.history.replaceState({ __conclaveIdx: historyIdxRef.current }, "", url);
      } else {
        historyIdxRef.current += 1;
        window.history.pushState({ __conclaveIdx: historyIdxRef.current }, "", url);
      }
    }
  }, []);
  const navigateRef = useRef(navigate);

  useEffect(() => {
    const existing = window.history.state as { __conclaveIdx?: unknown } | null;
    if (!existing || typeof existing.__conclaveIdx !== "number") {
      const curUrl = `${window.location.pathname}${window.location.search}${window.location.hash}`;
      window.history.replaceState({ ...(existing || {}), __conclaveIdx: historyIdxRef.current }, "", curUrl);
    }

    const onPop = (ev: PopStateEvent) => {
      if (revertingPopRef.current) {
        revertingPopRef.current = false;
        return;
      }
      const nextRoute = parseRoute(window.location.pathname, window.location.search, window.location.hash);
      const curUrl = routePath(routeRef.current);
      const nextUrl = routePath(nextRoute);
      const incomingIdx =
        ev.state && typeof (ev.state as any).__conclaveIdx === "number"
          ? ((ev.state as any).__conclaveIdx as number)
          : null;

      const allowed = allowPopRef.current;
      allowPopRef.current = false;
      if (nextUrl !== curUrl && !allowed && hasAnyUnsavedChanges()) {
        if (incomingIdx !== null && incomingIdx !== historyIdxRef.current) {
          const delta = historyIdxRef.current - incomingIdx;
          revertingPopRef.current = true;
          window.history.go(delta);
          ifDiscardable(() => {
            allowPopRef.current = true;
            window.history.go(-delta);
          });
        } else {
          window.history.pushState({ __conclaveIdx: historyIdxRef.current }, "", curUrl);
          ifDiscardable(() => {
            closeEvidencePanel({ force: true });
            navigateRef.current(nextRoute, false, { confirmed: true });
          });
        }
        return;
      }

      if (nextUrl !== curUrl) {
        closeEvidencePanel({ force: true });
      }
      if (incomingIdx !== null) {
        historyIdxRef.current = incomingIdx;
      }
      routeRef.current = nextRoute;
      setRoute(nextRoute);
    };
    const onResize = () => {
      const w = window.innerWidth;
      if (w !== lastWinWidthRef.current) {
        lastWinWidthRef.current = w;
        setViewportWidth(w);
        if (w > 960) setMobileNavOpen(false);
      }
    };
    window.addEventListener("popstate", onPop);
    window.addEventListener("resize", onResize);
    return () => {
      window.removeEventListener("popstate", onPop);
      window.removeEventListener("resize", onResize);
    };
  }, []);

  useEffect(() => {
    const sw = typeof navigator !== "undefined" ? navigator.serviceWorker : undefined;
    if (!sw || typeof sw.addEventListener !== "function") return;
    const onSwMessage = (ev: MessageEvent) => {
      const data = ev.data;
      if (
        data &&
        typeof data === "object" &&
        data.type === "conclave:navigate" &&
        typeof data.link === "string" &&
        data.link.startsWith("/") &&
        !data.link.startsWith("//")
      ) {
        navigate(parseNotificationLink(data.link));
      }
    };
    sw.addEventListener("message", onSwMessage);
    return () => sw.removeEventListener("message", onSwMessage);
  }, [navigate]);

  useEffect(() => {
    if (mobileNavOpen) {
      window.setTimeout(() => {
        navRef.current?.focus({ preventScroll: true });
      }, 0);
    }
  }, [mobileNavOpen]);
  return navigate;
}

type UsePendingApprovalsOptions = {
  sessionRef: RefObject<number>;
  setPendingApprovals: Dispatch<SetStateAction<number>>;
  lastToolApprovalsRef: RefObject<number>;
  lastFeatRequestsRef: RefObject<number>;
  lastCalcPromoRef: RefObject<number>;
  lastPageSharesRef: RefObject<number>;
  lastWidgetSharesRef: RefObject<number>;
  calculatorsEnabledRef: RefObject<boolean>;
  pagesEnabledRef: RefObject<boolean>;
  boardEnabledRef: RefObject<boolean>;
};

function usePendingApprovals({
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
}: UsePendingApprovalsOptions) {
  const pendingAskedAtRef = useRef(0);
  const pendingAskRef = useRef({ asked: 0, shown: 0 });
  const pendingFailedRef = useRef(false);

  const refreshPending = useCallback(async () => {
    const session = sessionRef.current;
    pendingAskedAtRef.current = Date.now();
    const ask = ++pendingAskRef.current.asked;
    const [apprList, featCount, calcPromoCount, pageShares, widgetShares] = await Promise.all([
      api.approvals().catch(() => null),
      featureFlagsApi.pendingCount().catch(() => null),
      calculatorsEnabledRef.current
        ? calculatorLibraryApi.pendingPromotionCount().catch(() => null)
        : Promise.resolve({ count: 0 }),
      pagesEnabledRef.current ? pagesApi.toCheck().catch(() => null) : Promise.resolve([]),
      boardEnabledRef.current ? widgetsApi.toCheck().catch(() => null) : Promise.resolve([]),
    ]);
    if (sessionRef.current !== session || ask < pendingAskRef.current.shown) return;
    pendingAskRef.current.shown = ask;
    pendingFailedRef.current = !apprList || !featCount || !calcPromoCount || !pageShares || !widgetShares;
    if (apprList) lastToolApprovalsRef.current = apprList.filter((a) => a.status === "pending").length;
    if (featCount) lastFeatRequestsRef.current = featCount.count;
    if (calcPromoCount) lastCalcPromoRef.current = calcPromoCount.count;
    if (pageShares) lastPageSharesRef.current = pageShares.length;
    if (widgetShares) lastWidgetSharesRef.current = widgetShares.length;
    if (apprList || featCount || calcPromoCount || pageShares || widgetShares) {
      setPendingApprovals(
        lastToolApprovalsRef.current +
          lastFeatRequestsRef.current +
          lastCalcPromoRef.current +
          lastPageSharesRef.current +
          lastWidgetSharesRef.current,
      );
    }
  }, []);
  return { pendingAskedAtRef, pendingAskRef, pendingFailedRef, refreshPending };
}

type UseSpaceListOptions = {
  sessionRef: RefObject<number>;
  me: Person | null;
  reauthOverlay: boolean;
  setReauthOverlay: Dispatch<SetStateAction<boolean>>;
  setSpaces: Dispatch<SetStateAction<Space[]>>;
  showArchived: boolean;
  navigate: (next: AppRoute, replace?: boolean, opts?: { confirmed?: boolean }) => void;
  spacesAskedAtRef: RefObject<number>;
  spacesAskRef: RefObject<{ asked: number; shown: number }>;
  pendingAskedAtRef: RefObject<number>;
  refreshPending: () => Promise<void>;
};

function useSpaceList({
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
}: UseSpaceListOptions) {
  const refreshSpaces = useCallback(
    async (archived = showArchived, withPending = true) => {
      const session = sessionRef.current;
      spacesAskedAtRef.current = Date.now();
      const ask = ++spacesAskRef.current.asked;
      try {
        const [spList] = await Promise.all([
          api.spaces(archived),
          withPending ? refreshPending() : undefined,
        ]);
        if (sessionRef.current !== session) return null;
        if (ask < spacesAskRef.current.shown) return spList;
        spacesAskRef.current.shown = ask;
        setSpaces((prev) => (JSON.stringify(prev) === JSON.stringify(spList) ? prev : spList));
        return spList;
      } catch (err: any) {
        spacesAskedAtRef.current = 0;
        if (sessionRef.current === session && err?.status === 401) {
          setReauthOverlay(true);
        }
        return null;
      }
    },
    [showArchived, refreshPending],
  );

  const handleAuthExpired = useCallback(() => {
    setReauthOverlay(true);
  }, []);

  const handleRoomsChanged = useCallback(() => {
    void refreshSpaces(showArchived);
  }, [refreshSpaces, showArchived]);

  const refreshRoomsRef = useRef(refreshSpaces);
  refreshRoomsRef.current = refreshSpaces;
  const toldTimersRef = useRef<{ rooms?: number; pending?: number }>({});
  const askSoon = useCallback((what: "rooms" | "pending", askedAt: number, ask: () => void) => {
    const timers = toldTimersRef.current;
    if (document.hidden || timers[what] !== undefined) return;
    timers[what] = window.setTimeout(
      () => {
        timers[what] = undefined;
        ask();
      },
      Math.max(askedAt + TOLD_GAP_MS - Date.now(), 0) + Math.random() * TOLD_SPREAD_MS,
    );
  }, []);
  const handleToldRoomsChanged = useCallback(
    () => askSoon("rooms", spacesAskedAtRef.current, () => void refreshRoomsRef.current(undefined, false)),
    [askSoon],
  );
  const handleToldPendingChanged = useCallback(
    () => askSoon("pending", pendingAskedAtRef.current, () => void refreshPending()),
    [askSoon, refreshPending],
  );
  useEffect(
    () => () => {
      window.clearTimeout(toldTimersRef.current.rooms);
      window.clearTimeout(toldTimersRef.current.pending);
      toldTimersRef.current = {};
    },
    [me?.principal_id, reauthOverlay],
  );

  const handleSelectSpace = useCallback(
    (sid: string) => navigate({ view: "space", spaceId: sid }),
    [navigate],
  );
  return {
    refreshSpaces,
    handleAuthExpired,
    handleRoomsChanged,
    handleToldRoomsChanged,
    handleToldPendingChanged,
    handleSelectSpace,
  };
}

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

function useUserPreferenceUpdates({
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

type UseActiveSpaceOptions = {
  me: Person | null;
  route: AppRoute;
  spaces: Space[];
  userFeatures: FeatureFlagMap;
  scopedPilots: string[];
  scopedPilotsLoaded: boolean;
  spaceFeatures: { spaceId: string; map: FeatureFlagMap } | null;
  setSpaceFeatures: Dispatch<SetStateAction<{ spaceId: string; map: FeatureFlagMap } | null>>;
  featuresVersion: number;
  activeSpaceId: string | null;
  navigate: (next: AppRoute, replace?: boolean, opts?: { confirmed?: boolean }) => void;
  unread: ReturnType<typeof useUnread>;
};

function useActiveSpace({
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
}: UseActiveSpaceOptions) {
  const hasUnreadRooms = useMemo(() => {
    for (const s of spaces) {
      if (!s.member || s.archived_at || s.space_id === activeSpaceId) continue;
      if (s.activity_state === "needs_input") return true;
      const r = unread.unreadBySpace[s.space_id];
      if (r && (r.mentions > 0 || (!r.muted && (r.unread > 0 || r.marked_unread)))) {
        return true;
      }
    }
    return false;
  }, [spaces, activeSpaceId, unread.unreadBySpace]);

  useEffect(() => {
    if (!me || !activeSpaceId) {
      setSpaceFeatures(null);
      return;
    }
    let alive = true;
    const targetId = activeSpaceId;
    void featureFlagsApi
      .effective(targetId)
      .then((res) => {
        if (alive) setSpaceFeatures({ spaceId: targetId, map: res.features });
      })
      .catch(() => {
        if (alive) setSpaceFeatures(null);
      });
    return () => {
      alive = false;
    };
  }, [me?.principal_id, activeSpaceId, featuresVersion]);

  const activeSpaceFeatures = useMemo(
    () =>
      activeSpaceId && spaceFeatures?.spaceId === activeSpaceId
        ? { ...userFeatures, ...spaceFeatures.map }
        : userFeatures,
    [activeSpaceId, userFeatures, spaceFeatures],
  );

  useEffect(() => {
    if (!me || !scopedPilotsLoaded) return;
    const required = featureForRoute(route);
    if (required && userFeatures[required] === false && !scopedPilots.includes(required)) {
      const fallback = spaces.find((s) => s.member && !s.archived_at);
      navigate(fallback ? { view: "space", spaceId: fallback.space_id } : { view: "inbox" }, true);
    }
  }, [me, route, userFeatures, scopedPilots, scopedPilotsLoaded, spaces, navigate]);
  return { hasUnreadRooms, activeSpaceFeatures };
}

type RestoreRouteAfterSignInOptions = {
  setRoute: Dispatch<SetStateAction<AppRoute>>;
  routeRef: RefObject<AppRoute>;
  historyIdxRef: RefObject<number>;
  person: Person;
  switchedPrincipal: boolean;
  spList: Space[];
  prefs: UserPreferences | null;
};

function restoreRouteAfterSignIn({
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

type UseNotificationUpdatesOptions = {
  sessionRef: RefObject<number>;
  me: Person | null;
  reauthOverlay: boolean;
  shellState: ReturnType<typeof useShellState>;
  showArchived: boolean;
  activeSpaceId: string | null;
  spacesAskedAtRef: RefObject<number>;
  pendingApprovalsState: ReturnType<typeof usePendingApprovals>;
  refreshSpaces: (archived?: boolean, withPending?: boolean) => Promise<Space[] | null>;
  bootstrapSession: (isReauthAttempt?: boolean) => Promise<void>;
};

function useNotificationUpdates({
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
}: UseNotificationUpdatesOptions) {
  const { setRecentSpaceIds, setModelsCatalog, unread } = shellState;

  const { pendingAskedAtRef, pendingFailedRef, refreshPending } = pendingApprovalsState;

  useEffect(() => {
    void bootstrapSession(false);
  }, []);

  const prevShowArchivedRef = useRef(showArchived);
  useEffect(() => {
    if (prevShowArchivedRef.current === showArchived) return;
    prevShowArchivedRef.current = showArchived;
    if (me) void refreshSpaces(showArchived);
  }, [me, showArchived, refreshSpaces]);

  const refreshModels = useCallback(() => {
    const session = sessionRef.current;
    void api
      .models(true)
      .then((next) => {
        if (sessionRef.current !== session) return;
        setModelsCatalog((prev) => (JSON.stringify(prev) === JSON.stringify(next) ? prev : next));
      })
      .catch(() => undefined);
  }, []);

  const { liveConnectedRef, refreshUnread } = unread;
  useEffect(() => {
    if (!me || reauthOverlay) return;
    const extra = Math.random() * 0.2;
    const poll = () => {
      if (document.hidden) return;
      const told = liveConnectedRef.current;
      const now = Date.now();
      const withPending =
        now - pendingAskedAtRef.current >=
        (told && !pendingFailedRef.current ? PENDING_BACKUP_MS : PENDING_POLL_MS);
      if (withPending) refreshModels();
      if (!told) void refreshUnread();
      if (!told || now - spacesAskedAtRef.current >= SPACES_BACKUP_MS * (1 + extra))
        void refreshSpaces(showArchived, withPending);
      else if (withPending) void refreshPending();
    };
    const looked = () => {
      if (document.hidden) return;
      refreshModels();
      void refreshSpaces(showArchived);
      void refreshUnread();
    };
    const timer = window.setInterval(poll, SPACES_POLL_MS);
    document.addEventListener("visibilitychange", looked);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", looked);
    };
  }, [
    me,
    reauthOverlay,
    showArchived,
    refreshSpaces,
    refreshPending,
    refreshModels,
    liveConnectedRef,
    refreshUnread,
  ]);

  useEffect(() => {
    if (!me || !activeSpaceId) return;
    setRecentSpaceIds(recordRecentSpace(me.principal_id, activeSpaceId));
  }, [me, activeSpaceId]);

  const handleNotificationsChanged = useCallback(() => {
    void unread.refreshUnread();
  }, [unread.refreshUnread]);
  return handleNotificationsChanged;
}

type UseWorkspaceActionsOptions = {
  spaceViewRef: RefObject<SpaceViewHandle | null>;
  lastSpaceIdRef: RefObject<string | null>;
  route: AppRoute;
  spaces: Space[];
  setSearchDraft: Dispatch<SetStateAction<{ q: string; opened: number }>>;
  setPendingPrompt: Dispatch<
    SetStateAction<{ id: number; text: string; skill?: Skill; send?: boolean } | null>
  >;
  showArchived: boolean;
  activeSpaceId: string | null;
  navigate: (next: AppRoute, replace?: boolean, opts?: { confirmed?: boolean }) => void;
  refreshSpaces: (archived?: boolean, withPending?: boolean) => Promise<Space[] | null>;
  unread: ReturnType<typeof useUnread>;
};

function useWorkspaceActions({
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
}: UseWorkspaceActionsOptions) {
  const handleInboxApprovalsChanged = useCallback(() => {
    void refreshSpaces(showArchived);
    void unread.refreshUnread();
  }, [refreshSpaces, showArchived, unread.refreshUnread]);

  const handleOpenSearchPage = useCallback(
    ({ q, spaceId }: { q: string; spaceId?: string | null }) => {
      setSearchDraft((prev) => ({ q, opened: prev.opened + 1 }));
      navigate({ view: "search", initialSpaceId: spaceId ?? undefined });
    },
    [navigate],
  );

  const handleAskAgent = useCallback(
    (prompt: string) => {
      const clean = prompt.trim();
      if (!clean) return;
      if (route.view === "space" && spaceViewRef.current) {
        spaceViewRef.current.prefillPrompt(clean);
        return;
      }
      const fallbackId =
        lastSpaceIdRef.current ??
        spaces.find((s) => s.member && s.kind === "personal" && !s.archived_at)?.space_id ??
        spaces.find((s) => s.member && !s.archived_at)?.space_id;
      if (fallbackId) {
        setPendingPrompt({ id: Date.now(), text: clean });
        navigate({ view: "space", spaceId: fallbackId });
      }
    },
    [route.view, spaces, navigate],
  );
  const handleAskInNewChat = async (text: string): Promise<boolean> => {
    try {
      const created = await api.newPersonalSession("New session");
      await refreshSpaces(showArchived);
      setPendingPrompt({ id: Date.now(), text, send: true });
      navigate({ view: "space", spaceId: created.space_id });
      return true;
    } catch (err) {
      toast.error((err as Error).message || "Could not start a new chat");
      return false;
    }
  };
  const handleNewPersonalSession = async () => {
    if (!(await confirmDiscardUnsaved())) return;
    try {
      const created = await api.newPersonalSession("New session");
      await refreshSpaces(showArchived);
      navigate({ view: "space", spaceId: created.space_id }, false, { confirmed: true });
    } catch (err) {
      toast.error((err as Error).message || "Could not start new session");
    }
  };

  const handleRenameSession = async (sp: Space, name: string) => {
    const trimmed = name.trim();
    if (!trimmed || trimmed === sp.name) return;
    try {
      await api.updateSpace(sp.space_id, { name: trimmed });
      await refreshSpaces(showArchived);
    } catch (err) {
      toast.error((err as Error).message || "Could not rename session");
    }
  };

  const handleArchiveSession = async (sp: Space, archived: boolean) => {
    if (
      archived &&
      !(await confirmDialog({
        title: `Archive “${sp.name}”?`,
        body: "You can restore it later from Archived sessions.",
        confirm: "Archive",
      }))
    ) {
      return;
    }
    try {
      await api.updateSpace(sp.space_id, { archived });
      const list = await refreshSpaces(showArchived);
      toast.success(archived ? "Session archived" : "Session restored");
      if (archived && activeSpaceId === sp.space_id && list) {
        const next = list.find((s) => s.member && !s.archived_at && s.space_id !== sp.space_id);
        if (next) navigate({ view: "space", spaceId: next.space_id });
        else navigate({ view: "inbox" });
      }
    } catch (err) {
      toast.error((err as Error).message || "Could not update session");
    }
  };
  return {
    handleInboxApprovalsChanged,
    handleOpenSearchPage,
    handleAskAgent,
    handleAskInNewChat,
    handleNewPersonalSession,
    handleRenameSession,
    handleArchiveSession,
  };
}

type UseShellActionsOptions = {
  hoverTimerRef: RefObject<number | undefined>;
  setMe: Dispatch<SetStateAction<Person | null>>;
  setAuthError: Dispatch<SetStateAction<string | undefined>>;
  setReauthOverlay: Dispatch<SetStateAction<boolean>>;
  setRoute: Dispatch<SetStateAction<AppRoute>>;
  routeRef: RefObject<AppRoute>;
  historyIdxRef: RefObject<number>;
  setNavWidth: Dispatch<SetStateAction<number>>;
  setNavResizing: Dispatch<SetStateAction<boolean>>;
  effectiveNavWidth: number;
  forgetPerson: () => void;
};

function useShellActions({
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
}: UseShellActionsOptions) {
  const handleSignOut = async () => {
    if (!(await confirmDiscardUnsaved())) return;
    closeEvidencePanel({ force: true });
    await Promise.race([
      disableBrowserPush().catch(() => undefined),
      new Promise((done) => window.setTimeout(done, 2000)),
    ]);
    signInAs(null);
    setBearerToken(null);
    setGraphToken(null);
    forgetPerson();
    setMe(null);
    setReauthOverlay(false);
    setAuthError(undefined);
    routeRef.current = { view: "root" };
    setRoute({ view: "root" });
    window.history.replaceState({ __conclaveIdx: historyIdxRef.current }, "", "/");
  };

  const startNavResize = (e: React.PointerEvent) => {
    e.preventDefault();
    const startX = e.clientX;
    const startW = effectiveNavWidth;
    setNavResizing(true);
    const onMove = (ev: PointerEvent) => {
      const clamped = clampNavWidth(startW + (ev.clientX - startX));
      setNavWidth(clamped);
      try {
        localStorage.setItem(NAV_WIDTH_KEY, String(clamped));
      } catch {}
    };
    const onUp = () => {
      setNavResizing(false);
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  };

  const scheduleHoverPrefetch = (fn: () => void) => {
    window.clearTimeout(hoverTimerRef.current);
    hoverTimerRef.current = window.setTimeout(fn, 110);
  };
  return { handleSignOut, startNavResize, scheduleHoverPrefetch };
}

type ServerUnreachableProps = {
  setAuthChecked: Dispatch<SetStateAction<boolean>>;
  bootstrapSession: (isReauthAttempt?: boolean) => Promise<void>;
};

function ServerUnreachable({ setAuthChecked, bootstrapSession }: ServerUnreachableProps) {
  return (
    <div className="signin" data-testid="conclave-unreachable">
      <div className="signin-card" role="alert">
        <strong style={{ fontSize: 16 }}>Can&apos;t reach Conclave</strong>
        <p className="lbl" style={{ margin: "6px 0 14px" }}>
          Check your connection, then try again.
        </p>
        <Button
          variant="accent"
          onClick={() => {
            setAuthChecked(false);
            void bootstrapSession(false);
          }}
        >
          Retry
        </Button>
      </div>
    </div>
  );
}

type MobileTopBarProps = {
  navLayout: ReturnType<typeof useNavLayout>;
  navigate: (next: AppRoute, replace?: boolean, opts?: { confirmed?: boolean }) => void;
  unread: ReturnType<typeof useUnread>;
  hasUnreadRooms: boolean;
};

function MobileTopBar({ navLayout, navigate, unread, hasUnreadRooms }: MobileTopBarProps) {
  const { mobileNavOpen, setCmdOpen, openMobileNav } = navLayout;

  return (
    <div className="mobile-bar" inert={mobileNavOpen || undefined}>
      <Button
        size="icon"
        variant="ghost"
        className="mobile-menu-btn"
        aria-label="Open navigation"
        onClick={openMobileNav}
      >
        <Menu size={17} />
        {hasUnreadRooms && (
          <>
            <span className="mobile-menu-dot" aria-hidden="true" />
            <span className="sr-only">Unread chats</span>
          </>
        )}
      </Button>
      <strong style={{ fontSize: 14 }}>Conclave</strong>
      <div style={{ display: "flex", alignItems: "center", gap: 4 }}>
        <Button
          size="icon"
          variant="ghost"
          aria-label="Open notifications"
          onClick={() => navigate({ view: "notifications", tab: "list" })}
          style={{ position: "relative" }}
        >
          <Bell size={15} />
          {unread.notificationCount > 0 && (
            <span className="ri-badge mention mobile-bell-badge">
              {formatBadgeCount(unread.notificationCount, unread.cap)}
            </span>
          )}
        </Button>
        <Button
          size="icon"
          variant="ghost"
          aria-label="Open command palette"
          onClick={() => setCmdOpen(true)}
        >
          <CommandIcon size={15} />
        </Button>
      </div>
    </div>
  );
}

type AppSearchViewProps = {
  me: Person;
  route: { view: "search"; initialQuery?: string; initialPersonId?: string; initialSpaceId?: string };
  spaces: Space[];
  searchDraft: { q: string; opened: number };
  navigate: (next: AppRoute, replace?: boolean, opts?: { confirmed?: boolean }) => void;
  handleAuthExpired: () => void;
  handleAskAgent: (prompt: string) => void;
};

function AppSearchView({
  me,
  route,
  spaces,
  searchDraft,
  navigate,
  handleAuthExpired,
  handleAskAgent,
}: AppSearchViewProps) {
  return (
    <SearchView
      me={me}
      spaces={spaces}
      openedCount={searchDraft.opened}
      initialQuery={route.initialQuery ?? searchDraft.q}
      initialPersonId={route.initialPersonId}
      initialSpaceId={route.initialSpaceId}
      navigate={navigate}
      onAskAgent={handleAskAgent}
      onAuthExpired={handleAuthExpired}
    />
  );
}

type ShortcutsDialogProps = {
  sessionBootstrap: ReturnType<typeof useSessionBootstrap>;
};

function ShortcutsDialog({ sessionBootstrap }: ShortcutsDialogProps) {
  const { authMode, authError, bootstrapSession } = sessionBootstrap;

  return (
    <Dialog.Root open>
      <Dialog.Portal>
        <Dialog.Overlay className="overlay" style={{ zIndex: 120 }} data-testid="conclave-reauth-overlay">
          <Dialog.Content
            aria-label="Session expired — sign in again"
            aria-describedby={undefined}
            className="outline-none"
            onOpenAutoFocus={(e) => {
              const root =
                e.currentTarget instanceof Element
                  ? e.currentTarget
                  : e.target instanceof Element
                    ? e.target
                    : null;
              const target = root?.querySelector<HTMLElement>(
                'input:not([type="hidden"]):not(:disabled), button.signin-user-btn',
              );
              if (target) {
                e.preventDefault();
                target.focus();
              }
            }}
            onEscapeKeyDown={(e) => e.preventDefault()}
            onPointerDownOutside={(e) => e.preventDefault()}
            onInteractOutside={(e) => e.preventDefault()}
          >
            <Dialog.Title className="sr-only">Session expired — sign in again</Dialog.Title>
            <SignIn
              authMode={authMode}
              error={authError}
              isReauth
              onSignedIn={() => void bootstrapSession(true)}
            />
          </Dialog.Content>
        </Dialog.Overlay>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

type UseNavHistoryOptions = {
  setRoute: Dispatch<SetStateAction<AppRoute>>;
  routeRef: RefObject<AppRoute>;
  navLayout: ReturnType<typeof useNavLayout>;
};

function useNavHistory({ setRoute, routeRef, navLayout }: UseNavHistoryOptions) {
  const navRef = useRef<HTMLElement>(null);
  const lastWinWidthRef = useRef<number>(window.innerWidth);
  const historyIdxRef = useRef<number>(
    typeof (window.history.state as any)?.__conclaveIdx === "number"
      ? (window.history.state as any).__conclaveIdx
      : 0,
  );
  const revertingPopRef = useRef(false);
  const allowPopRef = useRef(false);
  const navigate = useAppNavigation({
    navRef,
    lastWinWidthRef,
    setRoute,
    routeRef,
    historyIdxRef,
    revertingPopRef,
    allowPopRef,
    navLayout,
  });
  return { navRef, historyIdxRef, navigate };
}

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

function useBootstrapSession({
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

function useSessionBootstrap({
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

type SpaceRoute = Extract<AppRoute, { view: "space" }>;

type SpaceScreenProps = {
  route: SpaceRoute;
  openMobileNav: () => void;
  spaces: Space[];
  me: Person;
  spaceContext: { spaceId: string; me: string };
  navigate: (next: AppRoute, replace?: boolean, opts?: { confirmed?: boolean }) => void;
  showArchived: boolean;
  refreshSpaces: (archived?: boolean, withPending?: boolean) => Promise<Space[] | null>;
  spaceList: ReturnType<typeof useSpaceList>;
  handleOpenTask: (tid: string) => void;
  shellState: ReturnType<typeof useShellState>;
  spaceViewRef: RefObject<SpaceViewHandle | null>;
  handleInboxApprovalsChanged: () => void;
};

function SpaceScreen({
  route,
  openMobileNav,
  spaces,
  me,
  spaceContext,
  navigate,
  showArchived,
  refreshSpaces,
  spaceList,
  handleOpenTask,
  shellState,
  spaceViewRef,
  handleInboxApprovalsChanged,
}: SpaceScreenProps) {
  const { unread, hasUnreadRooms, activeSpaceFeatures, pendingPrompt, setPendingPrompt, modelsCatalog } =
    shellState;

  const { handleAuthExpired, handleRoomsChanged, handleSelectSpace } = spaceList;

  return (
    <FeaturesProvider features={activeSpaceFeatures}>
      <SpaceContext value={spaceContext}>
        <SpaceView
          key={me.principal_id}
          ref={spaceViewRef}
          spaceId={route.spaceId}
          initialArtifactId={route.artifactId}
          initialArtifactPage={route.artifactPage}
          initialArtifactHighlight={route.artifactHighlight}
          initialArtifactCommentId={route.artifactCommentId}
          initialArtifactReviewId={route.artifactReviewId}
          focusMessageId={route.messageId}
          focusNoteId={route.noteId}
          pendingPrompt={pendingPrompt}
          onConsumedPrompt={() => setPendingPrompt(null)}
          me={me.principal_id}
          allSpaces={spaces}
          modelsCatalog={modelsCatalog}
          roomUnread={unread.unreadBySpace[route.spaceId]}
          hasUnreadOtherRooms={hasUnreadRooms}
          notificationCount={unread.notificationCount}
          unreadCap={unread.cap}
          onOpenMobileNav={openMobileNav}
          onOpenNotifications={() => navigate({ view: "notifications", tab: "list" })}
          onMarkRoomRead={unread.markRoomRead}
          onMarkRoomUnread={unread.markRoomUnread}
          onToggleRoomMute={unread.toggleRoomMute}
          onMarkThreadRead={unread.markThreadRead}
          onRefreshSpaces={handleRoomsChanged}
          onApprovalsChanged={handleInboxApprovalsChanged}
          onSelectSpace={handleSelectSpace}
          onArtifactRouteChange={(aid, page, highlight, opts) =>
            navigate(
              {
                view: "space",
                spaceId: route.spaceId,
                artifactId: aid,
                artifactPage: page ?? undefined,
                artifactHighlight: highlight ?? undefined,
              },
              false,
              opts,
            )
          }
          onClearFocusMessage={() => {
            if (route.view === "space" && route.messageId) {
              navigate({ view: "space", spaceId: route.spaceId }, true);
            }
          }}
          onOpenTask={handleOpenTask}
          onLeftSpace={() => {
            const fallback = spaces.find((s) => s.member && !s.archived_at && s.space_id !== route.spaceId);
            if (fallback) navigate({ view: "space", spaceId: fallback.space_id });
            else navigate({ view: "inbox" });
          }}
          onAuthExpired={handleAuthExpired}
          onSpaceMissing={() => {
            const missingId = route.spaceId;
            invalidateSpaceCache(missingId);
            closeEvidencePanel();
            void refreshSpaces(showArchived).then((updated) => {
              const list = updated ?? spaces;
              const stillMember = list.some((s) => s.space_id === missingId && s.member);
              if (stillMember) return;
              const fallback = list.find((s) => s.member && !s.archived_at && s.space_id !== missingId);
              if (fallback) navigate({ view: "space", spaceId: fallback.space_id }, true);
              else navigate({ view: "inbox" }, true);
            });
          }}
        />
      </SpaceContext>
    </FeaturesProvider>
  );
}

type AppScreensProps = {
  route: AppRoute;
  spaces: Space[];
  me: Person;
  spaceContext: { spaceId: string; me: string };
  lastSpaceIdRef: RefObject<string | null>;
  hasAdminRole: boolean;
  navigate: (next: AppRoute, replace?: boolean, opts?: { confirmed?: boolean }) => void;
  showArchived: boolean;
  refreshSpaces: (archived?: boolean, withPending?: boolean) => Promise<Space[] | null>;
  handleAuthExpired: () => void;
  handleSelectSpace: (sid: string) => void;
  handleOpenTask: (tid: string) => void;
  shellState: ReturnType<typeof useShellState>;
  signInCount: number;
  handleNotificationsChanged: () => void;
  workspaceActions: ReturnType<typeof useWorkspaceActions>;
};

function AppScreens({
  route,
  spaces,
  me,
  spaceContext,
  lastSpaceIdRef,
  hasAdminRole,
  navigate,
  showArchived,
  refreshSpaces,
  handleAuthExpired,
  handleSelectSpace,
  handleOpenTask,
  shellState,
  signInCount,
  handleNotificationsChanged,
  workspaceActions,
}: AppScreensProps) {
  const { unread, searchDraft, setPendingPrompt, modelsCatalog } = shellState;

  const { handleInboxApprovalsChanged, handleAskAgent, handleAskInNewChat } = workspaceActions;

  return (
    <Suspense
      fallback={
        <div className="page-view">
          <div className="page-inner">
            <div className="lbl" style={{ display: "flex", alignItems: "center", gap: 8 }}>
              <Loader2 size={14} className="animate-spin" /> Loading view…
            </div>
          </div>
        </div>
      }
    >
      {route.view === "inbox" && (
        <SpaceContext value={spaceContext}>
          <InboxView
            focusApprovalId={route.approvalId}
            onOpenSpace={handleSelectSpace}
            onOpenTask={handleOpenTask}
            onApprovalsChanged={handleInboxApprovalsChanged}
            onNotificationsChanged={handleNotificationsChanged}
          />
        </SpaceContext>
      )}
      {route.view === "search" && (
        <AppSearchView
          key={JSON.stringify([
            me.principal_id,
            searchDraft.opened,
            route.initialQuery,
            route.initialPersonId,
            route.initialSpaceId,
          ])}
          me={me}
          route={route}
          spaces={spaces}
          searchDraft={searchDraft}
          navigate={navigate}
          handleAuthExpired={handleAuthExpired}
          handleAskAgent={handleAskAgent}
        />
      )}
      {route.view === "memories" && (
        <MemoriesView
          me={me}
          spaces={spaces}
          initialTab={route.tab}
          focusMemoryId={route.memoryId}
          navigate={navigate}
        />
      )}
      {route.view === "skills" && (
        <SkillsView
          me={me}
          spaces={spaces}
          focusSkillId={route.skillId}
          onUseSkill={(skill, sid) => {
            setPendingPrompt({ id: Date.now(), text: "", skill });
            navigate({ view: "space", spaceId: sid });
          }}
        />
      )}
      {route.view === "grids" && <GridsView me={me} spaces={spaces} navigate={navigate} />}
      {route.view === "grid" && (
        <GridView
          key={route.gridId}
          gridId={route.gridId}
          reviewing={Boolean(route.review)}
          me={me}
          spaces={spaces}
          navigate={navigate}
          signInCount={signInCount}
          onAuthExpired={handleAuthExpired}
        />
      )}
      {route.view === "monitors" && (
        <MonitorsView
          monitorId={route.monitorId}
          me={me}
          spaces={spaces}
          navigate={navigate}
          onNotificationsChanged={handleNotificationsChanged}
        />
      )}
      {route.view === "notifications" && (
        <NotificationsView
          tab={route.tab}
          settings={route.settings}
          liveVersion={unread.liveVersion}
          unreadCount={unread.notificationCount}
          cap={unread.cap}
          onChanged={handleNotificationsChanged}
          me={me}
          spaces={spaces}
          navigate={navigate}
        />
      )}
      {route.view === "connect-chat" && (
        <ConnectChatView provider={route.provider} me={me} navigate={navigate} />
      )}
      {route.view === "connect-files" && (
        <ConnectFilesView code={route.code} state={route.state} problem={route.problem} navigate={navigate} />
      )}
      {route.view === "scenarios" && (
        <ScenariosView
          me={me}
          spaces={spaces}
          navigate={navigate}
          onApprovalsChanged={handleInboxApprovalsChanged}
        />
      )}
      {route.view === "scenario" && (
        <ScenarioView scenarioId={route.scenarioId} me={me} spaces={spaces} navigate={navigate} />
      )}
      {route.view === "calculator-builder" && (
        <CalculatorBuilderView
          calcId={route.calcId}
          scenarioId={route.scenarioId}
          fromCalcId={route.fromCalcId}
          me={me}
          spaces={spaces}
          navigate={navigate}
        />
      )}
      {route.view === "diagrams" && <DiagramsView me={me} spaces={spaces} navigate={navigate} />}
      {route.view === "diagram" && (
        <DiagramView diagramId={route.diagramId} me={me} spaces={spaces} navigate={navigate} />
      )}
      {route.view === "board" && (
        <BoardPage
          me={me}
          spaces={spaces}
          navigate={navigate}
          onAsk={handleAskInNewChat}
          liveVersion={unread.liveVersion}
          onNotificationsRead={handleNotificationsChanged}
          widgetId={route.widgetId}
          shareId={route.shareId}
          boardId={route.boardId}
        />
      )}
      {route.view === "pages" && <PagesView navigate={navigate} />}
      {route.view === "page" && (
        <PageView
          key={`${me.principal_id}:${route.pageId}:${route.shareId ?? ""}`}
          pageId={route.pageId}
          shareId={route.shareId}
          navigate={navigate}
          onApprovalsChanged={handleInboxApprovalsChanged}
        />
      )}
      {route.view === "digest" && (
        <DigestView
          me={me}
          onAskAgent={handleAskAgent}
          onOpenWorkflows={() => navigate({ view: "workflows" })}
        />
      )}
      {route.view === "workflows" && (
        <WorkflowsView
          me={me}
          spaces={spaces}
          focusWorkflowId={route.workflowId}
          onOpenSpace={(sid) => {
            void refreshSpaces(showArchived);
            navigate({ view: "space", spaceId: sid });
          }}
        />
      )}
      {route.view === "compliance" && <ComplianceView me={me} />}
      {route.view === "preferences" && (
        <PreferencesView
          me={me}
          modelsCatalog={modelsCatalog}
          onOpenNotifications={() => navigate({ view: "notifications", tab: "settings", settings: true })}
        />
      )}
      {route.view === "admin" && hasAdminRole && (
        <AdminView
          me={me}
          spaces={spaces}
          initialTab={route.tab}
          onTabChange={(t: AdminTab) => navigate({ view: "admin", tab: t }, true, { confirmed: true })}
          onSpacesChanged={() => void refreshSpaces(showArchived)}
          onApprovalsChanged={handleInboxApprovalsChanged}
          onOpenTask={handleOpenTask}
        />
      )}
      {route.view === "admin" && !hasAdminRole && (
        <div className="page-view">
          <div className="page-inner">
            <div className="alert-box">None of your roles include anything here.</div>
          </div>
        </div>
      )}
      {route.view === "new-room" && (
        <NewRoomView
          me={me.principal_id}
          spaces={spaces}
          onCreated={(sid) => {
            void refreshSpaces(showArchived);
            navigate({ view: "space", spaceId: sid });
          }}
          onJoined={(sid) => {
            void refreshSpaces(showArchived);
            navigate({ view: "space", spaceId: sid });
          }}
        />
      )}
      {route.view === "task" && (
        <SpaceContext value={spaceContext}>
          <TaskDetailView
            taskId={route.taskId}
            onBack={(sid) => {
              const target = sid || lastSpaceIdRef.current;
              if (target) navigate({ view: "space", spaceId: target });
              else navigate({ view: "inbox" });
            }}
            onApprovalsChanged={handleInboxApprovalsChanged}
          />
        </SpaceContext>
      )}
    </Suspense>
  );
}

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

function useShellState({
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
}: UseShellStateOptions) {
  const { handleAuthExpired, handleToldRoomsChanged, handleToldPendingChanged } = spaceList;

  const [userPrefs, setUserPrefs] = useState<UserPreferences>(DEFAULT_USER_PREFERENCES);
  const [userPrefsLoaded, setUserPrefsLoaded] = useState(false);
  const prefWriteSeqRef = useRef(0);
  const [scopedPilots, setScopedPilots] = useState<string[]>([]);
  const [scopedPilotsLoaded, setScopedPilotsLoaded] = useState(false);
  const [featuresVersion, setFeaturesVersion] = useState(0);
  const { updateUserPreferences, userPrefsValue, handleFeaturesChanged } = useUserPreferenceUpdates({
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
  const { hasUnreadRooms, activeSpaceFeatures } = useActiveSpace({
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

function AppNavigation({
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

type AppMainProps = {
  route: AppRoute;
  mobileNavOpen: boolean;
  openMobileNav: () => void;
  spaces: Space[];
  me: Person;
  spaceContext: { spaceId: string; me: string };
  lastSpaceIdRef: RefObject<string | null>;
  hasAdminRole: boolean;
  navigate: (next: AppRoute, replace?: boolean, opts?: { confirmed?: boolean }) => void;
  showArchived: boolean;
  spaceList: ReturnType<typeof useSpaceList>;
  refreshSpaces: (archived?: boolean, withPending?: boolean) => Promise<Space[] | null>;
  handleOpenTask: (tid: string) => void;
  shellState: ReturnType<typeof useShellState>;
  spaceViewRef: RefObject<SpaceViewHandle | null>;
  signInCount: number;
  handleNotificationsChanged: () => void;
  workspaceActions: ReturnType<typeof useWorkspaceActions>;
};

function AppMain({
  route,
  mobileNavOpen,
  openMobileNav,
  spaces,
  me,
  spaceContext,
  lastSpaceIdRef,
  hasAdminRole,
  navigate,
  showArchived,
  spaceList,
  refreshSpaces,
  handleOpenTask,
  shellState,
  spaceViewRef,
  signInCount,
  handleNotificationsChanged,
  workspaceActions,
}: AppMainProps) {
  const { handleAuthExpired, handleSelectSpace } = spaceList;

  const { handleInboxApprovalsChanged } = workspaceActions;

  return (
    <main className="main-stage" inert={mobileNavOpen || undefined}>
      {route.view === "space" ? (
        <SpaceScreen
          route={route}
          openMobileNav={openMobileNav}
          spaces={spaces}
          me={me}
          spaceContext={spaceContext}
          navigate={navigate}
          showArchived={showArchived}
          refreshSpaces={refreshSpaces}
          spaceList={spaceList}
          handleOpenTask={handleOpenTask}
          shellState={shellState}
          spaceViewRef={spaceViewRef}
          handleInboxApprovalsChanged={handleInboxApprovalsChanged}
        />
      ) : (
        <AppScreens
          route={route}
          spaces={spaces}
          me={me}
          spaceContext={spaceContext}
          lastSpaceIdRef={lastSpaceIdRef}
          hasAdminRole={hasAdminRole}
          navigate={navigate}
          showArchived={showArchived}
          refreshSpaces={refreshSpaces}
          handleAuthExpired={handleAuthExpired}
          handleSelectSpace={handleSelectSpace}
          handleOpenTask={handleOpenTask}
          shellState={shellState}
          signInCount={signInCount}
          handleNotificationsChanged={handleNotificationsChanged}
          workspaceActions={workspaceActions}
        />
      )}
    </main>
  );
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
  const { effectiveNavWidth, mobileNavOpen, cmdOpen, setCmdOpen, openMobileNav, closeMobileNav } = navLayout;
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
  );
}
