import type { Space } from "@/lib/api";
import type { FeatureFlagMap } from "@/lib/account/feature-flags";
import type { RefObject, Dispatch, SetStateAction } from "react";
import { type RadixOutsideEvent, useDialogLayerProps } from "../Modal";
import type { CommandPaletteProps, Entry } from "./command-palette-types";
import { usePaletteEntries } from "./usePaletteEntries";
import { usePaletteKeyboard } from "./usePaletteKeyboard";
import { usePaletteSearch } from "./usePaletteSearch";

type UsePaletteControllerOptions = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  spaces: Space[];
  recentSpaceIds: string[];
  currentSpace: Space | null | undefined;
  hasAdminRole: boolean;
  pendingApprovals: number;
  isDark: boolean;
  toggle: () => void;
  features: FeatureFlagMap;
  cbRef: RefObject<CommandPaletteProps>;
  selectedKey: string;
  setSelectedKey: Dispatch<SetStateAction<string>>;
  inputRef: RefObject<HTMLInputElement | null>;
  searchSeqRef: RefObject<number>;
  peopleSeqRef: RefObject<number>;
  query: string;
  setQuery: Dispatch<SetStateAction<string>>;
  scopedSpace: Space | null;
  setScopedSpace: Dispatch<SetStateAction<Space | null>>;
};

function usePaletteSelection({
  open,
  onOpenChange,
  spaces,
  recentSpaceIds,
  currentSpace,
  hasAdminRole,
  pendingApprovals,
  isDark,
  toggle,
  features,
  cbRef,
  selectedKey,
  setSelectedKey,
  inputRef,
  searchSeqRef,
  peopleSeqRef,
  query,
  setQuery,
  scopedSpace,
  setScopedSpace,
}: UsePaletteControllerOptions) {
  const paletteSearch = usePaletteSearch({
    open,
    onOpenChange,
    spaces,
    recentSpaceIds,
    inputRef,
    searchSeqRef,
    peopleSeqRef,
    cbRef,
    query,
    setQuery,
    scopedSpace,
    setScopedSpace,
    setSelectedKey,
  });
  const { response, searching, searchError, trimmed, activeFilter, filterSuggestions } = paletteSearch;
  const entries = usePaletteEntries({
    currentSpace,
    hasAdminRole,
    pendingApprovals,
    isDark,
    toggle,
    features,
    cbRef,
    inputRef,
    setQuery,
    scopedSpace,
    paletteSearch,
  });
  const paletteKeyboard = usePaletteKeyboard({
    onOpenChange,
    currentSpace,
    query,
    scopedSpace,
    setScopedSpace,
    selectedKey,
    activeFilter,
    filterSuggestions,
    entries,
  });
  const dialogLayerProps = useDialogLayerProps({ aboveEvidence: true });
  const noResults =
    Boolean(trimmed) &&
    !searching &&
    !searchError &&
    (response?.groups.length ?? 0) === 0 &&
    entries.every((e) => e.group === "Actions");
  const problemsBanner = !searchError && response?.problems.length ? response.problems.join(" ") : null;
  const incompleteBanner =
    !searchError && response?.incomplete
      ? "Some sources took too long. Narrow your search for complete results."
      : null;
  return {
    paletteSearch,
    paletteKeyboard,
    dialogLayerProps,
    noResults,
    problemsBanner,
    incompleteBanner: incompleteBanner as
      "Some sources took too long. Narrow your search for complete results." | null,
  };
}

export function usePaletteController(options: UsePaletteControllerOptions): {
  searching: boolean;
  searchError: string | null;
  setRetryTick: Dispatch<SetStateAction<number>>;
  trimmed: string;
  closeAnd: (fn: () => void) => void;
  activeKey: string;
  grouped: { name: string; items: Entry[] }[];
  openHrefInNewTab: (href: string) => void;
  handleInputKeyDown: (e: React.KeyboardEvent<HTMLInputElement>) => void;
  modal: true;
  contentProps: {
    onPointerDownOutside: (e: RadixOutsideEvent) => void;
    onInteractOutside: (e: RadixOutsideEvent) => void;
    onFocusOutside: (e: RadixOutsideEvent) => void;
    onEscapeKeyDown: (e: KeyboardEvent) => void;
  };
  noResults: boolean;
  problemsBanner: string | null;
  incompleteBanner: "Some sources took too long. Narrow your search for complete results." | null;
} {
  const { paletteSearch, paletteKeyboard, dialogLayerProps, noResults, problemsBanner, incompleteBanner } =
    usePaletteSelection(options);
  const { searching, searchError, setRetryTick, trimmed, closeAnd } = paletteSearch;
  const { activeKey, grouped, openHrefInNewTab, handleInputKeyDown } = paletteKeyboard;
  const { modal, contentProps } = dialogLayerProps;
  return {
    searching,
    searchError,
    setRetryTick,
    trimmed,
    closeAnd,
    activeKey,
    grouped,
    openHrefInNewTab,
    handleInputKeyDown,
    modal,
    contentProps,
    noResults,
    problemsBanner,
    incompleteBanner,
  };
}
