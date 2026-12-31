import type { Person } from "@/lib/api";
import type { AppRoute } from "@/lib/navigation/route-types";
import type { SidebarProps } from "./sidebar-types";
import { useSidebarContent } from "./useSidebarContent";
import { cn } from "@/lib/utils";
import { PanelLeft, Plus } from "lucide-react";

import { SidebarRail } from "./SidebarRail";

export type ExpandedSidebarProps = {
  p: SidebarProps;
  me: Person;
  route: AppRoute;
  rail: boolean;
  open: { archived: boolean; closed: boolean };
  reveal: (next: Partial<{ archived: boolean; closed: boolean }>) => void;
  sidebarContent: ReturnType<typeof useSidebarContent>;
};
export function ExpandedSidebar({ p, me, route, rail, open, reveal, sidebarContent }: ExpandedSidebarProps) {
  const { archived, chatAndSpaceLists } = sidebarContent;

  return (
    <nav
      ref={p.navRef}
      className={cn("nav is-whisper", rail && "is-rail", p.resizing && "sidebar-resizing")}
      style={{ "--nav-w": rail ? "56px" : `${p.width}px` } as React.CSSProperties}
      aria-label="Workspace navigation"
    >
      {!rail && (
        <div
          className="nav-resizer"
          role="separator"
          aria-orientation="vertical"
          aria-label="Resize navigation sidebar"
          onPointerDown={p.onResizeStart}
        />
      )}

      <SidebarRail p={p} me={me} route={route} rail={rail} sidebarContent={sidebarContent} />

      {!rail && (
        <div className="whisper-drawer">
          <div className="whisper-drawer-head">
            <span className="whisper-drawer-brand">Conclave</span>
            <div className="whisper-drawer-acts">
              <button
                type="button"
                className="whisper-new-btn"
                title="New personal session"
                aria-label="New personal session"
                onClick={p.onNewChat}
              >
                <Plus size={14} />
              </button>
              <button
                type="button"
                className="icon-tiny nav-collapse"
                title="Hide chat list (⌘\\)"
                aria-label="Collapse sidebar"
                onClick={() => p.onCollapse(true)}
              >
                <PanelLeft size={14} />
              </button>
            </div>
          </div>

          {chatAndSpaceLists}

          <div className="whisper-drawer-foot">
            <button
              type="button"
              className="whisper-foot-btn"
              aria-expanded={open.archived}
              onClick={() => reveal({ archived: !open.archived })}
            >
              {open.archived
                ? archived.length
                  ? `Hide archived (${archived.length})`
                  : "No archived"
                : "Archived"}
            </button>
            <button
              type="button"
              className="whisper-foot-kbd"
              title="Search or run a command (⌘K)"
              onClick={p.onSearch}
            >
              ⌘K
            </button>
          </div>
        </div>
      )}
    </nav>
  );
}
