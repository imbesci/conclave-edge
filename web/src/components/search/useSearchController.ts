import type { SearchGroup, SearchFilterApplied, SearchResponse } from "@/lib/search/search-types";
import { type Dispatch, type SetStateAction, useCallback, useState, useRef } from "react";
import type { SearchFilters } from "./search-types";
import { useSearchResults } from "./useSearchResults";

type UseSearchControllerOptions = {
  onAuthExpired: (() => void) | undefined;
  setFilters: Dispatch<SetStateAction<SearchFilters>>;
  selectedKind: string;
  spaceId: string;
  personId: string;
  afterDate: string;
  beforeDate: string;
  sort: "best" | "newest";
  setGroups: Dispatch<SetStateAction<SearchGroup[]>>;
  trimmed: string;
  hasAnyCriteria: boolean;
};

function useFilterReset(
  setFilters: Dispatch<SetStateAction<SearchFilters>>,
  setError: Dispatch<SetStateAction<string | null>>,
  setPermissionLost: Dispatch<SetStateAction<"space" | "denied" | "auth" | null>>,
) {
  const clearAllFilters = () => {
    setFilters((prev) => ({
      query: prev.query,
      kind: "",
      spaceId: "",
      personId: "",
      after: "",
      before: "",
      sort: "best",
    }));
    setPermissionLost(null);
    setError(null);
  };
  return clearAllFilters;
}

export function useSearchController({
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
}: UseSearchControllerOptions): {
  problems: string[];
  appliedFilters: SearchFilterApplied[];
  incomplete: boolean;
  loading: boolean;
  loadingMoreKind: string | null;
  error: string | null;
  setError: Dispatch<SetStateAction<string | null>>;
  permissionLost: "space" | "denied" | "auth" | null;
  setPermissionLost: Dispatch<SetStateAction<"space" | "denied" | "auth" | null>>;
  hasSearched: boolean;
  setRetryTick: Dispatch<SetStateAction<number>>;
  loadMore: (group: SearchGroup) => Promise<void>;
  clearAllFilters: () => void;
  hasActiveFilters: boolean;
} {
  const buildPayload = useCallback(
    (overrides: { kinds?: string[]; limit: number; cursor?: string }) => ({
      q: trimmed,
      space_id: spaceId || null,
      person_id: personId || null,
      after: afterDate || null,
      before: beforeDate || null,
      sort,
      ...overrides,
    }),
    [trimmed, spaceId, personId, afterDate, beforeDate, sort],
  );
  const [problems, setProblems] = useState<string[]>([]);
  const seqRef = useRef(0);
  const [appliedFilters, setAppliedFilters] = useState<SearchResponse["filters"]>([]);
  const {
    incomplete,
    loading,
    loadingMoreKind,
    error,
    setError,
    permissionLost,
    setPermissionLost,
    hasSearched,
    setRetryTick,
    loadMore,
  } = useSearchResults({
    onAuthExpired,
    selectedKind,
    spaceId,
    personId,
    afterDate,
    beforeDate,
    setGroups,
    trimmed,
    hasAnyCriteria,
    buildPayload,
    seqRef,
    setAppliedFilters,
    setProblems,
  });
  const clearAllFilters = useFilterReset(setFilters, setError, setPermissionLost);
  const hasActiveFilters = Boolean(
    selectedKind || spaceId || personId || afterDate || beforeDate || sort !== "best",
  );
  return {
    problems,
    appliedFilters,
    incomplete,
    loading,
    loadingMoreKind,
    error,
    setError,
    permissionLost,
    setPermissionLost,
    hasSearched,
    setRetryTick,
    loadMore,
    clearAllFilters,
    hasActiveFilters,
  };
}
