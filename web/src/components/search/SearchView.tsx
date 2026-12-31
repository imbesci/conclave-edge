import { AlertTriangle, Search, Sparkles } from "lucide-react";
import { type RefObject, useEffect, useState } from "react";

import { ThinkingState } from "@/components/affectui/thinking-state/thinking-state";
import { type Person, type Space } from "@/lib/api";
import type { AppRoute } from "@/lib/navigation/route-types";
import { stripFilterTokens } from "@/lib/search/filter-suggestions";
import { type SearchGroup } from "@/lib/search/search-types";
import { Page } from "../ui/Page";
import { Button } from "../ui/Button";
import "./search.css";
import { SearchResultGroups } from "./SearchResultGroups";
import { SearchFilterBar } from "./SearchFilterBar";
import type { SearchFilters } from "./search-types";
import { useSearchSuggestions } from "./useSearchSuggestions";
import { useSearchNavigation } from "./useSearchNavigation";
import { SearchBox } from "./SearchBox";
import { useSearchController } from "./useSearchController";

type SearchViewProps = {
  me: Person;
  spaces: Space[];
  initialQuery?: string;
  initialPersonId?: string;
  initialSpaceId?: string;
  openedCount?: number;
  navigate: (route: AppRoute, replace?: boolean) => void;
  onAskAgent?: (prompt: string) => void;
  onAuthExpired?: () => void;
};

const EXAMPLE_QUERIES = [
  { label: "Agent answers", q: "from:agent" },
  { label: "Uploaded files", q: "type:file" },
  { label: "Pinned notes", q: "type:note" },
  { label: "Recent week", q: "after:7d" },
];

const WARN_BANNER_CLS =
  "flex items-center justify-between gap-2 rounded-[10px] border border-[var(--warn-line)] bg-[var(--warn-bg)] px-3.5 py-2 text-[12.5px] text-[var(--warn-ink)]";

type SearchMemory = SearchFilters & {
  key: string;
  owner: string;
  groups: SearchGroup[];
};

let lastSearch: SearchMemory | null = null;

type SearchErrorNoticeProps = {
  setFilter: <K extends keyof SearchFilters>(key: K, value: SearchFilters[K]) => void;
  error: string;
  searchController: ReturnType<typeof useSearchController>;
};

function SearchErrorNotice({ setFilter, error, searchController }: SearchErrorNoticeProps) {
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

type SearchStartProps = {
  setFilter: <K extends keyof SearchFilters>(key: K, value: SearchFilters[K]) => void;
  inputRef: RefObject<HTMLInputElement | null>;
};

function SearchStart({ setFilter, inputRef }: SearchStartProps) {
  return (
    <div className="page-empty">
      <Search size={22} />
      <h2>Search everything you can open</h2>
      <p>
        Messages, answers, files, notes, skills and people. Put exact phrases in quotes, or start with one of
        these.
      </p>
      <div className="mt-1 flex flex-wrap items-center justify-center gap-2">
        {EXAMPLE_QUERIES.map((ex) => (
          <button
            key={ex.q}
            type="button"
            className="chip"
            onClick={() => {
              setFilter("query", ex.q);
              inputRef.current?.focus();
            }}
          >
            <span>{ex.label}</span>
            <span className="lbl">{ex.q}</span>
          </button>
        ))}
      </div>
    </div>
  );
}

function SearchingNotice() {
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

function NoSearchResults({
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

export function SearchView({
  me,
  spaces,
  initialQuery = "",
  initialPersonId = "",
  initialSpaceId = "",
  openedCount = 0,
  navigate,
  onAskAgent,
  onAuthExpired,
}: SearchViewProps) {
  const openedAs = JSON.stringify([openedCount, initialPersonId, initialSpaceId]);
  const [saved] = useState<SearchMemory | null>(() =>
    lastSearch && lastSearch.key === openedAs && lastSearch.owner === me.principal_id ? lastSearch : null,
  );
  const [filters, setFilters] = useState<SearchFilters>(() => ({
    query: saved?.query ?? initialQuery,
    kind: saved?.kind ?? "",
    spaceId: saved?.spaceId ?? initialSpaceId,
    personId: saved?.personId ?? initialPersonId,
    after: saved?.after ?? "",
    before: saved?.before ?? "",
    sort: saved?.sort ?? "best",
  }));
  const setFilter = <K extends keyof SearchFilters>(key: K, value: SearchFilters[K]) =>
    setFilters((prev) => ({ ...prev, [key]: value }));
  const {
    query,
    kind: selectedKind,
    spaceId,
    personId,
    after: afterDate,
    before: beforeDate,
    sort,
  } = filters;
  const [groups, setGroups] = useState<SearchGroup[]>(saved?.groups ?? []);
  useEffect(() => {
    lastSearch = { key: openedAs, owner: me.principal_id, ...filters, groups };
  }, [openedAs, me.principal_id, filters, groups]);
  const searchSuggestions = useSearchSuggestions(spaces, query);
  const { inputRef, peopleOptions, memberSpaces, activeFilter, suggestions } = searchSuggestions;
  const [suggestIdx, setSuggestIdx] = useState(0);
  useEffect(() => setSuggestIdx(0), [suggestions.length, activeFilter?.op, activeFilter?.prefix]);
  const trimmed = query.trim();
  const hasAnyCriteria = Boolean(trimmed || selectedKind || spaceId || personId || afterDate || beforeDate);
  const searchController = useSearchController({
    onAuthExpired,
    setFilters,
    selectedKind,
    spaceId,
    personId,
    afterDate,
    beforeDate,
    sort,
    setGroups,
    trimmed,
    hasAnyCriteria,
  });
  const {
    problems,
    incomplete,
    loading,
    error,
    hasSearched,
    setRetryTick,
    clearAllFilters,
    hasActiveFilters,
  } = searchController;
  const { openHit, pickSuggestion, handleInputKeyDown } = useSearchNavigation({
    navigate,
    setFilters,
    searchSuggestions,
    suggestIdx,
    setSuggestIdx,
  });
  const plainQuery = stripFilterTokens(trimmed);
  return (
    <Page
      title="Search"
      testId="conclave-search-view"
      actions={
        plainQuery &&
        onAskAgent && (
          <Button
            size="sm"
            variant="outline"
            className="max-w-full min-w-0"
            onClick={() => onAskAgent(plainQuery)}
          >
            <Sparkles size={13} className="shrink-0" />
            <span className="truncate">
              Ask agent about “{plainQuery.slice(0, 32)}
              {plainQuery.length > 32 ? "…" : ""}”
            </span>
          </Button>
        )
      }
    >
      <SearchBox
        setFilter={setFilter}
        query={query}
        groups={groups}
        searchSuggestions={searchSuggestions}
        suggestIdx={suggestIdx}
        loading={loading}
        setRetryTick={setRetryTick}
        pickSuggestion={pickSuggestion}
        handleInputKeyDown={handleInputKeyDown}
      />

      <SearchFilterBar
        me={me}
        setFilter={setFilter}
        selectedKind={selectedKind}
        spaceId={spaceId}
        personId={personId}
        afterDate={afterDate}
        beforeDate={beforeDate}
        sort={sort}
        peopleOptions={peopleOptions}
        memberSpaces={memberSpaces}
        searchController={searchController}
      />

      {error && <SearchErrorNotice setFilter={setFilter} error={error} searchController={searchController} />}

      {!error && problems.length > 0 && (
        <div className={WARN_BANNER_CLS} role="status">
          <span>{problems.join(" ")}</span>
        </div>
      )}

      {!error && incomplete && (
        <div className={WARN_BANNER_CLS} role="status">
          <span>
            Some sources took too long to finish. Narrow your search by space, type, or date for complete
            results.
          </span>
        </div>
      )}

      {!hasAnyCriteria && !loading && <SearchStart setFilter={setFilter} inputRef={inputRef} />}

      {loading && groups.length === 0 && <SearchingNotice />}

      {hasAnyCriteria && hasSearched && !loading && !error && groups.length === 0 && (
        <NoSearchResults
          onAskAgent={onAskAgent}
          clearAllFilters={clearAllFilters}
          hasActiveFilters={hasActiveFilters}
          plainQuery={plainQuery}
        />
      )}

      <SearchResultGroups
        setFilter={setFilter}
        selectedKind={selectedKind}
        sort={sort}
        groups={groups}
        searchController={searchController}
        openHit={openHit}
      />
    </Page>
  );
}
