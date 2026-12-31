import { closeEvidencePanel } from "@/components/viewers/evidence/evidence-viewer-helpers";
import type { Person } from "@/lib/api";
import { signInAs, setBearerToken, setGraphToken } from "@/lib/http/session";
import { disableBrowserPush } from "@/lib/notifications/browser-push";
import type { AppRoute } from "@/lib/navigation/route-types";
import { confirmDiscardUnsaved } from "@/lib/interface/unsaved-guard";
import type { RefObject, Dispatch, SetStateAction } from "react";
import { NAV_WIDTH_KEY } from "../app-types";

function maxNavWidthForViewport(): number {
  if (typeof window === "undefined") return 420;
  return Math.min(420, Math.max(236, Math.floor(window.innerWidth * 0.32)));
}
export function clampNavWidth(w: number): number {
  return Math.max(236, Math.min(maxNavWidthForViewport(), Math.round(w)));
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
export function useShellActions({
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
