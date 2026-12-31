import type { AppRoute } from "@/lib/navigation/route-types";
import { cn } from "@/lib/utils";
import { ChevronsUpDown, LogOut, Moon, Settings, Shield, SlidersHorizontal, Sun } from "lucide-react";
import { useState, useRef, useEffect, type ReactNode } from "react";
import { Avatar } from "../ui/Avatar";
import type { SidebarProps } from "./sidebar-types";

function useAccountMenuState(
  route: AppRoute,
  onHoverPlace: (view: AppRoute["view"]) => void,
  onHoverEnd: () => void,
) {
  const [open, setOpen] = useState(false);
  const boxRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    boxRef.current?.querySelector<HTMLButtonElement>(".nav-menu button")?.focus();
    const away = (e: PointerEvent) => {
      if (!boxRef.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", away, true);
    return () => document.removeEventListener("pointerdown", away, true);
  }, [open]);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const onKeyDown = (e: React.KeyboardEvent) => {
    if (!open) return;
    if (e.key === "Escape") {
      e.stopPropagation();
      setOpen(false);
      triggerRef.current?.focus();
      return;
    }
    const step = e.key === "ArrowDown" ? 1 : e.key === "ArrowUp" ? -1 : 0;
    if (!step) return;
    e.preventDefault();
    const items = [...(boxRef.current?.querySelectorAll<HTMLButtonElement>(".nav-menu button") ?? [])];
    const at = items.indexOf(document.activeElement as HTMLButtonElement);
    items[(at + step + items.length) % items.length]?.focus();
  };
  const pick = (act: () => void) => () => {
    setOpen(false);
    act();
  };
  const place = (view: AppRoute["view"], label: string, icon: ReactNode, act: () => void) => (
    <button
      type="button"
      role="menuitem"
      className={cn("ri", route.view === view && "on")}
      aria-current={route.view === view ? "page" : undefined}
      onMouseEnter={() => onHoverPlace(view)}
      onMouseLeave={onHoverEnd}
      onClick={pick(act)}
    >
      {icon}
      <span className="ri-lbl">{label}</span>
    </button>
  );
  return { open, setOpen, boxRef, triggerRef, onKeyDown, pick, place };
}

export function AccountMenu({
  me,
  route,
  rail,
  hasAdmin,
  isDark,
  devSignIn,
  onNavigate,
  onPreferences,
  onToggleTheme,
  onSignOut,
  onHoverPlace,
  onHoverEnd,
}: SidebarProps & { rail: boolean }) {
  const { open, setOpen, boxRef, triggerRef, onKeyDown, pick, place } = useAccountMenuState(
    route,
    onHoverPlace,
    onHoverEnd,
  );
  const here = ["preferences", "admin", "compliance"].includes(route.view);
  return (
    <div className="me" ref={boxRef} onKeyDown={onKeyDown}>
      <div className="nav-menu" role="menu" aria-label="Account" hidden={!open}>
        {place("preferences", "Preferences", <Settings size={15} />, onPreferences)}
        {place("compliance", "Compliance", <Shield size={15} />, () => onNavigate({ view: "compliance" }))}
        {hasAdmin &&
          place("admin", "Admin config", <SlidersHorizontal size={15} />, () =>
            onNavigate({ view: "admin", tab: "approvals" }),
          )}
        <div className="nav-menu-sep" role="separator" />
        <button
          type="button"
          role="menuitem"
          className="ri"
          aria-label="Toggle theme"
          onClick={pick(onToggleTheme)}
        >
          {isDark ? <Sun size={15} /> : <Moon size={15} />}
          <span className="ri-lbl">{isDark ? "Light mode" : "Dark mode"}</span>
        </button>
        <button type="button" role="menuitem" className="ri" aria-label="Sign out" onClick={pick(onSignOut)}>
          <LogOut size={15} />
          <span className="ri-lbl">{devSignIn ? "Switch user" : "Sign out"}</span>
        </button>
      </div>
      <button
        ref={triggerRef}
        type="button"
        className={cn("nav-account", here && "on")}
        data-testid="account-menu-btn"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={`${me.display_name}, account menu`}
        title={rail ? me.display_name : undefined}
        onClick={() => setOpen(!open)}
      >
        <Avatar pid={me.principal_id} name={me.display_name} />
        {rail ? (
          <span className="sr-only">{me.display_name}</span>
        ) : (
          <>
            <span className="ri-lbl">{me.display_name}</span>
            <ChevronsUpDown size={13} />
          </>
        )}
      </button>
    </div>
  );
}
