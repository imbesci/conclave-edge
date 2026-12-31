import type { FilterSuggestion } from "@/lib/search/filter-suggestions";
import type { SearchGroup } from "@/lib/search/search-types";
import { Loader2, Search, X } from "lucide-react";
import type { Dispatch, SetStateAction } from "react";
import type { SearchFilters } from "./search-types";
import { useSearchSuggestions } from "./useSearchSuggestions";

type SearchBoxProps = {
  setFilter: <K extends keyof SearchFilters>(key: K, value: SearchFilters[K]) => void;
  query: string;
  groups: SearchGroup[];
  searchSuggestions: ReturnType<typeof useSearchSuggestions>;
  suggestIdx: number;
  loading: boolean;
  setRetryTick: Dispatch<SetStateAction<number>>;
  pickSuggestion: (sug: FilterSuggestion) => void;
  handleInputKeyDown: (e: React.KeyboardEvent<HTMLInputElement>) => void;
};
export function SearchBox({
  setFilter,
  query,
  groups,
  searchSuggestions,
  suggestIdx,
  loading,
  setRetryTick,
  pickSuggestion,
  handleInputKeyDown,
}: SearchBoxProps) {
  const { inputRef, activeFilter, setSuggestOpen, suggestions } = searchSuggestions;

  return (
    <div className="relative">
      <form
        className="flex items-center gap-2.5 rounded-xl border border-[var(--line-strong)] bg-[var(--card)] px-3.5 py-2.5 shadow-[var(--shadow-card)] focus-within:border-[var(--brand-accent)] focus-within:shadow-[0_0_0_3px_var(--accent-bg)]"
        onSubmit={(e) => {
          e.preventDefault();
          setSuggestOpen(false);
          setRetryTick((t) => t + 1);
        }}
      >
        <Search size={17} className="text-muted-foreground shrink-0" />
        <input
          ref={inputRef}
          type="text"
          value={query}
          onChange={(e) => {
            setFilter("query", e.target.value);
            setSuggestOpen(true);
          }}
          onFocus={() => setSuggestOpen(true)}
          onBlur={() => window.setTimeout(() => setSuggestOpen(false), 140)}
          onKeyDown={handleInputKeyDown}
          placeholder="Search messages, files, answers and people"
          aria-label="Search query"
          className="min-w-0 flex-1 border-0 bg-transparent text-[15px] text-[var(--text)] outline-none"
          maxLength={300}
        />
        {loading && groups.length > 0 && (
          <Loader2 size={15} className="animate-spin text-muted-foreground shrink-0" />
        )}
        {query && (
          <button
            type="button"
            className="cmdk-clear-btn max-sm:h-7 max-sm:w-7"
            aria-label="Clear search query"
            onClick={() => {
              setFilter("query", "");
              inputRef.current?.focus();
            }}
          >
            <X size={14} />
          </button>
        )}
        <button type="submit" className="sr-only">
          Search
        </button>
      </form>

      {suggestions.length > 0 && activeFilter && (
        <div
          className="absolute inset-x-0 top-[calc(100%+6px)] z-30 max-h-[260px] overflow-y-auto rounded-[10px] border border-[var(--line-strong)] bg-[var(--popover)] p-1.5 shadow-[var(--shadow-float)]"
          role="listbox"
          aria-label="Filter suggestions"
        >
          <div className="cmdk-group-head">Filter by {activeFilter.op}</div>
          {suggestions.map((sug, idx) => (
            <button
              key={sug.key}
              type="button"
              role="option"
              aria-selected={idx === suggestIdx}
              className="cmdk-row"
              onMouseDown={(e) => {
                e.preventDefault();
                pickSuggestion(sug);
              }}
            >
              <span className="cmdk-row-body">
                <span className="cmdk-row-top">
                  <span className="cmdk-row-title">{sug.label}</span>
                  {sug.detail && <span className="cmdk-row-right">{sug.detail}</span>}
                </span>
              </span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
