import {
  AlertTriangle,
  Archive,
  Bot,
  Calculator,
  FileText,
  Hash,
  Loader2,
  Lock,
  MessageSquare,
  Pin,
  Radar,
  RotateCcw,
  Search,
  Shapes,
  Sparkles,
  Table2,
  User,
  Wand2,
  X,
  type LucideIcon,
} from "lucide-react";
import {
  type Dispatch,
  type RefObject,
  type SetStateAction,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";

import { ThinkingState } from "@/components/affectui/thinking-state";
import { api, type Person, type Space } from "@/lib/api";
import type { AppRoute } from "@/lib/router";
import {
  type ActiveFilterToken,
  applyFilterSuggestion,
  buildLocalFilterSuggestions,
  detectFilterToken,
  hitHref,
  hrefToRoute,
  SEARCH_KIND_OPTIONS,
  searchApi,
  searchDate,
  type SearchFilterApplied,
  splitHighlight,
  stripFilterTokens,
  type FilterSuggestion,
  type SearchGroup,
  type SearchHit,
  type SearchPersonSuggestion,
  type SearchResponse,
} from "@/lib/search";
import { cn } from "@/lib/utils";
import { Page } from "../ui/Page";
import { Badge, Button } from "../ui/primitives";
import "./search.css";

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

const KIND_ICONS: Record<string, LucideIcon> = {
  file: FileText,
  grid: Table2,
  monitor: Radar,
  scenario: Calculator,
  diagram: Shapes,
  answer: Bot,
  message: MessageSquare,
  note: Pin,
  skill: Wand2,
  person: User,
  room: Lock,
};

const EXAMPLE_QUERIES = [
  { label: "Agent answers", q: "from:agent" },
  { label: "Uploaded files", q: "type:file" },
  { label: "Pinned notes", q: "type:note" },
  { label: "Recent week", q: "after:7d" },
];

const FIELD_CLS =
  "inline-flex items-center gap-1.5 whitespace-nowrap text-[12px] text-[var(--muted-text)] max-sm:flex max-sm:flex-col max-sm:items-stretch max-sm:gap-[3px] max-sm:min-w-0";
const CTRL_CLS =
  "h-8 max-w-[195px] rounded-lg border border-[var(--line-strong)] bg-[var(--card)] px-[9px] text-[13px] text-[var(--text)] focus:border-[var(--brand-accent)] focus:shadow-[0_0_0_2px_var(--accent-bg)] focus:outline-none max-sm:w-full max-sm:max-w-full max-sm:min-w-0";
const WARN_BANNER_CLS =
  "flex items-center justify-between gap-2 rounded-[10px] border border-[var(--warn-line)] bg-[var(--warn-bg)] px-3.5 py-2 text-[12.5px] text-[var(--warn-ink)]";

function HighlightText({ text, ranges }: { text: string; ranges?: [number, number][] | null }) {
  return (
    <>
      {splitHighlight(text, ranges).map((p, i) =>
        p.hit ? (
          <mark key={i} className="search-hit">
            {p.text}
          </mark>
        ) : (
          <span key={i}>{p.text}</span>
        ),
      )}
    </>
  );
}

function KindIcon({ kind }: { kind: string }) {
  const Icon = KIND_ICONS[kind] ?? Search;
  return <Icon size={14} />;
}

type SearchFilters = {
  query: string;
  kind: string;
  spaceId: string;
  personId: string;
  after: string;
  before: string;
  sort: "best" | "newest";
};

type SearchMemory = SearchFilters & {
  key: string;
  owner: string;
  groups: SearchGroup[];
};

let lastSearch: SearchMemory | null = null;

function useSearchSuggestions(spaces: Space[], query: string) {
  const inputRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    inputRef.current?.focus();
  }, []);
  const [allSpaces, setAllSpaces] = useState<Space[]>(spaces);
  const [peopleOptions, setPeopleOptions] = useState<SearchPersonSuggestion[]>([]);
  useEffect(() => {
    setAllSpaces(spaces);
    let alive = true;
    void api
      .spaces(true)
      .then((list) => alive && setAllSpaces(list))
      .catch(() => undefined);
    void searchApi
      .suggestPeople("", 20)
      .then((list) => alive && setPeopleOptions(list))
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [spaces]);
  const memberSpaces = useMemo(() => allSpaces.filter((s) => s.member), [allSpaces]);
  const activeFilter = useMemo(() => detectFilterToken(query), [query]);
  const peopleSuggestSeqRef = useRef(0);
  const [inlinePeople, setInlinePeople] = useState<SearchPersonSuggestion[]>([]);
  useEffect(() => {
    if (!activeFilter || activeFilter.op !== "from") {
      setInlinePeople([]);
      return;
    }
    const seq = ++peopleSuggestSeqRef.current;
    const ctrl = new AbortController();
    const timer = window.setTimeout(() => {
      void searchApi
        .suggestPeople(activeFilter.prefix, 6, ctrl.signal)
        .then((rows) => peopleSuggestSeqRef.current === seq && setInlinePeople(rows))
        .catch(() => undefined);
    }, 80);
    return () => {
      window.clearTimeout(timer);
      ctrl.abort();
    };
  }, [activeFilter?.op, activeFilter?.prefix]);
  const [suggestOpen, setSuggestOpen] = useState(false);
  const suggestions: FilterSuggestion[] = useMemo(
    () =>
      activeFilter && suggestOpen
        ? buildLocalFilterSuggestions(activeFilter, memberSpaces, inlinePeople)
        : [],
    [activeFilter, suggestOpen, memberSpaces, inlinePeople],
  );
  return { inputRef, peopleOptions, memberSpaces, activeFilter, setSuggestOpen, suggestions };
}

type UseSearchResultsOptions = {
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
  setIncomplete: Dispatch<SetStateAction<boolean>>;
  setLoading: Dispatch<SetStateAction<boolean>>;
  loadingMoreKind: string | null;
  setLoadingMoreKind: Dispatch<SetStateAction<string | null>>;
  setError: Dispatch<SetStateAction<string | null>>;
  setPermissionLost: Dispatch<SetStateAction<"space" | "auth" | "denied" | null>>;
  setHasSearched: Dispatch<SetStateAction<boolean>>;
  retryTick: number;
};

function useLoadMoreResults({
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

function useSearchResults({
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

type UseSearchNavigationOptions = {
  navigate: (route: AppRoute, replace?: boolean) => void;
  setFilters: Dispatch<SetStateAction<SearchFilters>>;
  searchSuggestions: ReturnType<typeof useSearchSuggestions>;
  suggestIdx: number;
  setSuggestIdx: Dispatch<SetStateAction<number>>;
};

function useSearchNavigation({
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

function SearchBox({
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

type SearchFilterBarProps = {
  me: Person;
  setFilter: <K extends keyof SearchFilters>(key: K, value: SearchFilters[K]) => void;
  selectedKind: string;
  spaceId: string;
  personId: string;
  afterDate: string;
  beforeDate: string;
  sort: "best" | "newest";
  peopleOptions: SearchPersonSuggestion[];
  memberSpaces: Space[];
  searchController: ReturnType<typeof useSearchController>;
};

function SearchFilterBar({
  me,
  setFilter,
  selectedKind,
  spaceId,
  personId,
  afterDate,
  beforeDate,
  sort,
  peopleOptions,
  memberSpaces,
  searchController,
}: SearchFilterBarProps) {
  const { appliedFilters, clearAllFilters, hasActiveFilters } = searchController;

  return (
    <div className="flex flex-col gap-2.5">
      <div
        className="-ml-0.5 flex flex-wrap items-center gap-0.5 max-sm:flex-nowrap max-sm:overflow-x-auto max-sm:[-webkit-overflow-scrolling:touch] max-sm:[scrollbar-width:none] max-sm:[&::-webkit-scrollbar]:hidden max-sm:pb-0.5"
        role="tablist"
        aria-label="Filter by content type"
      >
        {[{ kind: "", label: "All" }, ...SEARCH_KIND_OPTIONS].map((opt) => {
          const on = selectedKind === opt.kind;
          return (
            <button
              key={opt.kind || "all"}
              type="button"
              role="tab"
              aria-selected={on}
              className={cn(
                "h-7 max-sm:h-8 shrink-0 whitespace-nowrap cursor-pointer rounded-[7px] border-0 px-2.5 text-[13px] font-medium transition-colors duration-150",
                on
                  ? "bg-[var(--seg)] text-[var(--text)]"
                  : "bg-transparent text-[var(--muted-text)] hover:text-[var(--text)]",
              )}
              onClick={() => setFilter("kind", opt.kind && on ? "" : opt.kind)}
            >
              {opt.label}
            </button>
          );
        })}
      </div>

      <div className="flex flex-wrap items-center gap-2.5 max-sm:grid max-sm:grid-cols-2 max-sm:gap-2">
        <label className={FIELD_CLS}>
          <select
            aria-label="Filter by space"
            className={CTRL_CLS}
            value={spaceId}
            onChange={(e) => setFilter("spaceId", e.target.value)}
          >
            <option value="">All spaces</option>
            {memberSpaces.map((s) => (
              <option key={s.space_id} value={s.space_id}>
                {s.name}
                {s.archived_at ? (s.closed ? " (Closed)" : " (Archived)") : ""}
              </option>
            ))}
          </select>
        </label>

        <label className={FIELD_CLS}>
          <select
            aria-label="Filter by author"
            className={CTRL_CLS}
            value={personId}
            onChange={(e) => setFilter("personId", e.target.value)}
          >
            <option value="">Anyone</option>
            <option value="agent">Agents</option>
            <option value={me.principal_id}>You ({me.display_name})</option>
            {peopleOptions
              .filter((p) => p.principal_id !== me.principal_id)
              .map((p) => (
                <option key={p.principal_id} value={p.principal_id}>
                  {p.display_name}
                </option>
              ))}
            {personId &&
              personId !== "agent" &&
              personId !== me.principal_id &&
              !peopleOptions.some((p) => p.principal_id === personId) && (
                <option value={personId}>{personId}</option>
              )}
          </select>
        </label>

        <label className={FIELD_CLS}>
          <span>After</span>
          <input
            type="date"
            aria-label="After date"
            className={CTRL_CLS}
            value={afterDate}
            onChange={(e) => setFilter("after", e.target.value)}
          />
        </label>

        <label className={FIELD_CLS}>
          <span>Before</span>
          <input
            type="date"
            aria-label="Before date"
            className={CTRL_CLS}
            value={beforeDate}
            onChange={(e) => setFilter("before", e.target.value)}
          />
        </label>

        <label className={FIELD_CLS}>
          <select
            aria-label="Sort results"
            className={CTRL_CLS}
            value={sort}
            onChange={(e) => setFilter("sort", e.target.value as "best" | "newest")}
          >
            <option value="best">Best match</option>
            <option value="newest">Newest first</option>
          </select>
        </label>

        {hasActiveFilters && (
          <Button size="sm" variant="ghost" onClick={clearAllFilters}>
            <RotateCcw size={12} />
            Clear filters
          </Button>
        )}
      </div>

      {appliedFilters.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="lbl text-[11.5px]">Active query filters:</span>
          {appliedFilters.map((f, idx) => (
            <Badge key={`${f.op}-${f.value}-${idx}`} variant="accent">
              {f.op}: {f.label}
            </Badge>
          ))}
        </div>
      )}
    </div>
  );
}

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

type SearchResultGroupsProps = {
  setFilter: <K extends keyof SearchFilters>(key: K, value: SearchFilters[K]) => void;
  selectedKind: string;
  sort: "best" | "newest";
  groups: SearchGroup[];
  searchController: ReturnType<typeof useSearchController>;
  openHit: (e: React.MouseEvent, hit: SearchHit) => void;
};

function SearchResultGroups({
  setFilter,
  selectedKind,
  sort,
  groups,
  searchController,
  openHit,
}: SearchResultGroupsProps) {
  const { loading, loadingMoreKind, loadMore } = searchController;

  return (
    <div className={cn("flex flex-col gap-5 transition-opacity duration-150", loading && "opacity-65")}>
      {groups.map((group) => (
        <section key={group.kind} className="flex flex-col gap-2" aria-label={group.label}>
          <div className="flex items-center justify-between gap-2 border-b border-[var(--line)] pb-1">
            <div className="inline-flex items-center gap-1.5 text-[13px] font-semibold text-[var(--text)]">
              <KindIcon kind={group.kind} />
              <span>{group.label}</span>
            </div>
            {!selectedKind && group.next && (
              <button
                type="button"
                className="link-btn text-[12px]"
                onClick={() => setFilter("kind", group.kind)}
              >
                Only {group.label.toLowerCase()} →
              </button>
            )}
          </div>

          {group.items.map((hit) => {
            const authorLabel = hit.author
              ? hit.author.agent
                ? "Agent"
                : hit.author.name || hit.author.id
              : null;
            const dateLabel = searchDate(hit.created_at);
            const titleNode = hit.title ? (
              <HighlightText text={hit.title} ranges={hit.title_ranges} />
            ) : hit.kind === "answer" ? (
              "Agent answer"
            ) : hit.kind === "message" ? (
              authorLabel || "Message"
            ) : (
              group.label
            );

            return (
              <a
                key={`${hit.kind}:${hit.id}`}
                href={hitHref(hit)}
                className="flex min-w-0 max-w-full flex-col gap-[5px] rounded-[10px] border border-[var(--line)] bg-[var(--card)] px-3.5 py-3 text-[var(--text)] no-underline shadow-[var(--shadow-card)] transition-colors duration-150 hover:border-[var(--brand-accent)] hover:bg-[var(--hover)]"
                data-testid={`search-hit-${hit.kind}`}
                onClick={(e) => openHit(e, hit)}
              >
                <div className="flex min-w-0 flex-wrap items-center gap-[7px]">
                  <span className="text-muted-foreground shrink-0">
                    <KindIcon kind={hit.kind} />
                  </span>
                  <span className="text-[14px] font-semibold text-[var(--text)] [overflow-wrap:anywhere]">
                    {titleNode}
                  </span>
                  {hit.page != null && <Badge variant="accent">Page {hit.page}</Badge>}
                  {hit.pages && hit.pages.length > 0 && (
                    <Badge variant="outline">
                      +{hit.pages.length} more page{hit.pages.length === 1 ? "" : "s"}
                    </Badge>
                  )}
                  {hit.older_version && <Badge variant="warning">Older version</Badge>}
                  {hit.reply && <Badge variant="outline">Thread reply</Badge>}
                  {hit.slug && <Badge variant="outline">/{hit.slug}</Badge>}
                </div>

                {hit.snippet && (
                  <div className="text-[13px] leading-[1.55] text-[var(--soft)] [overflow-wrap:anywhere]">
                    <HighlightText text={hit.snippet} ranges={hit.ranges} />
                  </div>
                )}

                <div className="mt-0.5 flex flex-wrap items-center gap-2 text-[12px] text-[var(--muted-text)]">
                  {hit.space && (
                    <span className="inline-flex min-w-0 max-w-full items-center gap-1">
                      {hit.space.archived ? (
                        <Archive size={11} className="shrink-0" />
                      ) : hit.space.kind === "personal" ? (
                        <User size={11} className="shrink-0" />
                      ) : hit.space.kind === "division" ? (
                        <Hash size={11} className="shrink-0" />
                      ) : (
                        <Lock size={11} className="shrink-0" />
                      )}
                      <span className="truncate" title={hit.space.name}>
                        {hit.space.name}
                      </span>
                      {hit.space.archived && (
                        <Badge variant="outline" className="shrink-0">
                          Archived
                        </Badge>
                      )}
                    </span>
                  )}
                  {authorLabel && <span className="[overflow-wrap:anywhere]">By {authorLabel}</span>}
                  {dateLabel && <span>{dateLabel}</span>}
                </div>
              </a>
            );
          })}

          <div className="mt-0.5 flex flex-wrap items-center gap-2.5">
            {group.next && (
              <Button
                size="sm"
                variant="outline"
                disabled={loadingMoreKind === group.kind}
                onClick={() => void loadMore(group)}
              >
                {loadingMoreKind === group.kind ? (
                  <>
                    <Loader2 size={12} className="animate-spin" /> Loading more…
                  </>
                ) : (
                  `Load more ${group.label.toLowerCase()}`
                )}
              </Button>
            )}
            {!group.next && group.more_by_date && sort === "best" && (
              <button
                type="button"
                className="link-btn text-[12px]"
                onClick={() => setFilter("sort", "newest")}
              >
                Older matches exist — sort by Newest first to browse all
              </button>
            )}
          </div>
        </section>
      ))}
    </div>
  );
}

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

function useSearchController({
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
