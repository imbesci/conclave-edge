import { AlertTriangle, Sparkles } from "lucide-react";
import { Button } from "../ui/Button";
import type { SearchFilters } from "./search-types";
import { useSearchController } from "./useSearchController";
import { ThinkingState } from "../affectui/thinking-state/thinking-state";

export const WARN_BANNER_CLS =
  "flex items-center justify-between gap-2 rounded-[10px] border border-[var(--warn-line)] bg-[var(--warn-bg)] px-3.5 py-2 text-[12.5px] text-[var(--warn-ink)]";
type SearchErrorNoticeProps = {
  setFilter: <K extends keyof SearchFilters>(key: K, value: SearchFilters[K]) => void;
  error: string;
  searchController: ReturnType<typeof useSearchController>;
};
export function SearchErrorNotice({ setFilter, error, searchController }: SearchErrorNoticeProps) {
  const { setError, permissionLost, setPermissionLost, setRetryTick } = searchController;

  return (
    <div className="alert-box flex flex-wrap items-center justify-between gap-2.5" role="alert">
      <span className="inline-flex items-center gap-[7px]">
        <AlertTriangle size={15} />
        {error}
      </span>
      <div className="flex gap-2">
        {permissionLost === "space" && (
          <Button
            size="sm"
            variant="outline"
            onClick={() => {
              setFilter("spaceId", "");
              setPermissionLost(null);
              setError(null);
            }}
          >
            Search all spaces
          </Button>
        )}
        {permissionLost !== "denied" && (
          <Button size="sm" variant="outline" onClick={() => setRetryTick((t) => t + 1)}>
            Retry
          </Button>
        )}
      </div>
    </div>
  );
}
export function SearchingNotice() {
  return (
    <div className="page-empty">
      <ThinkingState
        status="thinking"
        title="Searching"
        showTimer={false}
        collapsible={false}
        steps={[
          {
            id: "search-all",
            kind: "search",
            label: "Searching across your spaces and files",
            status: "active",
          },
        ]}
      />
    </div>
  );
}
type NoSearchResultsProps = {
  onAskAgent: ((prompt: string) => void) | undefined;
  clearAllFilters: () => void;
  hasActiveFilters: boolean;
  plainQuery: string;
};
export function NoSearchResults({
  onAskAgent,
  clearAllFilters,
  hasActiveFilters,
  plainQuery,
}: NoSearchResultsProps) {
  return (
    <div className="page-empty" data-testid="search-no-results">
      <h2>No matching results</h2>
      <p>Nothing matched in the spaces you can access. Try broader terms or fewer filters.</p>
      <div className="flex flex-wrap justify-center gap-2">
        {hasActiveFilters && (
          <Button size="sm" variant="outline" onClick={clearAllFilters}>
            Clear filters
          </Button>
        )}
        {plainQuery && onAskAgent && (
          <Button size="sm" variant="accent" onClick={() => onAskAgent(plainQuery)}>
            <Sparkles size={13} />
            Ask the agent instead
          </Button>
        )}
      </div>
    </div>
  );
}
