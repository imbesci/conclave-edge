import { seesAdmin, seesPlatform, can } from "@/lib/account/access";
import type { FeatureFlagMap } from "@/lib/account/feature-flags";
import type { Space, Person } from "@/lib/api";
import { useTheme } from "@/lib/interface/theme";
import { configureToastDefaults } from "@/lib/interface/toast-config";
import { parseRoute } from "@/lib/navigation/parse-route";
import type { AppRoute } from "@/lib/navigation/route-types";
import { useState, useRef, useEffect, useMemo } from "react";
import { NAV_WIDTH_KEY } from "../app-types";
import { useNavHistory } from "./useNavHistory";
import { useNavLayout } from "./useNavLayout";

function readNavWidth(): number {
  try {
    const raw = Number(localStorage.getItem(NAV_WIDTH_KEY));
    if (Number.isFinite(raw) && raw >= 236 && raw <= 420) return raw;
  } catch {}
  return 272;
}
export function useAppState() {
  configureToastDefaults();
  const themeState = useTheme();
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
  const navHistory = useNavHistory({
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
  return {
    themeState,
    route,
    setRoute,
    routeRef,
    calculatorsEnabledRef,
    userFeatures,
    setUserFeatures,
    pagesEnabledRef,
    boardEnabledRef,
    setNavWidth,
    navLayout,
    activeSpaceId,
    lastSpaceId,
    spaces,
    setSpaces,
    activeSpace,
    me,
    setMe,
    spaceContext,
    lastSpaceIdRef,
    hasAdminRole,
    canPlat,
    mayManageKeys,
    navHistory,
    sessionRef,
    pendingApprovals,
    setPendingApprovals,
    lastToolApprovalsRef,
    lastFeatRequestsRef,
    lastCalcPromoRef,
    lastPageSharesRef,
    lastWidgetSharesRef,
  };
}
