import { Button } from "@/components/ui/Button";
import { RoomVerificationSetting } from "@/components/verification/settings/RoomVerificationSetting";
import { X } from "lucide-react";
import type { ReactElement, Dispatch, SetStateAction } from "react";
import { AsidePanel } from "./AsidePanel";
import { AsideTabs } from "./AsideTabs";
import { useAsideLists } from "./hooks/useAsideLists";
import { useAsideTabs } from "./hooks/useAsideTabs";
import type { SpaceAsideProps } from "./space-aside-props";

type AsideCardProps = {
  props: SpaceAsideProps;
  asideTabs: ReturnType<typeof useAsideTabs>;
  asideLists: ReturnType<typeof useAsideLists>;
  renderFilesSection: (limit?: number) => ReactElement;
  setScenarioPickerOpen: Dispatch<SetStateAction<boolean>>;
};
type AsideCardBodyProps = {
  props: AsideCardProps["props"];
  asideTabs: AsideCardProps["asideTabs"];
  asideLists: AsideCardProps["asideLists"];
  renderFilesSection: (limit?: number) => ReactElement;
  setScenarioPickerOpen: Dispatch<SetStateAction<boolean>>;
};
type AsideContentProps = {
  props: AsideCardBodyProps["props"];
  asideTabs: AsideCardBodyProps["asideTabs"];
  asideLists: AsideCardBodyProps["asideLists"];
  renderFilesSection: (limit?: number) => ReactElement;
  setScenarioPickerOpen: Dispatch<SetStateAction<boolean>>;
};
function AsideContent({
  props,
  asideTabs,
  asideLists,
  renderFilesSection,
  setScenarioPickerOpen,
}: AsideContentProps) {
  const {
    space,
    memories,
    questions = [],
    onShowMessage,
    bindings,
    onOpenTask,
    onOpenInvite,
    onApprovalsChanged,
  } = props;
  const {
    closed,
    canCalculators,
    canPinnedMemory,
    canChatBridges,
    tab,
    pinFormOpen,
    setPinFormOpen,
    asideScrollRef,
    highlightedNoteId,
  } = asideTabs;
  const {
    onlineIds,
    activeTasks,
    allRecentTasks,
    newPin,
    calcHeadingRef,
    removingScenarioId,
    asideActions,
    asideContent,
  } = asideLists;
  const { roomScenarios, pendingApprovals } = asideContent;
  return (
    <AsidePanel
      space={space}
      memories={memories}
      questions={questions}
      onShowMessage={onShowMessage}
      bindings={bindings}
      onOpenTask={onOpenTask}
      onOpenInvite={onOpenInvite}
      onApprovalsChanged={onApprovalsChanged}
      closed={closed}
      canCalculators={canCalculators}
      canPinnedMemory={canPinnedMemory}
      canChatBridges={canChatBridges}
      tab={tab}
      asideScrollRef={asideScrollRef}
      highlightedNoteId={highlightedNoteId}
      roomScenarios={roomScenarios}
      pendingApprovals={pendingApprovals}
      onlineIds={onlineIds}
      activeTasks={activeTasks}
      allRecentTasks={allRecentTasks}
      pinFormOpen={pinFormOpen}
      setPinFormOpen={setPinFormOpen}
      newPin={newPin}
      calcHeadingRef={calcHeadingRef}
      removingScenarioId={removingScenarioId}
      asideActions={asideActions}
      renderFilesSection={renderFilesSection}
      setScenarioPickerOpen={setScenarioPickerOpen}
    />
  );
}
function AsideCardBody({
  props,
  asideTabs,
  asideLists,
  renderFilesSection,
  setScenarioPickerOpen,
}: AsideCardBodyProps) {
  const { space, tasks, mobileOpen = false, onCloseMobile } = props;
  const { closed, canVerification, tab, setTab, tabRefs, handleTabKeyDown } = asideTabs;
  const { activeTasks, asideContent } = asideLists;
  const { latestFiles, waitingWords } = asideContent;
  return (
    <div className="aside-card-shell">
      {mobileOpen && onCloseMobile && (
        <div className="drawer-head">
          <strong>Details</strong>
          <Button size="icon" variant="ghost" onClick={onCloseMobile} aria-label="Close panel">
            <X size={14} />
          </Button>
        </div>
      )}

      <AsideTabs
        tasks={tasks}
        tab={tab}
        setTab={setTab}
        tabRefs={tabRefs}
        handleTabKeyDown={handleTabKeyDown}
        latestFiles={latestFiles}
        waitingWords={waitingWords}
        activeTasks={activeTasks}
      />

      <AsideContent
        props={props}
        asideTabs={asideTabs}
        asideLists={asideLists}
        renderFilesSection={renderFilesSection}
        setScenarioPickerOpen={setScenarioPickerOpen}
      />

      {!closed && canVerification && (
        <div className="aside-foot">
          <RoomVerificationSetting spaceId={space.space_id} variant="footer" />
        </div>
      )}
    </div>
  );
}
export function AsideCard({
  props,
  asideTabs,
  asideLists,
  renderFilesSection,
  setScenarioPickerOpen,
}: AsideCardProps) {
  return (
    <AsideCardBody
      props={props}
      asideTabs={asideTabs}
      asideLists={asideLists}
      renderFilesSection={renderFilesSection}
      setScenarioPickerOpen={setScenarioPickerOpen}
    />
  );
}
