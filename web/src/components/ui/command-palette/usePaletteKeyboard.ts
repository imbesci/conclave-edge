import type { Space } from "@/lib/api";
import type { ActiveFilterToken, FilterSuggestion } from "@/lib/search/filter-suggestions";
import { type Dispatch, type SetStateAction, useMemo } from "react";
import type { Entry } from "./command-palette-types";

type UsePaletteKeyboardOptions = {
  onOpenChange: (open: boolean) => void;
  currentSpace: Space | null | undefined;
  query: string;
  scopedSpace: Space | null;
  setScopedSpace: Dispatch<SetStateAction<Space | null>>;
  selectedKey: string;
  activeFilter: ActiveFilterToken | null;
  filterSuggestions: FilterSuggestion[];
  entries: Entry[];
};
export function usePaletteKeyboard({
  onOpenChange,
  currentSpace,
  query,
  scopedSpace,
  setScopedSpace,
  selectedKey,
  activeFilter,
  filterSuggestions,
  entries,
}: UsePaletteKeyboardOptions) {
  const entryByKey = useMemo(() => new Map(entries.map((e) => [e.key, e])), [entries]);
  const activeKey =
    entries.length === 0 ? "" : selectedKey && entryByKey.has(selectedKey) ? selectedKey : entries[0]!.key;

  const grouped = useMemo(() => {
    const groups: { name: string; items: Entry[] }[] = [];
    for (const item of entries) {
      const last = groups[groups.length - 1];
      if (last && last.name === item.group) last.items.push(item);
      else groups.push({ name: item.group, items: [item] });
    }
    return groups;
  }, [entries]);

  const openHrefInNewTab = (href: string) => {
    window.open(href, "_blank", "noopener,noreferrer");
    onOpenChange(false);
  };

  const handleInputKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.nativeEvent.isComposing) return;
    if (e.key === "Home" || e.key === "End") {
      e.stopPropagation();
      return;
    }
    if (e.key === "Tab") {
      e.preventDefault();
      if (activeFilter && filterSuggestions.length > 0) {
        (activeKey.startsWith("suggest:") ? entryByKey.get(activeKey) : entries[0])?.run();
      } else if (currentSpace) {
        setScopedSpace((prev) => (prev?.space_id === currentSpace.space_id ? null : currentSpace));
      }
    } else if (e.key === "Backspace" && !query && scopedSpace) {
      e.preventDefault();
      setScopedSpace(null);
    } else if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
      const chosen = entryByKey.get(activeKey) ?? entries[0];
      if (chosen?.href) {
        e.preventDefault();
        e.stopPropagation();
        openHrefInNewTab(chosen.href);
      }
    }
  };
  return { activeKey, grouped, openHrefInNewTab, handleInputKeyDown };
}
