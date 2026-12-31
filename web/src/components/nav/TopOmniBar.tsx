import { Moon, PanelLeft, Plus, Search, Sun } from "lucide-react";

import { formatModelShortName, type ModelsCatalog, type Space } from "@/lib/api";
import type { AppRoute } from "@/lib/navigation/route-types";
import { Tip } from "../ui/Tooltip";

type TopOmniBarProps = {
  route: AppRoute;
  activeSpace: Space | null;
  drawerOpen: boolean;
  defaultModel?: string;
  modelsCatalog?: ModelsCatalog;
  isDark: boolean;
  pendingCount: number;
  onToggleDrawer: () => void;
  onSearch: () => void;
  onNewChat: () => void;
  onToggleTheme: () => void;
  onOpenInbox: () => void;
};

function routeCrumb(route: AppRoute, activeSpace: Space | null): { section: string; leaf: string } {
  if (route.view === "space") {
    const kind =
      activeSpace?.kind === "division"
        ? "Division"
        : activeSpace?.kind === "private"
          ? "Shared Space"
          : "Workspace";
    return {
      section: kind,
      leaf: activeSpace?.name || "Space",
    };
  }
  switch (route.view) {
    case "board":
      return { section: "Conclave", leaf: "Home" };
    case "inbox":
      return { section: "Conclave", leaf: "Inbox" };
    case "notifications":
      return {
        section: "Inbox",
        leaf:
          route.tab === "brief" ? "Morning brief" : route.tab === "settings" ? "Alert settings" : "Activity",
      };
    case "digest":
      return { section: "Inbox", leaf: "Digest" };
    case "memories":
      return { section: "Conclave", leaf: "Memories" };
    case "grids":
      return { section: "Conclave", leaf: "Data Rooms" };
    case "grid":
      return { section: "Data Rooms", leaf: "Matrix" };
    case "scenarios":
      return { section: "Conclave", leaf: "Calculators" };
    case "scenario":
      return { section: "Calculators", leaf: "Workbench" };
    case "calculator-builder":
      return { section: "Calculators", leaf: "Builder" };
    case "diagrams":
      return { section: "Conclave", leaf: "Diagrams" };
    case "diagram":
      return { section: "Diagrams", leaf: "Canvas" };
    case "pages":
      return { section: "Conclave", leaf: "Pages" };
    case "workflows":
      return { section: "Automations", leaf: "Workflows" };
    case "monitors":
      return { section: "Automations", leaf: "Monitors" };
    case "skills":
      return { section: "Automations", leaf: "Skills" };
    case "search":
      return { section: "Conclave", leaf: "Search" };
    case "task":
      return { section: "Agent Runs", leaf: "Run Trace" };
    case "compliance":
      return { section: "Governance", leaf: "Compliance" };
    case "admin":
      return {
        section: "Admin",
        leaf: route.tab ? route.tab.charAt(0).toUpperCase() + route.tab.slice(1) : "Access",
      };
    case "preferences":
      return { section: "Account", leaf: "Preferences" };
    default:
      return { section: "Conclave", leaf: "Desk" };
  }
}

export function TopOmniBar({
  route,
  activeSpace,
  drawerOpen,
  defaultModel,
  modelsCatalog,
  isDark,
  pendingCount,
  onToggleDrawer,
  onSearch,
  onNewChat,
  onToggleTheme,
  onOpenInbox,
}: TopOmniBarProps) {
  const crumb = routeCrumb(route, activeSpace);
  const modelId = defaultModel?.trim() || modelsCatalog?.default_model || "";
  const modelShort = modelId ? formatModelShortName(modelId, modelsCatalog) : "";

  return (
    <header className="tactile-topbar" data-testid="tactile-topbar" aria-label="Workspace command bar">
      <div className="tactile-topbar-left">
        <Tip label={drawerOpen ? "Hide spaces drawer" : "Show spaces drawer"} shortcut="⌘\" side="bottom">
          <button
            type="button"
            className="tactile-top-icon"
            aria-label={drawerOpen ? "Hide spaces drawer" : "Show spaces drawer"}
            aria-expanded={drawerOpen}
            onClick={onToggleDrawer}
          >
            <PanelLeft size={14} />
          </button>
        </Tip>
        <div className="tactile-path">
          <span className="tactile-path-sec">{crumb.section}</span>
          <span className="tactile-path-slash" aria-hidden="true">
            /
          </span>
          <strong className="tactile-path-leaf truncate">{crumb.leaf}</strong>
        </div>
      </div>

      <button
        type="button"
        className="tactile-omni-trigger"
        data-testid="tactile-omni-trigger"
        aria-label="Open command palette"
        onClick={onSearch}
      >
        <span className="tactile-omni-left">
          <Search size={13} aria-hidden="true" />
          <span className="truncate">Jump to space, ask agent, or run flow…</span>
        </span>
        <kbd className="tactile-omni-kbd">⌘K</kbd>
      </button>

      <div className="tactile-topbar-right">
        {pendingCount > 0 && !["inbox", "notifications", "digest"].includes(route.view) && (
          <button type="button" className="tactile-alert-pill" onClick={onOpenInbox} title="Open Inbox">
            <span className="tactile-coral-dot" aria-hidden="true" />
            <span>{pendingCount} open</span>
          </button>
        )}
        {modelShort && (
          <span className="tactile-model-readout" title={`Default model: ${modelShort}`}>
            {modelShort}
          </span>
        )}
        <Tip label="New chat" side="bottom">
          <button type="button" className="tactile-top-icon" aria-label="Start new chat" onClick={onNewChat}>
            <Plus size={14} />
          </button>
        </Tip>
        <Tip label={isDark ? "Switch to Archival Light" : "Switch to Tactile Dark"} side="bottom">
          <button
            type="button"
            className="tactile-top-icon"
            aria-label={isDark ? "Switch to light theme" : "Switch to dark theme"}
            onClick={onToggleTheme}
          >
            {isDark ? <Sun size={13.5} /> : <Moon size={13.5} />}
          </button>
        </Tip>
      </div>
    </header>
  );
}
