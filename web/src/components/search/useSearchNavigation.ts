import type { AppRoute } from "@/lib/navigation/route-types";
import { type FilterSuggestion, applyFilterSuggestion } from "@/lib/search/filter-suggestions";
import { hrefToRoute, hitHref } from "@/lib/search/search-hits";
import { type SearchHit } from "@/lib/search/search-types";
import type { Dispatch, SetStateAction } from "react";
import type { SearchFilters } from "./search-types";
import { useSearchSuggestions } from "./useSearchSuggestions";

type UseSearchNavigationOptions = {
  navigate: (route: AppRoute, replace?: boolean) => void;
  setFilters: Dispatch<SetStateAction<SearchFilters>>;
  searchSuggestions: ReturnType<typeof useSearchSuggestions>;
  suggestIdx: number;
  setSuggestIdx: Dispatch<SetStateAction<number>>;
};
export function useSearchNavigation({
  navigate,
  setFilters,
  searchSuggestions,
  suggestIdx,
  setSuggestIdx,
}: UseSearchNavigationOptions) {
  const { inputRef, activeFilter, setSuggestOpen, suggestions } = searchSuggestions;

  const openHit = (e: React.MouseEvent, hit: SearchHit) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.button === 1) return;
    e.preventDefault();
    if (hit.kind === "person") {
      setFilters((prev) => ({ ...prev, personId: hit.id, kind: "" }));
      return;
    }
    navigate(hrefToRoute(hitHref(hit)));
  };
  const pickSuggestion = (sug: FilterSuggestion) => {
    if (!activeFilter) return;
    setFilters((prev) => ({
      ...prev,
      query: applyFilterSuggestion(prev.query, activeFilter, sug.insertValue),
    }));
    setSuggestOpen(false);
    inputRef.current?.focus();
  };
  const handleInputKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.nativeEvent.isComposing || suggestions.length === 0) return;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      setSuggestIdx((i) =>
        e.key === "ArrowDown" ? (i + 1) % suggestions.length : i <= 0 ? suggestions.length - 1 : i - 1,
      );
    } else if (e.key === "Tab" || e.key === "Enter") {
      e.preventDefault();
      pickSuggestion(suggestions[suggestIdx] ?? suggestions[0]!);
    } else if (e.key === "Escape") {
      e.preventDefault();
      setSuggestOpen(false);
    }
  };
  return { openHit, pickSuggestion, handleInputKeyDown };
}
