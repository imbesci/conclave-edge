import { useState } from "react";

import { cn } from "@/lib/utils";
import { TemplatePickerModal } from "../../scenarios/library/TemplatePickerModal";
import { FilesSection } from "./FilesSection";
import { useAsideTabs } from "./hooks/useAsideTabs";
import type { SpaceAsideProps } from "./space-aside-props";
import { useAsideLists } from "./hooks/useAsideLists";
import { AsideCard } from "./AsideCard";

export function SpaceAside(props: SpaceAsideProps) {
  const {
    space,
    memories,
    focusNoteId,
    mobileOpen = false,
    tab: controlledTab,
    onTabChange,
    onCompareFiles,
    onUploadFiles,
  } = props;
  const asideTabs = useAsideTabs({ space, memories, focusNoteId, controlledTab, onTabChange });
  const {
    closed,
    canDiff,
    canCalculators,
    compareMode,
    setCompareMode,
    compareLeft,
    setCompareLeft,
    compareRight,
    setCompareRight,
    setTab,
    tabRefs,
    asideWidth,
    resizing,
  } = asideTabs;

  const asideLists = useAsideLists(props, asideTabs);
  const { asideContent, asideActions } = asideLists;
  const { nonScenarioFiles, latestFiles, startResize } = asideContent;
  const { renderFileRow } = asideActions;
  const renderFilesSection = (limit?: number) => {
    const shownFiles = limit ? latestFiles.slice(0, limit) : latestFiles;
    const moreCount = limit ? Math.max(0, latestFiles.length - limit) : 0;
    return (
      <FilesSection
        onCompareFiles={onCompareFiles}
        onUploadFiles={onUploadFiles}
        closed={closed}
        canDiff={canDiff}
        setTab={setTab}
        tabRefs={tabRefs}
        nonScenarioFiles={nonScenarioFiles}
        latestFiles={latestFiles}
        renderFileRow={renderFileRow}
        compareMode={compareMode}
        setCompareMode={setCompareMode}
        compareLeft={compareLeft}
        setCompareLeft={setCompareLeft}
        compareRight={compareRight}
        setCompareRight={setCompareRight}
        limit={limit}
        shownFiles={shownFiles}
        moreCount={moreCount}
      />
    );
  };
  const [scenarioPickerOpen, setScenarioPickerOpen] = useState(false);
  return (
    <aside
      className={cn("aside is-sidecard", resizing && "sidebar-resizing", mobileOpen && "mobile-open")}
      data-testid="conclave-aside"
      style={{ "--aside-w": `${asideWidth}px`, width: asideWidth } as React.CSSProperties}
      aria-label="Room details"
    >
      <div
        className="aside-resizer"
        role="separator"
        aria-orientation="vertical"
        aria-label="Resize context panel"
        onPointerDown={startResize}
      />

      <AsideCard
        props={props}
        asideTabs={asideTabs}
        asideLists={asideLists}
        renderFilesSection={renderFilesSection}
        setScenarioPickerOpen={setScenarioPickerOpen}
      />

      {canCalculators && scenarioPickerOpen && (
        <TemplatePickerModal spaceId={space.space_id} onClose={() => setScenarioPickerOpen(false)} />
      )}
    </aside>
  );
}
