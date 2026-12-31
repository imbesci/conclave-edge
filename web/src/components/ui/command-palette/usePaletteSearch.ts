import type { Space } from "@/lib/api";
import {
  detectFilterToken,
  buildLocalFilterSuggestions,
  type ActiveFilterToken,
} from "@/lib/search/filter-suggestions";
import { searchApi } from "@/lib/search/search-api";
import { type SearchResponse, type SearchPersonSuggestion } from "@/lib/search/search-types";
import {
  type RefObject,
  type Dispatch,
  type SetStateAction,
  useState,
  useEffect,
  useMemo,
  useCallback,
} from "react";
import type { CommandPaletteProps } from "./command-palette-types";

type UsePaletteSearchOptions = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  spaces: Space[];
  recentSpaceIds: string[];
  inputRef: RefObject<HTMLInputElement | null>;
  searchSeqRef: RefObject<number>;
  peopleSeqRef: RefObject<number>;
  cbRef: RefObject<CommandPaletteProps>;
  query: string;
  setQuery: Dispatch<SetStateAction<string>>;
  scopedSpace: Space | null;
  setScopedSpace: Dispatch<SetStateAction<Space | null>>;
  setSelectedKey: Dispatch<SetStateAction<string>>;
};

type UsePaletteResultsOptions = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  spaces: Space[];
  inputRef: RefObject<HTMLInputElement | null>;
  searchSeqRef: RefObject<number>;
  peopleSeqRef: RefObject<number>;
  cbRef: RefObject<CommandPaletteProps>;
  query: string;
  setQuery: Dispatch<SetStateAction<string>>;
  scopedSpace: Space | null;
  setScopedSpace: Dispatch<SetStateAction<Space | null>>;
  setSelectedKey: Dispatch<SetStateAction<string>>;
  setResponse: Dispatch<SetStateAction<SearchResponse | null>>;
};

type UsePaletteFetchingOptions = {
  options: UsePaletteResultsOptions;
  setSearching: Dispatch<SetStateAction<boolean>>;
  setSearchError: Dispatch<SetStateAction<string | null>>;
  retryTick: number;
  peopleSuggestions: SearchPersonSuggestion[];
  setPeopleSuggestions: Dispatch<SetStateAction<SearchPersonSuggestion[]>>;
};

type UsePaletteRequestsOptions = {
  options: UsePaletteFetchingOptions["options"];
  setSearching: Dispatch<SetStateAction<boolean>>;
  setSearchError: Dispatch<SetStateAction<string | null>>;
  retryTick: number;
  peopleSuggestions: SearchPersonSuggestion[];
  trimmed: string;
  activeFilter: ActiveFilterToken | null;
};

function usePaletteRequests({
  options,
  setSearching,
  setSearchError,
  retryTick,
  peopleSuggestions,
  trimmed,
  activeFilter,
}: UsePaletteRequestsOptions) {
  const { open, spaces, searchSeqRef, cbRef, scopedSpace, setScopedSpace, setResponse } = options;
  const filterSuggestions = useMemo(
    () => (activeFilter ? buildLocalFilterSuggestions(activeFilter, spaces, peopleSuggestions) : []),
    [activeFilter, spaces, peopleSuggestions],
  );

  useEffect(() => {
    if (!open) return;
    const stripped = trimmed.replace(/(?:^|\s)(?:in|from|type|before|after|on):$/i, "").trim();
    if ((!trimmed && !scopedSpace) || (!stripped && !scopedSpace)) {
      setResponse(null);
      if (!trimmed && !scopedSpace) setSearchError(null);
      setSearching(false);
      return;
    }
    const seq = ++searchSeqRef.current;
    const ctrl = new AbortController();
    setSearching(true);
    setSearchError(null);
    const timer = window.setTimeout(() => {
      void searchApi
        .search({ q: trimmed, space_id: scopedSpace?.space_id ?? null, limit: 5 }, ctrl.signal)
        .then((res) => {
          if (searchSeqRef.current === seq) {
            setResponse(res);
            setSearching(false);
          }
        })
        .catch((err: { status?: number; message?: string }) => {
          if (ctrl.signal.aborted || searchSeqRef.current !== seq) return;
          setSearching(false);
          if (err?.status === 401) {
            setSearchError("Your session has expired. Sign in again to search.");
            cbRef.current.onAuthExpired?.();
          } else if (err?.status === 404 && scopedSpace) {
            setScopedSpace(null);
            setSearchError("That space is no longer available.");
          } else {
            setSearchError(err?.message || "Search could not be completed.");
          }
        });
    }, 150);
    return () => {
      window.clearTimeout(timer);
      ctrl.abort();
    };
  }, [open, trimmed, scopedSpace, retryTick]);
  return filterSuggestions;
}

function usePaletteFetching({
  options,
  setSearching,
  setSearchError,
  retryTick,
  peopleSuggestions,
  setPeopleSuggestions,
}: UsePaletteFetchingOptions) {
  const { open, inputRef, peopleSeqRef, query, setQuery, setScopedSpace, setSelectedKey, setResponse } =
    options;
  useEffect(() => {
    if (!open) return;
    setQuery("");
    setScopedSpace(null);
    setResponse(null);
    setSearchError(null);
    setSearching(false);
    setSelectedKey("");
    window.setTimeout(() => inputRef.current?.focus(), 0);
  }, [open]);

  const trimmed = query.trim();
  const activeFilter = useMemo(() => detectFilterToken(query), [query]);

  useEffect(() => {
    if (!open || activeFilter?.op !== "from") return setPeopleSuggestions([]);
    const seq = ++peopleSeqRef.current;
    const ctrl = new AbortController();
    const timer = window.setTimeout(() => {
      void searchApi
        .suggestPeople(activeFilter.prefix, 6, ctrl.signal)
        .then((rows) => {
          if (peopleSeqRef.current === seq) setPeopleSuggestions(rows);
        })
        .catch(() => undefined);
    }, 90);
    return () => {
      window.clearTimeout(timer);
      ctrl.abort();
    };
  }, [open, activeFilter?.op, activeFilter?.prefix]);

  const filterSuggestions = usePaletteRequests({
    options,
    setSearching,
    setSearchError,
    retryTick,
    peopleSuggestions,
    trimmed,
    activeFilter,
  });

  return { trimmed, activeFilter, filterSuggestions };
}

function usePaletteResults(options: UsePaletteResultsOptions) {
  const { open, onOpenChange } = options;
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [retryTick, setRetryTick] = useState(0);
  const [peopleSuggestions, setPeopleSuggestions] = useState<SearchPersonSuggestion[]>([]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        onOpenChange(!open);
      } else if (e.key === "Escape" && open) {
        e.preventDefault();
        onOpenChange(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onOpenChange]);

  const { trimmed, activeFilter, filterSuggestions } = usePaletteFetching({
    options,
    setSearching,
    setSearchError,
    retryTick,
    peopleSuggestions,
    setPeopleSuggestions,
  });

  const closeAnd = useCallback(
    (fn: () => void) => {
      onOpenChange(false);
      fn();
    },
    [onOpenChange],
  );
  return { searching, searchError, setRetryTick, trimmed, activeFilter, filterSuggestions, closeAnd };
}

export function usePaletteSearch({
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
}: UsePaletteSearchOptions) {
  const [response, setResponse] = useState<SearchResponse | null>(null);
  const { searching, searchError, setRetryTick, trimmed, activeFilter, filterSuggestions, closeAnd } =
    usePaletteResults({
      open,
      onOpenChange,
      spaces,
      inputRef,
      searchSeqRef,
      peopleSeqRef,
      cbRef,
      query,
      setQuery,
      scopedSpace,
      setScopedSpace,
      setSelectedKey,
      setResponse,
    });
  const memberSpaces = useMemo(() => spaces.filter((s) => s.member), [spaces]);
  const recentSpaces = useMemo(() => {
    const byId = new Map(memberSpaces.map((s) => [s.space_id, s]));
    const ordered = recentSpaceIds
      .map((id) => byId.get(id))
      .filter((s): s is Space => Boolean(s && !s.archived_at));
    const seen = new Set(ordered.map((s) => s.space_id));
    const rest = memberSpaces
      .filter((s) => !s.archived_at && !seen.has(s.space_id))
      .sort((a, b) => String(b.last_activity_at || "").localeCompare(String(a.last_activity_at || "")));
    return [...ordered, ...rest].slice(0, 5);
  }, [memberSpaces, recentSpaceIds]);
  return {
    response,
    searching,
    searchError,
    setRetryTick,
    trimmed,
    activeFilter,
    filterSuggestions,
    closeAnd,
    memberSpaces,
    recentSpaces,
  };
}
