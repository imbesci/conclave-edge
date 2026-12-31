import { useFeature } from "@/lib/account/feature-flags";
import type { RoomMemory, SpaceDetail } from "@/lib/api";
import {
  type RefObject,
  type Dispatch,
  type SetStateAction,
  useEffect,
  useState,
  useCallback,
  useRef,
} from "react";
import { ASIDE_WIDTH_KEY, type AsideTab } from "../aside-types";

function readAsideWidth(): number {
  try {
    const raw = Number(localStorage.getItem(ASIDE_WIDTH_KEY));
    if (Number.isFinite(raw) && raw >= 256 && raw <= 520) return raw;
  } catch {}
  return 304;
}

export const ASIDE_TABS: AsideTab[] = ["overview", "files", "runs"];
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
type UseAsideTabsOptions = {
  space: SpaceDetail;
  memories: RoomMemory[];
  focusNoteId: string | null | undefined;
  controlledTab: AsideTab | undefined;
  onTabChange: ((tab: AsideTab) => void) | undefined;
};
export function useAsideTabs({
  space,
  memories,
  focusNoteId,
  controlledTab,
  onTabChange,
}: UseAsideTabsOptions) {
  const closed = Boolean(space.closed_at);
  const canDiff = true;
  const canSandboxPython = useFeature("sandbox_python");
  const canCalculators = useFeature("calculators");
  const canPinnedMemory = useFeature("memory");
  const canChatBridges = useFeature("microsoft_teams");
  const canVerification = useFeature("verification");
  const [internalTab, setInternalTab] = useState<AsideTab>("overview");
  const tab = controlledTab ?? internalTab;
  const [pinFormOpen, setPinFormOpen] = useState(false);
  const [compareMode, setCompareMode] = useState(false);
  const [compareLeft, setCompareLeft] = useState("");
  const [compareRight, setCompareRight] = useState("");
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
  return {
    closed,
    canDiff,
    canSandboxPython,
    canCalculators,
    canPinnedMemory,
    canChatBridges,
    canVerification,
    tab: tab as AsideTab,
    pinFormOpen,
    setPinFormOpen,
    compareMode,
    setCompareMode,
    compareLeft,
    setCompareLeft,
    compareRight,
    setCompareRight,
    setTab,
    tabRefs,
    asideScrollRef,
    highlightedNoteId,
    handleTabKeyDown,
    asideWidth,
    setAsideWidth,
    resizing,
    setResizing,
  };
}
