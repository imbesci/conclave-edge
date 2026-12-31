import type { SpaceTaskSummary, Artifact } from "@/lib/api";
import { cn } from "@/lib/utils";
import type { RefObject } from "react";
import type { AsideTab } from "./aside-types";

type AsideTabsProps = {
  tasks: SpaceTaskSummary[];
  tab: AsideTab;
  setTab: (next: AsideTab) => void;
  tabRefs: RefObject<Record<AsideTab, HTMLButtonElement | null>>;
  handleTabKeyDown: (e: React.KeyboardEvent, current: AsideTab) => void;
  latestFiles: Artifact[];
  waitingWords: string;
  activeTasks: SpaceTaskSummary[];
};
export function AsideTabs({
  tasks,
  tab,
  setTab,
  tabRefs,
  handleTabKeyDown,
  latestFiles,
  waitingWords,
  activeTasks,
}: AsideTabsProps) {
  return (
    <div className="aside-tabs" role="tablist" aria-label="Room context tabs">
      <button
        ref={(el) => {
          tabRefs.current.overview = el;
        }}
        id="aside-tab-overview"
        type="button"
        role="tab"
        tabIndex={tab === "overview" ? 0 : -1}
        aria-selected={tab === "overview"}
        aria-controls="aside-panel-overview"
        className={cn("aside-tab", tab === "overview" && "is-on")}
        onKeyDown={(e) => handleTabKeyDown(e, "overview")}
        onClick={() => setTab("overview")}
      >
        {waitingWords && <span className="aside-tab-dot is-warn" aria-hidden="true" title={waitingWords} />}
        <span>Overview</span>
        {waitingWords && <span className="sr-only">{`, ${waitingWords}`}</span>}
      </button>
      <button
        ref={(el) => {
          tabRefs.current.files = el;
        }}
        id="aside-tab-files"
        type="button"
        role="tab"
        tabIndex={tab === "files" ? 0 : -1}
        aria-selected={tab === "files"}
        aria-controls="aside-panel-files"
        className={cn("aside-tab", tab === "files" && "is-on")}
        onKeyDown={(e) => handleTabKeyDown(e, "files")}
        onClick={() => setTab("files")}
      >
        <span>Files</span>
        {latestFiles.length > 0 && <span className="aside-tab-ct">· {latestFiles.length}</span>}
      </button>
      <button
        ref={(el) => {
          tabRefs.current.runs = el;
        }}
        id="aside-tab-runs"
        type="button"
        role="tab"
        tabIndex={tab === "runs" ? 0 : -1}
        aria-selected={tab === "runs"}
        aria-controls="aside-panel-runs"
        className={cn("aside-tab", tab === "runs" && "is-on")}
        onKeyDown={(e) => handleTabKeyDown(e, "runs")}
        onClick={() => setTab("runs")}
      >
        {activeTasks.length > 0 && <span className="dot running aside-tab-dot" aria-hidden="true" />}
        <span>Runs</span>
        {tasks.length > 0 && <span className="aside-tab-ct">· {tasks.length}</span>}
      </button>
    </div>
  );
}
