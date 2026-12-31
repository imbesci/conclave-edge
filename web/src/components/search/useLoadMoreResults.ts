import type { SearchRequest } from "./search-types";
import { searchApi } from "@/lib/search/search-api";
import { type SearchGroup, type SearchFilterApplied } from "@/lib/search/search-types";
import { type Dispatch, type SetStateAction, type RefObject, useEffect, useCallback } from "react";

type UseLoadMoreResultsOptions = {
  onAuthExpired: (() => void) | undefined;
  selectedKind: string;
  spaceId: string;
  personId: string;
  afterDate: string;
  beforeDate: string;
  setGroups: Dispatch<SetStateAction<SearchGroup[]>>;
  trimmed: string;
  hasAnyCriteria: boolean;
  buildPayload: (overrides: { kinds?: string[]; limit: number; cursor?: string }) => SearchRequest;
  seqRef: RefObject<number>;
  setAppliedFilters: Dispatch<SetStateAction<SearchFilterApplied[]>>;
  setProblems: Dispatch<SetStateAction<string[]>>;
  setIncomplete: Dispatch<SetStateAction<boolean>>;
  setLoading: Dispatch<SetStateAction<boolean>>;
  loadingMoreKind: string | null;
  setLoadingMoreKind: Dispatch<SetStateAction<string | null>>;
  setError: Dispatch<SetStateAction<string | null>>;
  setPermissionLost: Dispatch<SetStateAction<"space" | "auth" | "denied" | null>>;
  setHasSearched: Dispatch<SetStateAction<boolean>>;
  retryTick: number;
};

function useSearchRequest({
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
  setLoadingMoreKind,
  setError,
  setPermissionLost,
  setHasSearched,
  retryTick,
}: UseLoadMoreResultsOptions) {
  useEffect(() => {
    const seq = ++seqRef.current;
    setLoadingMoreKind(null);
    if (!hasAnyCriteria) {
      setGroups([]);
      setAppliedFilters([]);
      setProblems([]);
      setIncomplete(false);
      setError(null);
      setPermissionLost(null);
      setLoading(false);
      setHasSearched(false);
      return;
    }
    const stripped = trimmed.replace(/(?:^|\s)(?:in|from|type|before|after|on):$/i, "").trim();
    if (!stripped && !selectedKind && !spaceId && !personId && !afterDate && !beforeDate) {
      setLoading(false);
      return;
    }

    const ctrl = new AbortController();
    setLoading(true);
    setError(null);
    setPermissionLost(null);

    const timer = window.setTimeout(() => {
      void searchApi
        .search(
          buildPayload({ kinds: selectedKind ? [selectedKind] : undefined, limit: selectedKind ? 20 : 8 }),
          ctrl.signal,
        )
        .then((res) => {
          if (seqRef.current !== seq) return;
          setGroups(res.groups);
          setAppliedFilters(res.filters);
          setProblems(res.problems);
          setIncomplete(res.incomplete);
          setLoading(false);
          setHasSearched(true);
        })
        .catch((err: any) => {
          if (ctrl.signal.aborted || seqRef.current !== seq) return;
          setLoading(false);
          setHasSearched(true);
          if (err?.status === 401) {
            setPermissionLost("auth");
            setError("Your session has expired. Sign in again to continue searching.");
            onAuthExpired?.();
          } else if (err?.status === 403) {
            setPermissionLost("denied");
            setError("Your account does not currently have access to search.");
          } else if (err?.status === 404 && spaceId) {
            setPermissionLost("space");
            setError("That space is not available.");
          } else {
            setError((err as Error).message || "Search could not be completed.");
          }
        });
    }, 180);

    return () => {
      window.clearTimeout(timer);
      ctrl.abort();
    };
  }, [
    hasAnyCriteria,
    trimmed,
    selectedKind,
    spaceId,
    personId,
    afterDate,
    beforeDate,
    buildPayload,
    retryTick,
    onAuthExpired,
  ]);
}

export function useLoadMoreResults(options: UseLoadMoreResultsOptions) {
  const {
    onAuthExpired,
    setGroups,
    buildPayload,
    seqRef,
    setIncomplete,
    loadingMoreKind,
    setLoadingMoreKind,
    setError,
    setPermissionLost,
  } = options;
  useSearchRequest(options);
  const loadMore = useCallback(
    async (group: SearchGroup) => {
      if (!group.next || loadingMoreKind) return;
      const seq = seqRef.current;
      setLoadingMoreKind(group.kind);
      setError(null);
      try {
        const res = await searchApi.search(
          buildPayload({ kinds: [group.kind], limit: 20, cursor: group.next }),
        );
        if (seqRef.current !== seq) return;
        const nextGroup = res.groups.find((g) => g.kind === group.kind);
        setGroups((prev) =>
          prev.map((g) => {
            if (g.kind !== group.kind) return g;
            if (!nextGroup) return { ...g, next: null };
            const seen = new Set(g.items.map((i) => i.id));
            return {
              ...g,
              items: [...g.items, ...nextGroup.items.filter((i) => !seen.has(i.id))],
              next: nextGroup.next,
              more_by_date: nextGroup.more_by_date,
            };
          }),
        );
        if (res.incomplete) setIncomplete(true);
      } catch (err: any) {
        if (seqRef.current !== seq) return;
        if (err?.status === 401) {
          setPermissionLost("auth");
          setError("Your session has expired. Sign in again to continue searching.");
          onAuthExpired?.();
        } else {
          setError((err as Error).message || "Could not load more results.");
        }
      } finally {
        if (seqRef.current === seq) setLoadingMoreKind(null);
      }
    },
    [buildPayload, loadingMoreKind, onAuthExpired],
  );
  return loadMore;
}
