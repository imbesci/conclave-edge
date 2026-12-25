import {
  Archive,
  ArchiveRestore,
  Bell,
  BellOff,
  Command as CommandIcon,
  Hash,
  Inbox,
  Loader2,
  Lock,
  LogOut,
  Menu,
  Moon,
  Pencil,
  Plus,
  Search,
  Settings,
  Shield,
  SlidersHorizontal,
  Sparkles,
  Sun,
  User,
  Wand2,
  X,
} from "lucide-react";
import {
  lazy,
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
  prefetchSkills,
  prefetchSpace,
  setBearerToken,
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
import { FEATURE_NAV } from "@/lib/features";
import {
  disableBrowserPush,
  dropPushOfOthers,
  formatBadgeCount,
  parseNotificationLink,
  type RoomUnread,
} from "@/lib/notifications";
import { clearDrafts } from "@/lib/drafts";
import { parseRoute, routePath, type AdminTab, type AppRoute } from "@/lib/router";
import { loadRecentSpaceIds, recordRecentSpace } from "@/lib/search";
import { SpaceContext } from "@/lib/space-context";
import { DEFAULT_USER_PREFERENCES, UserPreferencesContext } from "@/lib/preferences";
import { useTheme } from "@/lib/theme";
import { confirmDiscardUnsaved, hasAnyUnsavedChanges, ifDiscardable } from "@/lib/unsaved-guard";
import { cn } from "@/lib/utils";
import { useUnread } from "./components/notifications/useUnread";
import "./components/notifications/notifications.css";
import { SpaceView, type SpaceViewHandle } from "./components/space/SpaceView";
import { closeEvidencePanel, EvidenceProvider } from "./components/viewers/EvidenceViewer";
import { CommandPalette } from "./components/ui/CommandPalette";
import { Avatar, Button } from "./components/ui/primitives";
import { SignIn } from "./components/views/SignIn";

const AdminView = lazy(() =>
  import("./components/admin/AdminView").then((m) => ({ default: m.AdminView })),
);
const ComplianceView = lazy(() =>
  import("./components/views/ComplianceView").then((m) => ({ default: m.ComplianceView })),
);
const InboxView = lazy(() =>
  import("./components/views/InboxView").then((m) => ({ default: m.InboxView })),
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

const GridsView = lazy(() =>
  import("./components/grids/GridsView").then((m) => ({ default: m.GridsView })),
);
const GridView = lazy(() =>
  import("./components/grids/GridView").then((m) => ({ default: m.GridView })),
);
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
const SearchView = lazy(() =>
  import("./components/search/SearchView").then((m) => ({ default: m.SearchView })),
);

const NAV_WIDTH_KEY = "conclave.navWidth";

function readNavWidth(): number {
  try {
    const raw = Number(localStorage.getItem(NAV_WIDTH_KEY));
    if (Number.isFinite(raw) && raw >= 190 && raw <= 420) return raw;
  } catch {
    /* ignore */
  }
  return 244;
}

function RoomBadges({
  room,
  cap,
  personal = false,
}: {
  room?: RoomUnread;
  cap: number;
  personal?: boolean;
}) {
  if (!room) return null;
  const showUnread = !room.muted && room.unread > 0;
  const showDot = !room.muted && ((personal && showUnread) || (!showUnread && room.marked_unread));
  const showMentions = room.mentions > 0;
  if (!room.muted && !showUnread && !showDot && !showMentions) return null;
  return (
    <span className="ri-badges">
      {room.muted && <BellOff size={11} className="text-muted-foreground shrink-0" aria-label="Muted" />}
      {showMentions && (
        <span className="ri-badge mention" aria-label={`${room.mentions} unread mentions`}>
          @{formatBadgeCount(room.mentions, cap)}
        </span>
      )}
      {showDot && <span className="unread-dot" aria-label="Unread update" />}
      {showUnread && (
        <span className="ri-badge" aria-label={`${room.unread} unread messages`}>
          {formatBadgeCount(room.unread, cap)}
        </span>
      )}
    </span>
  );
}

export function App() {
  const {
    isDark,
    toggle: toggleTheme,
    applyFromServer: applyThemeFromServer,
    setPersistHandler: setThemePersistHandler,
  } = useTheme();
  const spaceViewRef = useRef<SpaceViewHandle>(null);
  const navRef = useRef<HTMLElement>(null);
  const lastSpaceIdRef = useRef<string | null>(null);
  const lastWinWidthRef = useRef<number>(window.innerWidth);
  const hoverTimerRef = useRef<number | undefined>(undefined);

  const [authMode, setAuthMode] = useState<"dev" | "alb" | "entra">("dev");
  const [authChecked, setAuthChecked] = useState(false);
  /** How people sign in here isn't known, because asking failed. Never guess it. */
  const [unreachable, setUnreachable] = useState(false);
  const [signInCount, setSignInCount] = useState(0);
  /** Goes up when the person may change. An answer asked for before that is thrown away. */
  const sessionRef = useRef(0);
  const [me, setMe] = useState<Person | null>(null);
  const [authError, setAuthError] = useState<string | undefined>(undefined);
  const [reauthOverlay, setReauthOverlay] = useState(false);

  const [route, setRoute] = useState<AppRoute>(() =>
    parseRoute(window.location.pathname, window.location.search, window.location.hash),
  );
  const routeRef = useRef<AppRoute>(route);
  routeRef.current = route;
  const historyIdxRef = useRef<number>(
    typeof (window.history.state as any)?.__conclaveIdx === "number"
      ? (window.history.state as any).__conclaveIdx
      : 0,
  );
  const revertingPopRef = useRef(false);
  const allowPopRef = useRef(false);
  const [spaces, setSpaces] = useState<Space[]>([]);
  const [recentSpaceIds, setRecentSpaceIds] = useState<string[]>([]);
  const [searchDraft, setSearchDraft] = useState({ q: "", opened: 0 });
  const [pendingPrompt, setPendingPrompt] = useState<{ id: number; text: string } | null>(null);
  const [modelsCatalog, setModelsCatalog] = useState<ModelsCatalog | undefined>(undefined);
  const [userPrefs, setUserPrefs] = useState<UserPreferences>(DEFAULT_USER_PREFERENCES);
  const [userPrefsLoaded, setUserPrefsLoaded] = useState(false);
  const prefWriteSeqRef = useRef(0);
  const [pendingApprovals, setPendingApprovals] = useState(0);
  const [showArchived, setShowArchived] = useState(false);
  const [navFilter, setNavFilter] = useState("");

  // Resizable sidebar & overlays
  const [navWidth, setNavWidth] = useState<number>(readNavWidth);
  const [navResizing, setNavResizing] = useState(false);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [cmdOpen, setCmdOpen] = useState(false);

  // Inline rename in sidebar
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameText, setRenameText] = useState("");

  const activeSpaceId = route.view === "space" ? route.spaceId : null;
  const activeSpace = useMemo(
    () => (activeSpaceId ? spaces.find((s) => s.space_id === activeSpaceId) ?? null : null),
    [activeSpaceId, spaces],
  );
  const myId = me?.principal_id ?? "";
  const spaceContext = useMemo(() => ({ spaceId: activeSpaceId ?? "", me: myId }), [activeSpaceId, myId]);
  if (activeSpaceId) lastSpaceIdRef.current = activeSpaceId;

  const hasAdminRole = useMemo(() => {
    if (!me) return false;
    return Boolean(
      me.is_compliance ||
        (me.roles ?? []).some((r) =>
          ["platform_admin", "division_admin", "compliance_admin"].includes(r.role),
        ),
    );
  }, [me]);

  const isPlatform = useMemo(
    () => Boolean(me?.roles?.some((r) => r.role === "platform_admin")),
    [me],
  );
  const canPlat = useMemo(
    () =>
      Boolean(
        isPlatform ||
          me?.is_compliance ||
          me?.roles?.some((r) => r.role === "compliance_admin"),
      ),
    [me, isPlatform],
  );

  const navigate = useCallback(
    (next: AppRoute, replace = false, opts?: { confirmed?: boolean }) => {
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
    },
    [],
  );
  const navigateRef = useRef(navigate);

  useEffect(() => {
    // Stamp initial history entry so Back/Forward can revert to the exact entry if the user stays.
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
        // The browser has already moved. Go back to the open document while asking, then repeat the move if they agree.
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
        if (w > 740) setMobileNavOpen(false);
      }
    };
    window.addEventListener("popstate", onPop);
    window.addEventListener("resize", onResize);
    return () => {
      window.removeEventListener("popstate", onPop);
      window.removeEventListener("resize", onResize);
    };
  }, []);

  // Handle in-app navigation messages from the push service worker (routes through the same unsaved guard).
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
        const firstBtn = navRef.current?.querySelector<HTMLElement>("button, input");
        firstBtn?.focus();
      }, 0);
    }
  }, [mobileNavOpen]);

  const refreshSpaces = useCallback(
    async (archived = showArchived) => {
      const session = sessionRef.current;
      try {
        const [spList, apprList] = await Promise.all([
          api.spaces(archived),
          api.approvals().catch(() => null),
        ]);
        if (sessionRef.current !== session) return null;
        // The same list again must not redraw the whole app every few seconds.
        setSpaces((prev) => (JSON.stringify(prev) === JSON.stringify(spList) ? prev : spList));
        // A failed load says nothing about how many are waiting: keep the last count.
        if (apprList) setPendingApprovals(apprList.filter((a) => a.status === "pending").length);
        return spList;
      } catch (err: any) {
        if (sessionRef.current === session && err?.status === 401) {
          setReauthOverlay(true);
        }
        return null;
      }
    },
    [showArchived],
  );

  const handleAuthExpired = useCallback(() => {
    setReauthOverlay(true);
  }, []);

  const handleRoomsChanged = useCallback(() => {
    void refreshSpaces(showArchived);
  }, [refreshSpaces, showArchived]);

  const handleSelectSpace = useCallback(
    (sid: string) => navigate({ view: "space", spaceId: sid }),
    [navigate],
  );
  const handleOpenTask = useCallback(
    (tid: string) => navigate({ view: "task", taskId: tid }),
    [navigate],
  );
  const handleOpenInbox = useCallback(() => navigate({ view: "inbox" }), [navigate]);
  const handleOpenSkills = useCallback(() => navigate({ view: "skills" }), [navigate]);
  const handleOpenCompliance = useCallback(() => navigate({ view: "compliance" }), [navigate]);
  const handleOpenAdmin = useCallback(() => navigate({ view: "admin", tab: "approvals" }), [navigate]);
  const handleOpenPreferences = useCallback(() => navigate({ view: "preferences" }), [navigate]);
  const handleOpenNewRoom = useCallback(() => navigate({ view: "new-room" }), [navigate]);

  const updateUserPreferences = useCallback(
    async (patch: UserPreferencesPatch): Promise<UserPreferences | null> => {
      const session = sessionRef.current;
      const writeSeq = ++prefWriteSeqRef.current;
      // Optimistically reflect edits immediately.
      setUserPrefs((prev) => ({
        ...prev,
        ...patch,
        extras: patch.extras ? { ...prev.extras, ...patch.extras } : prev.extras,
      }));
      try {
        const saved = await api.updatePreferences(patch);
        // Only apply the server snapshot if no newer write has started since (F15).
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

  // Sync density attribute on <html> cleanly whenever userPrefs.density changes.
  useEffect(() => {
    if (typeof document === "undefined") return;
    if (userPrefs.density === "compact") {
      document.documentElement.dataset.density = "compact";
    } else {
      delete document.documentElement.dataset.density;
    }
  }, [userPrefs.density]);

  // Persist theme toggles to the server whenever a user is signed in.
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

  const unread = useUnread({
    me,
    reauthOverlay,
    onAuthExpired: handleAuthExpired,
    onRoomsChanged: handleRoomsChanged,
    navigate,
  });

  /** Nothing of the previous person stays behind in this tab. */
  const forgetPerson = useCallback(() => {
    sessionRef.current += 1;
    clearClientCaches();
    clearDrafts();
    setSpaces([]);
    setPendingApprovals(0);
    setModelsCatalog(undefined);
    setUserPrefs(DEFAULT_USER_PREFERENCES);
    setUserPrefsLoaded(false);
    setSearchDraft({ q: "", opened: 0 });
    setPendingPrompt(null);
    setNavFilter("");
    setShowArchived(false);
    setRecentSpaceIds([]);
    setRenamingId(null);
    setCmdOpen(false);
    lastSpaceIdRef.current = null;
  }, []);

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
        // A picked name only means something in local development.
        if (cfg.mode !== "dev" && signedInAs()) signInAs(null);

        // In dev/entra mode, if no credential is stored yet and not ALB, show SignIn immediately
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
          // B1 invariant: wipe ALL previous-user state on principal switch
          forgetPerson();
          session = sessionRef.current;
        }

        setCacheOwner(person.principal_id);
        void dropPushOfOthers(person.principal_id);
        setMe(person);
        setAuthError(undefined);
        setReauthOverlay(false);
        setAuthChecked(true);
        setRecentSpaceIds(loadRecentSpaceIds(person.principal_id));

        const [spList, models, prefs] = await Promise.all([
          api.spaces(showArchived),
          api.models(true).catch(() => undefined),
          api.preferences().catch(() => null),
        ]);
        if (!current()) return;
        setSpaces(spList);
        setModelsCatalog(models);
        if (prefs) {
          setUserPrefs(prefs);
          setUserPrefsLoaded(true);
          // F12: Preserve an existing browser dark/system preference on first sign-in (before any server row exists)
          // and migrate it up to Postgres rather than resetting the user back to light mode.
          let localTheme: ThemePreference | null = null;
          if (!prefs.updated_at && !switchedPrincipal) {
            try {
              const raw = localStorage.getItem("conclave-theme");
              if (raw === "dark" || raw === "system") localTheme = raw;
            } catch {
              /* ignore */
            }
          }
          if (localTheme) {
            applyThemeFromServer(localTheme);
            void updateUserPreferences({ theme: localTheme }).catch(() => undefined);
          } else {
            applyThemeFromServer(prefs.theme);
          }
        } else {
          setUserPrefs({ ...DEFAULT_USER_PREFERENCES, principal_id: person.principal_id });
          setUserPrefsLoaded(true);
        }
        void api
          .approvals()
          .then((a) => {
            if (current()) setPendingApprovals(a.filter((x) => x.status === "pending").length);
          })
          .catch(() => undefined);

        if (isReauthAttempt && !switchedPrincipal) {
          // Same user signed back in: preserve mounted space + Office editor and reconnect live WS!
          spaceViewRef.current?.reconnectLive();
          unread.reconnectLive();
          setSignInCount((n) => n + 1);
          return;
        }

        // Route resolution on fresh load or principal switch
        const curRoute = switchedPrincipal
          ? { view: "root" as const }
          : parseRoute(window.location.pathname, window.location.search, window.location.hash);
        if (curRoute.view === "root") {
          const firstPersonal = spList.find((s) => s.member && s.kind === "personal" && !s.archived_at);
          const firstAny = firstPersonal ?? spList.find((s) => s.member && !s.archived_at);
          if (firstAny) {
            const nextRoute: AppRoute = { view: "space", spaceId: firstAny.space_id };
            routeRef.current = nextRoute;
            setRoute(nextRoute);
            window.history.replaceState(
              { __conclaveIdx: historyIdxRef.current },
              "",
              routePath(nextRoute),
            );
          } else {
            routeRef.current = { view: "inbox" };
            setRoute({ view: "inbox" });
          }
        } else {
          routeRef.current = curRoute;
          setRoute(curRoute);
        }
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
    [me?.principal_id, showArchived, forgetPerson],
  );

  // Initial auth bootstrap
  useEffect(() => {
    void bootstrapSession(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Re-fetch spaces when showArchived toggles
  useEffect(() => {
    if (me) void refreshSpaces(showArchived);
  }, [me, showArchived, refreshSpaces]);

  // 5-second background polling
  useEffect(() => {
    if (!me || reauthOverlay) return;
    const timer = window.setInterval(() => {
      void refreshSpaces(showArchived);
    }, 5000);
    return () => window.clearInterval(timer);
  }, [me, reauthOverlay, showArchived, refreshSpaces]);

  useEffect(() => {
    if (!me || !activeSpaceId) return;
    setRecentSpaceIds(recordRecentSpace(me.principal_id, activeSpaceId));
  }, [me, activeSpaceId]);

  const handleNotificationsChanged = useCallback(() => {
    void unread.refreshUnread();
  }, [unread.refreshUnread]);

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

  const handleRenameSession = async (sp: Space) => {
    const trimmed = renameText.trim();
    setRenamingId(null);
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
      !(await confirmDialog({ title: `Archive “${sp.name}”?`, body: "You can restore it later from Archived sessions.", confirm: "Archive" }))
    ) {
      return;
    }
    try {
      await api.updateSpace(sp.space_id, { archived });
      const list = await refreshSpaces(showArchived);
      toast.success(archived ? "Session archived" : "Session restored");
      if (archived && activeSpaceId === sp.space_id && list) {
        const next = list.find(
          (s) => s.member && !s.archived_at && s.space_id !== sp.space_id,
        );
        if (next) navigate({ view: "space", spaceId: next.space_id });
        else navigate({ view: "inbox" });
      }
    } catch (err) {
      toast.error((err as Error).message || "Could not update session");
    }
  };

  const handleSignOut = async () => {
    if (!(await confirmDiscardUnsaved())) return;
    closeEvidencePanel({ force: true });
    // While still signed in: the next person at this browser must not see this person's notifications.
    await Promise.race([
      disableBrowserPush().catch(() => undefined),
      new Promise((done) => window.setTimeout(done, 2000)),
    ]);
    signInAs(null);
    setBearerToken(null);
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
    const startW = navWidth;
    setNavResizing(true);
    const onMove = (ev: PointerEvent) => {
      const clamped = Math.max(190, Math.min(420, Math.round(startW + (ev.clientX - startX))));
      setNavWidth(clamped);
      try {
        localStorage.setItem(NAV_WIDTH_KEY, String(clamped));
      } catch {
        /* ignore */
      }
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
  const cancelHoverPrefetch = () => window.clearTimeout(hoverTimerRef.current);

  const filterLower = navFilter.trim().toLowerCase();
  const matchesFilter = (s: Space) =>
    !filterLower || s.name.toLowerCase().includes(filterLower);

  const personalIdle = useMemo(
    () =>
      spaces.filter(
        (s) =>
          s.member &&
          s.kind === "personal" &&
          !s.archived_at &&
          s.activity_state !== "working" &&
          s.activity_state !== "needs_input" &&
          matchesFilter(s),
      ),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [spaces, filterLower],
  );

  const personalWorking = useMemo(
    () =>
      spaces.filter(
        (s) =>
          s.member &&
          s.kind === "personal" &&
          !s.archived_at &&
          (s.activity_state === "working" || s.activity_state === "needs_input") &&
          matchesFilter(s),
      ),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [spaces, filterLower],
  );

  const personalArchived = useMemo(
    () =>
      spaces.filter(
        (s) => s.member && s.kind === "personal" && Boolean(s.archived_at) && matchesFilter(s),
      ),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [spaces, filterLower],
  );

  const privateSpaces = useMemo(
    () =>
      spaces.filter(
        (s) => s.member && s.kind === "private" && !s.archived_at && matchesFilter(s),
      ),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [spaces, filterLower],
  );

  const divisionSpaces = useMemo(
    () =>
      spaces.filter(
        (s) => s.member && s.kind === "division" && !s.archived_at && matchesFilter(s),
      ),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [spaces, filterLower],
  );

  const roomState = (s: Space) => unread.unreadBySpace[s.space_id];
  const hasUnreadRoom = (s: Space) => {
    const r = roomState(s);
    if (!r) return false;
    return r.mentions > 0 || (!r.muted && (r.unread > 0 || r.marked_unread));
  };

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

  if (!me) {
    return (
      <>
        <SignIn
          authMode={authMode}
          error={authError}
          onSignedIn={() => void bootstrapSession(false)}
        />
        <Toaster theme={isDark ? "dark" : "light"} position="top-right" richColors />
      </>
    );
  }

  return (
    <UserPreferencesContext value={userPrefsValue}>
    <EvidenceProvider key={me.principal_id} me={me.principal_id} routeKey={routePath(route)} escapeDisabled={cmdOpen}>
    <div className="app">
      {/* Mobile top bar */}
      <div className="mobile-bar">
        <Button
          size="icon"
          variant="ghost"
          className="mobile-menu-btn"
          aria-label="Open navigation"
          onClick={() => setMobileNavOpen(true)}
        >
          <Menu size={17} />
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
              <span
                className="ri-badge mention"
                style={{ position: "absolute", top: 1, right: 1, fontSize: 9, padding: "0 4px", minWidth: 15 }}
              >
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

      {mobileNavOpen && (
        <div
          className="mobile-nav-scrim"
          aria-hidden="true"
          onClick={() => setMobileNavOpen(false)}
        />
      )}

      {/* Left Sidebar */}
      <nav
        ref={navRef}
        role={mobileNavOpen ? "dialog" : undefined}
        aria-modal={mobileNavOpen ? true : undefined}
        className={cn(
          "nav",
          navResizing && "sidebar-resizing",
          mobileNavOpen && "mobile-open",
        )}
        style={{ "--nav-w": `${navWidth}px` } as React.CSSProperties}
        aria-label="Workspace navigation"
      >
        <div
          className="nav-resizer"
          role="separator"
          aria-orientation="vertical"
          aria-label="Resize navigation sidebar"
          onPointerDown={startNavResize}
        />

        {/* Brand & Command Palette trigger */}
        <div className="nav-brand-row">
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <span className="brand-mark sm">
              <Sparkles size={13} />
            </span>
            <strong style={{ fontSize: 14.5, letterSpacing: "-0.02em" }}>Conclave</strong>
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: 4 }}>
            <button
              type="button"
              className="cmd-trigger-btn"
              title="Command palette (⌘K)"
              aria-label="Open command palette"
              onClick={() => setCmdOpen(true)}
            >
              <CommandIcon size={11} />K
            </button>
            {mobileNavOpen && (
              <Button
                size="icon"
                variant="ghost"
                aria-label="Close navigation"
                onClick={() => setMobileNavOpen(false)}
              >
                <X size={15} />
              </Button>
            )}
          </div>
        </div>

        {/* Visible Search everything button (⌘K) */}
        <button
          type="button"
          className="nav-search-trigger"
          data-testid="sidebar-search-btn"
          aria-label="Search everything"
          onClick={() => setCmdOpen(true)}
        >
          <Search size={13} className="shrink-0" />
          <span className="nav-search-trigger-label">Search…</span>
          <kbd className="nav-search-trigger-kbd">⌘K</kbd>
        </button>

        {/* Quick sidebar filter */}
        <div className="nav-search">
          <Search size={12} className="nav-search-icon" />
          <input
            value={navFilter}
            onChange={(e) => setNavFilter(e.target.value)}
            placeholder="Filter spaces…"
            aria-label="Filter spaces"
          />
          {navFilter && (
            <button
              type="button"
              className="nav-search-clear"
              aria-label="Clear filter"
              onClick={() => setNavFilter("")}
            >
              <X size={11} />
            </button>
          )}
        </div>

        {/* Top-level views */}
        <div className="nav-group">
          <button
            type="button"
            className={cn("ri", route.view === "inbox" && "on")}
            aria-current={route.view === "inbox" ? "page" : undefined}
            onMouseEnter={() => scheduleHoverPrefetch(prefetchInbox)}
            onMouseLeave={cancelHoverPrefetch}
            onClick={() => navigate({ view: "inbox" })}
          >
            <Inbox size={14} />
            <span className="ri-lbl">Inbox</span>
            {pendingApprovals > 0 && (
              <span className="ri-badge warn">{pendingApprovals}</span>
            )}
          </button>

          <button
            type="button"
            className={cn("ri", route.view === "skills" && "on")}
            aria-current={route.view === "skills" ? "page" : undefined}
            onMouseEnter={() => scheduleHoverPrefetch(prefetchSkills)}
            onMouseLeave={cancelHoverPrefetch}
            onClick={() => navigate({ view: "skills" })}
          >
            <Wand2 size={14} />
            <span className="ri-lbl">Skills</span>
          </button>

          {FEATURE_NAV.filter((f) => f.ready).map((f) => (
            <button
              key={f.label}
              type="button"
              className={cn("ri", f.views.includes(route.view) && "on")}
              aria-current={f.views.includes(route.view) ? "page" : undefined}
              onClick={() => navigate(f.route)}
            >
              <f.icon size={14} />
              <span className="ri-lbl">{f.label}</span>
              {f.route.view === "notifications" && unread.notificationCount > 0 && (
                <span className="ri-badge mention">
                  {formatBadgeCount(unread.notificationCount, unread.cap)}
                </span>
              )}
            </button>
          ))}

          <button
            type="button"
            className={cn("ri", route.view === "compliance" && "on")}
            aria-current={route.view === "compliance" ? "page" : undefined}
            onMouseEnter={() => scheduleHoverPrefetch(prefetchCompliance)}
            onMouseLeave={cancelHoverPrefetch}
            onClick={() => navigate({ view: "compliance" })}
          >
            <Shield size={14} />
            <span className="ri-lbl">Compliance</span>
          </button>

          {hasAdminRole && (
            <button
              type="button"
              className={cn("ri", route.view === "admin" && "on")}
              aria-current={route.view === "admin" ? "page" : undefined}
              onMouseEnter={() => scheduleHoverPrefetch(() => prefetchAdmin(canPlat, isPlatform))}
              onMouseLeave={cancelHoverPrefetch}
              onClick={() => navigate({ view: "admin", tab: "approvals" })}
            >
              <SlidersHorizontal size={14} />
              <span className="ri-lbl">Admin config</span>
            </button>
          )}
        </div>

        {/* Personal Agent Sessions (Idle above Working) */}
        <div className="nav-sec-head sec">
          <span>Personal</span>
          <button
            type="button"
            className="nav-sec-add"
            title="New personal session"
            aria-label="New personal session"
            onClick={() => void handleNewPersonalSession()}
          >
            <Plus size={13} />
          </button>
        </div>

        <div className="nav-group">
          {personalIdle.length > 0 && (
            <div className="nav-subsec">Idle ({personalIdle.length})</div>
          )}
          {personalIdle.map((s) => {
            const active = activeSpaceId === s.space_id;
            const rs = roomState(s);
            const isRenaming = renamingId === s.space_id;
            return (
              <div
                key={s.space_id}
                className={cn("session-item", active && "is-active")}
                onMouseEnter={() => scheduleHoverPrefetch(() => prefetchSpace(s.space_id))}
                onMouseLeave={cancelHoverPrefetch}
              >
                {isRenaming ? (
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      void handleRenameSession(s);
                    }}
                    style={{ flex: 1, display: "flex", padding: "2px 4px" }}
                  >
                    <input
                      autoFocus
                      value={renameText}
                      onChange={(e) => setRenameText(e.target.value)}
                      onBlur={() => void handleRenameSession(s)}
                      style={{
                        width: "100%",
                        height: 24,
                        borderRadius: 5,
                        border: "1px solid var(--ring)",
                        background: "var(--card)",
                        color: "var(--text)",
                        padding: "0 6px",
                        fontSize: 12.5,
                      }}
                    />
                  </form>
                ) : (
                  <>
                    <button
                      type="button"
                      className={cn(
                        "ri",
                        active && "on",
                        !active && hasUnreadRoom(s) && "is-unread",
                        rs?.muted && "is-muted",
                      )}
                      aria-current={active ? "page" : undefined}
                      style={{ flex: 1, minWidth: 0 }}
                      onClick={() => navigate({ view: "space", spaceId: s.space_id })}
                    >
                      <User size={13} className="shrink-0" />
                      <span className="ri-lbl">{s.name}</span>
                      {!active && <RoomBadges room={rs} cap={unread.cap} personal />}
                    </button>
                    <div className="session-hover-acts">
                      <button
                        type="button"
                        className="icon-tiny"
                        title="Rename"
                        aria-label={`Rename ${s.name}`}
                        onClick={() => {
                          setRenamingId(s.space_id);
                          setRenameText(s.name);
                        }}
                      >
                        <Pencil size={11} />
                      </button>
                      <button
                        type="button"
                        className="icon-tiny"
                        title="Archive session"
                        aria-label="Archive session"
                        onClick={() => void handleArchiveSession(s, true)}
                      >
                        <Archive size={11} />
                      </button>
                    </div>
                  </>
                )}
              </div>
            );
          })}

          {personalWorking.length > 0 && (
            <div className="nav-subsec">Working ({personalWorking.length})</div>
          )}
          {personalWorking.map((s) => {
            const active = activeSpaceId === s.space_id;
            return (
              <div
                key={s.space_id}
                className={cn("session-item", active && "is-active")}
                onMouseEnter={() => scheduleHoverPrefetch(() => prefetchSpace(s.space_id))}
                onMouseLeave={cancelHoverPrefetch}
              >
                <button
                  type="button"
                  className={cn("ri", active && "on")}
                  aria-current={active ? "page" : undefined}
                  style={{ flex: 1, minWidth: 0 }}
                  onClick={() => navigate({ view: "space", spaceId: s.space_id })}
                >
                  <Loader2 size={13} className="animate-spin text-blue-500 shrink-0" />
                  <span className="ri-lbl">{s.name}</span>
                  {s.activity_state === "needs_input" && (
                    <span className="ri-badge warn">!</span>
                  )}
                </button>
                <div className="session-hover-acts">
                  <button
                    type="button"
                    className="icon-tiny"
                    title="Archive session"
                    aria-label="Archive session"
                    onClick={() => void handleArchiveSession(s, true)}
                  >
                    <Archive size={11} />
                  </button>
                </div>
              </div>
            );
          })}

          <button
            type="button"
            className="link-btn"
            style={{ padding: "4px 8px", fontSize: 11.5, textAlign: "left" }}
            onClick={() => setShowArchived((v) => !v)}
          >
            {showArchived ? "Hide archived sessions" : "Archived sessions"}
          </button>

          {showArchived &&
            personalArchived.map((s) => (
              <div key={s.space_id} className="session-item is-archived">
                <button
                  type="button"
                  className={cn("ri", activeSpaceId === s.space_id && "on")}
                  aria-current={activeSpaceId === s.space_id ? "page" : undefined}
                  style={{ flex: 1, minWidth: 0 }}
                  onClick={() => navigate({ view: "space", spaceId: s.space_id })}
                >
                  <Archive size={12} className="shrink-0" />
                  <span className="ri-lbl">{s.name}</span>
                </button>
                <button
                  type="button"
                  className="link-btn"
                  style={{ fontSize: 11, padding: "2px 6px" }}
                  title="Restore session"
                  onClick={() => void handleArchiveSession(s, false)}
                >
                  <ArchiveRestore size={11} style={{ marginRight: 2 }} />
                  Restore
                </button>
              </div>
            ))}
        </div>

        {/* Shared Private Spaces */}
        <div className="nav-sec-head sec">
          <span>Spaces</span>
          <button
            type="button"
            className="nav-sec-add"
            title="Start a shared space"
            aria-label="Start a shared space"
            onClick={() => navigate({ view: "new-room" })}
          >
            <Plus size={13} />
          </button>
        </div>

        <div className="nav-group">
          {privateSpaces.map((s) => {
            const active = activeSpaceId === s.space_id;
            const rs = roomState(s);
            return (
              <button
                key={s.space_id}
                type="button"
                className={cn(
                  "ri",
                  active && "on",
                  !active && hasUnreadRoom(s) && "is-unread",
                  rs?.muted && "is-muted",
                )}
                aria-current={active ? "page" : undefined}
                onMouseEnter={() => scheduleHoverPrefetch(() => prefetchSpace(s.space_id))}
                onMouseLeave={cancelHoverPrefetch}
                onClick={() => navigate({ view: "space", spaceId: s.space_id })}
              >
                <Lock size={13} className="shrink-0" />
                <span className="ri-lbl">{s.name}</span>
                {s.activity_state === "working" && (
                  <Loader2 size={11} className="animate-spin text-blue-500 shrink-0" />
                )}
                <RoomBadges room={rs} cap={unread.cap} />
              </button>
            );
          })}
          {privateSpaces.length === 0 && (
            <div className="lbl" style={{ padding: "3px 8px" }}>
              No shared rooms yet
            </div>
          )}
        </div>

        {/* Division Spaces */}
        {divisionSpaces.length > 0 && (
          <>
            <div className="nav-sec-head">
              <span>Division spaces</span>
            </div>
            <div className="nav-group">
              {divisionSpaces.map((s) => {
                const active = activeSpaceId === s.space_id;
                const rs = roomState(s);
                return (
                  <button
                    key={s.space_id}
                    type="button"
                    className={cn(
                      "ri",
                      active && "on",
                      !active && hasUnreadRoom(s) && "is-unread",
                      rs?.muted && "is-muted",
                    )}
                    aria-current={active ? "page" : undefined}
                    onMouseEnter={() => scheduleHoverPrefetch(() => prefetchSpace(s.space_id))}
                    onMouseLeave={cancelHoverPrefetch}
                    onClick={() => navigate({ view: "space", spaceId: s.space_id })}
                  >
                    <Hash size={13} className="shrink-0" />
                    <span className="ri-lbl">{s.name}</span>
                    <RoomBadges room={rs} cap={unread.cap} />
                  </button>
                );
              })}
            </div>
          </>
        )}

        {/* User Footer */}
        <div className="me">
          <Avatar pid={me.principal_id} name={me.display_name} />
          <div style={{ minWidth: 0, flex: 1 }}>
            <div className="truncate" style={{ fontSize: 12.5, fontWeight: 600 }}>
              {me.display_name}
            </div>
            <div className="lbl truncate">{me.principal_id}</div>
          </div>
          <button
            type="button"
            className="icon-tiny"
            title={isDark ? "Switch to light mode" : "Switch to dark mode"}
            aria-label="Toggle theme"
            onClick={toggleTheme}
          >
            {isDark ? <Sun size={13} /> : <Moon size={13} />}
          </button>
          <button
            type="button"
            className={cn("icon-tiny", route.view === "preferences" && "is-active")}
            title="Preferences"
            aria-label="Preferences"
            aria-current={route.view === "preferences" ? "page" : undefined}
            onClick={handleOpenPreferences}
          >
            <Settings size={13} />
          </button>
          <button
            type="button"
            className="link-btn"
            style={{ fontSize: 11.5, display: "inline-flex", alignItems: "center", gap: 3 }}
            title="Switch user / Sign out"
            aria-label="Sign out"
            onClick={() => void handleSignOut()}
          >
            <LogOut size={12} />
            Switch
          </button>
        </div>
      </nav>

      {/* Main Content Stage */}
      <main className="main-stage">
        {route.view === "space" ? (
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
              onMarkRoomRead={unread.markRoomRead}
              onMarkRoomUnread={unread.markRoomUnread}
              onToggleRoomMute={unread.toggleRoomMute}
              onMarkThreadRead={unread.markThreadRead}
              onRefreshSpaces={handleRoomsChanged}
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
                const fallback = spaces.find(
                  (s) => s.member && !s.archived_at && s.space_id !== route.spaceId,
                );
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
                  const stillMember = list.some(
                    (s) => s.space_id === missingId && s.member,
                  );
                  if (stillMember) return;
                  const fallback = list.find(
                    (s) => s.member && !s.archived_at && s.space_id !== missingId,
                  );
                  if (fallback) navigate({ view: "space", spaceId: fallback.space_id }, true);
                  else navigate({ view: "inbox" }, true);
                });
              }}
            />
          </SpaceContext>
        ) : (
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
              <InboxView
                focusApprovalId={route.approvalId}
                onOpenSpace={handleSelectSpace}
                onOpenTask={handleOpenTask}
                onApprovalsChanged={handleInboxApprovalsChanged}
                onNotificationsChanged={handleNotificationsChanged}
              />
            )}
            {route.view === "search" && (
              <SearchView
                key={JSON.stringify([
                  me.principal_id,
                  searchDraft.opened,
                  route.initialQuery,
                  route.initialPersonId,
                  route.initialSpaceId,
                ])}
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
            )}
            {route.view === "skills" && (
              <SkillsView
                me={me}
                spaces={spaces}
                focusSkillId={route.skillId}
                onOpenSpace={(sid) => navigate({ view: "space", spaceId: sid })}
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
              <MonitorsView monitorId={route.monitorId} me={me} spaces={spaces} navigate={navigate} />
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
            {route.view === "scenarios" && (
              <ScenariosView me={me} spaces={spaces} navigate={navigate} />
            )}
            {route.view === "scenario" && (
              <ScenarioView scenarioId={route.scenarioId} me={me} spaces={spaces} navigate={navigate} />
            )}
            {route.view === "digest" && (
              <DigestView
                me={me}
                onAskAgent={handleAskAgent}
                onOpenWorkflows={() => navigate({ view: "workflows" })}
              />
            )}
            {route.view === "workflows" && <WorkflowsView me={me} spaces={spaces} />}
            {route.view === "compliance" && <ComplianceView me={me} />}
            {route.view === "preferences" && (
              <PreferencesView
                me={me}
                modelsCatalog={modelsCatalog}
                onOpenNotifications={() =>
                  navigate({ view: "notifications", tab: "settings", settings: true })
                }
              />
            )}
            {route.view === "admin" && hasAdminRole && (
              <AdminView
                me={me}
                spaces={spaces}
                initialTab={route.tab}
                onTabChange={(t: AdminTab) =>
                  navigate({ view: "admin", tab: t }, true)
                }
                onSpacesChanged={() => void refreshSpaces(showArchived)}
              />
            )}
            {route.view === "admin" && !hasAdminRole && (
              <div className="page-view">
                <div className="page-inner">
                  <div className="alert-box">
                    You do not have an admin role in Conclave.
                  </div>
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
              <TaskDetailView
                taskId={route.taskId}
                onBack={(sid) => {
                  const target = sid || lastSpaceIdRef.current;
                  if (target) navigate({ view: "space", spaceId: target });
                  else navigate({ view: "inbox" });
                }}
              />
            )}
          </Suspense>
        )}
      </main>

      {/* Global ⌘K Command Palette */}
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

      {/* In-place Re-Authentication Overlay (preserves workspace drafts & Office edits!) */}
      {reauthOverlay && (
        <div
          className="overlay"
          style={{ zIndex: 120 }}
          role="dialog"
          aria-modal="true"
          aria-label="Session expired — sign in again"
        >
          <SignIn
            authMode={authMode}
            error={authError}
            isReauth
            onSignedIn={() => void bootstrapSession(true)}
          />
        </div>
      )}

      <Toaster theme={isDark ? "dark" : "light"} position="top-right" richColors />
    </div>
    </EvidenceProvider>
    </UserPreferencesContext>
  );
}
