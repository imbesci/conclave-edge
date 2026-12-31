import { X } from "lucide-react";
import {
  type Dispatch,
  type RefObject,
  type SetStateAction,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";

import {
  type Approval,
  type Artifact,
  type ChannelBinding,
  type Message,
  type PresenceViewer,
  type RoomMemory,
  type SpaceDetail,
  type SpaceTaskSummary,
} from "@/lib/api";
import { useFeature } from "@/lib/account/feature-flags";
import { cn } from "@/lib/utils";
import { TemplatePickerModal } from "../../scenarios/library/TemplatePickerModal";
import { Button } from "@/components/ui/Button";
import { RoomVerificationSetting } from "../../verification/settings/RoomVerificationSetting";
import { type AsideTab, ASIDE_WIDTH_KEY } from "./aside-types";
import { AsidePanel } from "./AsidePanel";
import { useAsideContent } from "./hooks/useAsideContent";
import { useAsideActions } from "./hooks/useAsideActions";
import { FilesSection } from "./FilesSection";
import { AsideTabs } from "./AsideTabs";
import { useNewPin } from "./hooks/useNewPin";

const ASIDE_TABS: AsideTab[] = ["overview", "files", "runs"];

function readAsideWidth(): number {
  try {
    const raw = Number(localStorage.getItem(ASIDE_WIDTH_KEY));
    if (Number.isFinite(raw) && raw >= 256 && raw <= 520) return raw;
  } catch {}
  return 304;
}

type SpaceAsideProps = {
  space: SpaceDetail;
  files: Artifact[];
  memories: RoomMemory[];
  focusNoteId?: string | null;
  tasks: SpaceTaskSummary[];
  approvals: Approval[];
  questions?: Message[];
  onShowMessage?: (messageId: string) => void;
  presence: PresenceViewer[];
  bindings: ChannelBinding[];
  mobileOpen?: boolean;
  tab?: AsideTab;
  onTabChange?: (tab: AsideTab) => void;
  onCloseMobile?: () => void;
  onOpenArtifact: (artifactId: string) => void;
  onCompareFiles: (leftId: string, rightId: string) => void;
  onAttachArtifactToSandbox: (artifact: Artifact) => void;
  onOpenTask: (taskId: string) => void;
  onUploadFiles: (files: FileList) => void;
  onOpenInvite: () => void;
  onMemoriesChanged: () => void;
  onDeleteMemory?: (memoryId: string) => Promise<void>;
  onRemoveScenario: (artifact: Artifact) => Promise<void>;
  onBindingsChanged: () => void;
  onApprovalsChanged: () => void;
};

type UseAsideTabKeysOptions = {
  memories: RoomMemory[];
  focusNoteId: string | null | undefined;
  setTab: (next: AsideTab) => void;
  tabRefs: RefObject<Record<AsideTab, HTMLButtonElement | null>>;
  asideScrollRef: RefObject<HTMLDivElement | null>;
  setHighlightedNoteId: Dispatch<SetStateAction<string | null>>;
};

function useAsideTabKeys({
  memories,
  focusNoteId,
  setTab,
  tabRefs,
  asideScrollRef,
  setHighlightedNoteId,
}: UseAsideTabKeysOptions) {
  useEffect(() => {
    if (!focusNoteId || !memories.some((m) => m.memory_id === focusNoteId)) return;
    setTab("overview");
    setHighlightedNoteId(focusNoteId);
    const raf = window.requestAnimationFrame(() => {
      const el = asideScrollRef.current?.querySelector<HTMLElement>(
        `[data-note-id="${CSS.escape(focusNoteId)}"]`,
      );
      el?.scrollIntoView({ block: "center" });
    });
    const timer = window.setTimeout(() => setHighlightedNoteId(null), 3500);
    return () => {
      window.cancelAnimationFrame(raf);
      window.clearTimeout(timer);
    };
  }, [focusNoteId, memories, setTab]);

  const handleTabKeyDown = (e: React.KeyboardEvent, current: AsideTab) => {
    const idx = ASIDE_TABS.indexOf(current);
    let nextIdx = -1;
    if (e.key === "ArrowRight") nextIdx = (idx + 1) % ASIDE_TABS.length;
    else if (e.key === "ArrowLeft") nextIdx = (idx - 1 + ASIDE_TABS.length) % ASIDE_TABS.length;
    else if (e.key === "Home") nextIdx = 0;
    else if (e.key === "End") nextIdx = ASIDE_TABS.length - 1;
    if (nextIdx < 0) return;
    e.preventDefault();
    const nextTab = ASIDE_TABS[nextIdx]!;
    setTab(nextTab);
    tabRefs.current[nextTab]?.focus();
  };
  return handleTabKeyDown;
}

export function SpaceAside({
  space,
  files,
  memories,
  focusNoteId,
  tasks,
  approvals,
  questions = [],
  onShowMessage,
  presence,
  bindings,
  mobileOpen = false,
  tab: controlledTab,
  onTabChange,
  onCloseMobile,
  onOpenArtifact,
  onCompareFiles,
  onAttachArtifactToSandbox,
  onOpenTask,
  onUploadFiles,
  onOpenInvite,
  onMemoriesChanged,
  onDeleteMemory,
  onRemoveScenario,
  onBindingsChanged,
  onApprovalsChanged,
}: SpaceAsideProps) {
  const closed = Boolean(space.closed_at);
  const canDiff = true;
  const canSandboxPython = useFeature("sandbox_python");
  const canCalculators = useFeature("calculators");
  const canPinnedMemory = useFeature("memory");
  const canChatBridges = useFeature("microsoft_teams");
  const canVerification = useFeature("verification");
  const [internalTab, setInternalTab] = useState<AsideTab>("overview");
  const tab = controlledTab ?? internalTab;
  const setTab = useCallback(
    (next: AsideTab) => {
      if (onTabChange) onTabChange(next);
      else setInternalTab(next);
    },
    [onTabChange],
  );
  useEffect(() => {
    if (!onTabChange) setInternalTab("overview");
    setCompareMode(false);
    setCompareLeft("");
    setCompareRight("");
    setPinFormOpen(false);
  }, [space.space_id, onTabChange]);
  const tabRefs = useRef<Record<AsideTab, HTMLButtonElement | null>>({
    overview: null,
    files: null,
    runs: null,
  });
  const asideScrollRef = useRef<HTMLDivElement>(null);
  const [highlightedNoteId, setHighlightedNoteId] = useState<string | null>(null);
  const handleTabKeyDown = useAsideTabKeys({
    memories,
    focusNoteId,
    setTab,
    tabRefs,
    asideScrollRef,
    setHighlightedNoteId,
  });
  const [asideWidth, setAsideWidth] = useState<number>(readAsideWidth);
  const [resizing, setResizing] = useState(false);
  const {
    roomScenarios,
    nonScenarioFiles,
    latestFiles,
    fileTextStates,
    startResize,
    pendingApprovals,
    waitingWords,
  } = useAsideContent({ space, files, approvals, questions, asideWidth, setAsideWidth, setResizing });
  const onlineIds = new Set(presence.map((p) => p.principal_id));
  const activeTasks = tasks.filter(
    (t) => !["done", "completed", "failed", "cancelled", "canceled"].includes(t.status),
  );
  const allRecentTasks = tasks.slice(0, 30);
  const [pinFormOpen, setPinFormOpen] = useState(false);
  const newPin = useNewPin(space, onMemoriesChanged, setPinFormOpen);

  const calcHeadingRef = useRef<HTMLSpanElement>(null);
  const [removingScenarioId, setRemovingScenarioId] = useState<string | null>(null);
  const asideActions = useAsideActions({
    space,
    onOpenArtifact,
    onAttachArtifactToSandbox,
    onMemoriesChanged,
    onDeleteMemory,
    onRemoveScenario,
    onBindingsChanged,
    closed,
    canSandboxPython,
    asideScrollRef,
    calcHeadingRef,
    removingScenarioId,
    setRemovingScenarioId,
    fileTextStates,
  });
  const { renderFileRow } = asideActions;
  const [compareMode, setCompareMode] = useState(false);
  const [compareLeft, setCompareLeft] = useState("");
  const [compareRight, setCompareRight] = useState("");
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

        {!closed && canVerification && (
          <div className="aside-foot">
            <RoomVerificationSetting spaceId={space.space_id} variant="footer" />
          </div>
        )}
      </div>

      {canCalculators && scenarioPickerOpen && (
        <TemplatePickerModal spaceId={space.space_id} onClose={() => setScenarioPickerOpen(false)} />
      )}
    </aside>
  );
}
