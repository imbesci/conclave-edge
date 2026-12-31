import { useState, useEffect, useRef, useCallback } from "react";

export const NAV_COLLAPSED_KEY = "conclave.navCollapsed";
export function useNavLayout(navWidth: number) {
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
