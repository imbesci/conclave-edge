import { Search, Sparkles } from "lucide-react";
import { type RefObject, useEffect, useState } from "react";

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
import { NoSearchResults, SearchErrorNotice, SearchingNotice, WARN_BANNER_CLS } from "./SearchNotices";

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

type SearchMemory = SearchFilters & {
  key: string;
  owner: string;
  groups: SearchGroup[];
};

let lastSearch: SearchMemory | null = null;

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

type UseSearchFiltersOptions = {
  me: Person;
  spaces: Space[];
  initialQuery: string;
  initialPersonId: string;
  initialSpaceId: string;
  openedCount: number;
};

function useSearchFilters({
  me,
  spaces,
  initialQuery,
  initialPersonId,
  initialSpaceId,
  openedCount,
}: UseSearchFiltersOptions) {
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
  const { query, kind: selectedKind, spaceId, personId, after: afterDate, before: beforeDate } = filters;
  const [groups, setGroups] = useState<SearchGroup[]>(saved?.groups ?? []);
  useEffect(() => {
    lastSearch = { key: openedAs, owner: me.principal_id, ...filters, groups };
  }, [openedAs, me.principal_id, filters, groups]);
  const searchSuggestions = useSearchSuggestions(spaces, query);
  const { activeFilter, suggestions } = searchSuggestions;
  const [suggestIdx, setSuggestIdx] = useState(0);
  useEffect(() => setSuggestIdx(0), [suggestions.length, activeFilter?.op, activeFilter?.prefix]);
  const trimmed = query.trim();
  const hasAnyCriteria = Boolean(trimmed || selectedKind || spaceId || personId || afterDate || beforeDate);
  return {
    filters,
    setFilters,
    setFilter,
    groups,
    setGroups,
    searchSuggestions,
    suggestIdx,
    setSuggestIdx,
    trimmed,
    hasAnyCriteria,
  };
}

type SearchPageProps = {
  props: SearchViewProps;
  searchFilters: ReturnType<typeof useSearchFilters>;
  searchController: ReturnType<typeof useSearchController>;
  searchNavigation: ReturnType<typeof useSearchNavigation>;
  plainQuery: string;
};

type AskAgentButtonProps = { plainQuery: string; onAskAgent: (prompt: string) => void };

function AskAgentButton({ plainQuery, onAskAgent }: AskAgentButtonProps) {
  return (
    <Button size="sm" variant="outline" className="max-w-full min-w-0" onClick={() => onAskAgent(plainQuery)}>
      <Sparkles size={13} className="shrink-0" />
      <span className="truncate">
        Ask agent about “{plainQuery.slice(0, 32)}
        {plainQuery.length > 32 ? "…" : ""}”
      </span>
    </Button>
  );
}

type SearchInputProps = {
  searchFilters: SearchPageProps["searchFilters"];
  searchController: SearchPageProps["searchController"];
  searchNavigation: SearchPageProps["searchNavigation"];
  query: string;
};

function SearchInput({ searchFilters, searchController, searchNavigation, query }: SearchInputProps) {
  const { setFilter, groups, searchSuggestions, suggestIdx } = searchFilters;
  const { loading, setRetryTick } = searchController;
  const { pickSuggestion, handleInputKeyDown } = searchNavigation;
  return (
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
  );
}

type SearchFilterRowProps = {
  searchController: ReturnType<typeof useSearchController>;
  filters: SearchPageProps["searchFilters"]["filters"];
  setFilter: <K extends keyof SearchFilters>(key: K, value: SearchFilters[K]) => void;
  searchSuggestions: SearchPageProps["searchFilters"]["searchSuggestions"];
  me: Person;
};

function SearchFilterRow({
  searchController,
  filters,
  setFilter,
  searchSuggestions,
  me,
}: SearchFilterRowProps) {
  const { kind: selectedKind, spaceId, personId, after: afterDate, before: beforeDate, sort } = filters;
  const { peopleOptions, memberSpaces } = searchSuggestions;
  return (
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
  );
}

function SearchPage({
  props,
  searchFilters,
  searchController,
  searchNavigation,
  plainQuery,
}: SearchPageProps) {
  const { filters, setFilter, groups, searchSuggestions, hasAnyCriteria } = searchFilters;
  const { me, onAskAgent } = props;
  const { query, kind: selectedKind, sort } = filters;
  const { inputRef } = searchSuggestions;
  const { problems, incomplete, loading, error, hasSearched, clearAllFilters, hasActiveFilters } =
    searchController;
  const { openHit } = searchNavigation;
  return (
    <Page
      title="Search"
      testId="conclave-search-view"
      actions={plainQuery && onAskAgent && <AskAgentButton plainQuery={plainQuery} onAskAgent={onAskAgent} />}
    >
      <SearchInput
        searchFilters={searchFilters}
        searchController={searchController}
        searchNavigation={searchNavigation}
        query={query}
      />

      <SearchFilterRow
        searchController={searchController}
        filters={filters}
        setFilter={setFilter}
        searchSuggestions={searchSuggestions}
        me={me}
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

export function SearchView(props: SearchViewProps) {
  const {
    me,
    spaces,
    initialQuery = "",
    initialPersonId = "",
    initialSpaceId = "",
    openedCount = 0,
    navigate,
    onAuthExpired,
  } = props;
  const searchFilters = useSearchFilters({
    me,
    spaces,
    initialQuery,
    initialPersonId,
    initialSpaceId,
    openedCount,
  });
  const {
    filters,
    setFilters,
    setGroups,
    searchSuggestions,
    suggestIdx,
    setSuggestIdx,
    trimmed,
    hasAnyCriteria,
  } = searchFilters;
  const { kind: selectedKind, spaceId, personId, after: afterDate, before: beforeDate, sort } = filters;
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
  const searchNavigation = useSearchNavigation({
    navigate,
    setFilters,
    searchSuggestions,
    suggestIdx,
    setSuggestIdx,
  });
  const plainQuery = stripFilterTokens(trimmed);
  return (
    <SearchPage
      props={props}
      searchFilters={searchFilters}
      searchController={searchController}
      searchNavigation={searchNavigation}
      plainQuery={plainQuery}
    />
  );
}
