import type { SearchGroup, SearchFilterApplied } from "@/lib/search/search-types";
import { type Dispatch, type SetStateAction, type RefObject, useState } from "react";
import { useLoadMoreResults } from "./useLoadMoreResults";

export type UseSearchResultsOptions = {
  onAuthExpired: (() => void) | undefined;
  selectedKind: string;
  spaceId: string;
  personId: string;
  afterDate: string;
  beforeDate: string;
  setGroups: Dispatch<SetStateAction<SearchGroup[]>>;
  trimmed: string;
  hasAnyCriteria: boolean;
  buildPayload: (overrides: { kinds?: string[]; limit: number; cursor?: string }) => {
    kinds?: string[];
    limit: number;
    cursor?: string;
    q: string;
    space_id: string | null;
    person_id: string | null;
    after: string | null;
    before: string | null;
    sort: "best" | "newest";
  };
  seqRef: RefObject<number>;
  setAppliedFilters: Dispatch<SetStateAction<SearchFilterApplied[]>>;
  setProblems: Dispatch<SetStateAction<string[]>>;
};
export function useSearchResults({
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
}: UseSearchResultsOptions): {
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
} {
  const [incomplete, setIncomplete] = useState(false);
  const [loading, setLoading] = useState(false);
  const [loadingMoreKind, setLoadingMoreKind] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [permissionLost, setPermissionLost] = useState<"auth" | "denied" | "space" | null>(null);
  const [hasSearched, setHasSearched] = useState(false);
  const [retryTick, setRetryTick] = useState(0);
  const loadMore = useLoadMoreResults({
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
    setIncomplete,
    setLoading,
    loadingMoreKind,
    setLoadingMoreKind,
    setError,
    setPermissionLost,
    setHasSearched,
    retryTick,
  });
  return {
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
  };
}
