import { closeEvidencePanel } from "@/components/viewers/evidence/evidence-viewer-helpers";
import { parseNotificationLink } from "@/lib/notifications/notifications-api";
import { routePath } from "@/lib/navigation/route-path";
import { parseRoute } from "@/lib/navigation/parse-route";
import { type AppRoute } from "@/lib/navigation/route-types";
import { ifDiscardable, hasAnyUnsavedChanges } from "@/lib/interface/unsaved-guard";
import { type RefObject, type Dispatch, type SetStateAction, useCallback, useRef, useEffect } from "react";
import { useNavLayout } from "./useNavLayout";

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
type UseHistorySyncOptions = {
  lastWinWidthRef: RefObject<number>;
  setRoute: Dispatch<SetStateAction<AppRoute>>;
  routeRef: RefObject<AppRoute>;
  historyIdxRef: RefObject<number>;
  revertingPopRef: RefObject<boolean>;
  allowPopRef: RefObject<boolean>;
  setViewportWidth: Dispatch<SetStateAction<number>>;
  setMobileNavOpen: Dispatch<SetStateAction<boolean>>;
  navigate: (next: AppRoute, replace?: boolean, opts?: { confirmed?: boolean }) => void;
  navigateRef: RefObject<(next: AppRoute, replace?: boolean, opts?: { confirmed?: boolean }) => void>;
};

function useHistorySync({
  lastWinWidthRef,
  setRoute,
  routeRef,
  historyIdxRef,
  revertingPopRef,
  allowPopRef,
  setViewportWidth,
  setMobileNavOpen,
  navigate,
  navigateRef,
}: UseHistorySyncOptions) {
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
}

export function useAppNavigation({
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

  useHistorySync({
    lastWinWidthRef,
    setRoute,
    routeRef,
    historyIdxRef,
    revertingPopRef,
    allowPopRef,
    setViewportWidth,
    setMobileNavOpen,
    navigate,
    navigateRef,
  });

  useEffect(() => {
    if (mobileNavOpen) {
      window.setTimeout(() => {
        navRef.current?.focus({ preventScroll: true });
      }, 0);
    }
  }, [mobileNavOpen]);
  return navigate;
}
