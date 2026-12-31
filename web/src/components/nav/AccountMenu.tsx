import { Tip } from "../ui/Tooltip";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "../ui/DropdownMenu";
import { cn } from "@/lib/utils";
import { ChevronsUpDown, LogOut, Moon, Settings, Shield, SlidersHorizontal, Sun } from "lucide-react";
import { Avatar } from "../ui/Avatar";
import type { SidebarProps } from "./sidebar-types";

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
  const here = ["preferences", "admin", "compliance"].includes(route.view);
  return (
    <div className="me">
      <DropdownMenu>
        <Tip label={me.display_name} side="right" disabled={!rail}>
          <DropdownMenuTrigger asChild>
            <button
              type="button"
              className={cn("nav-account", here && "on")}
              data-testid="account-menu-btn"
              aria-label={`${me.display_name}, account menu`}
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
          </DropdownMenuTrigger>
        </Tip>

        <DropdownMenuContent
          side={rail ? "right" : "top"}
          align={rail ? "end" : "start"}
          sideOffset={8}
          className="w-[220px]"
          aria-label="Account"
        >
          <DropdownMenuLabel className="flex flex-col gap-0.5 py-2">
            <span className="truncate text-[13px] font-semibold text-foreground">{me.display_name}</span>
            <span className="truncate font-mono text-[11px] font-normal text-muted-foreground">
              {me.principal_id}
            </span>
          </DropdownMenuLabel>
          <DropdownMenuSeparator />
          <DropdownMenuItem
            className={cn(route.view === "preferences" && "bg-accent text-foreground")}
            onMouseEnter={() => onHoverPlace("preferences")}
            onMouseLeave={onHoverEnd}
            onSelect={onPreferences}
          >
            <Settings size={15} />
            <span>Preferences</span>
          </DropdownMenuItem>
          <DropdownMenuItem
            className={cn(route.view === "compliance" && "bg-accent text-foreground")}
            onMouseEnter={() => onHoverPlace("compliance")}
            onMouseLeave={onHoverEnd}
            onSelect={() => onNavigate({ view: "compliance" })}
          >
            <Shield size={15} />
            <span>Compliance</span>
          </DropdownMenuItem>
          {hasAdmin && (
            <DropdownMenuItem
              className={cn(route.view === "admin" && "bg-accent text-foreground")}
              onMouseEnter={() => onHoverPlace("admin")}
              onMouseLeave={onHoverEnd}
              onSelect={() => onNavigate({ view: "admin", tab: "approvals" })}
            >
              <SlidersHorizontal size={15} />
              <span>Admin config</span>
            </DropdownMenuItem>
          )}
          <DropdownMenuSeparator />
          <DropdownMenuItem aria-label="Toggle theme" onSelect={onToggleTheme}>
            {isDark ? <Sun size={15} /> : <Moon size={15} />}
            <span>{isDark ? "Light mode" : "Dark mode"}</span>
          </DropdownMenuItem>
          <DropdownMenuItem aria-label="Sign out" onSelect={onSignOut}>
            <LogOut size={15} />
            <span>{devSignIn ? "Switch user" : "Sign out"}</span>
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}
