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
  Sparkles,
  Table2,
  User,
  Wand2,
  X,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { api, type Person, type Space } from "@/lib/api";
import type { AppRoute } from "@/lib/router";
import {
  applyFilterSuggestion,
  buildLocalFilterSuggestions,
  detectFilterToken,
  hitHref,
  hrefToRoute,
  SEARCH_KIND_OPTIONS,
  searchApi,
  searchDate,
  splitHighlight,
  stripFilterTokens,
  type FilterSuggestion,
  type SearchGroup,
  type SearchHit,
  type SearchPersonSuggestion,
  type SearchResponse,
} from "@/lib/search";
import { cn } from "@/lib/utils";
import { Badge, Button } from "../ui/primitives";
import "./search.css";

type SearchViewProps = {
  me: Person;
  spaces: Space[];
  initialQuery?: string;
  initialPersonId?: string;
  initialSpaceId?: string;
  /** Goes up each time a new search is opened from the palette, so that one doesn't bring the old search back. */
  openedCount?: number;
  navigate: (route: AppRoute, replace?: boolean) => void;
  onAskAgent?: (prompt: string) => void;
  onAuthExpired?: () => void;
};

function HighlightText({
  text,
  ranges,
}: {
  text: string;
  ranges?: [number, number][] | null;
}) {
  const parts = splitHighlight(text, ranges);
  return (
    <>
      {parts.map((p, i) =>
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
  if (kind === "file") return <FileText size={14} />;
  if (kind === "grid") return <Table2 size={14} />;
  if (kind === "monitor") return <Radar size={14} />;
  if (kind === "scenario") return <Calculator size={14} />;
  if (kind === "answer") return <Bot size={14} />;
  if (kind === "message") return <MessageSquare size={14} />;
  if (kind === "note") return <Pin size={14} />;
  if (kind === "skill") return <Wand2 size={14} />;
  if (kind === "person") return <User size={14} />;
  if (kind === "room") return <Lock size={14} />;
  return <Search size={14} />;
}

const EXAMPLE_QUERIES = [
  { label: "Agent answers", q: "from:agent" },
  { label: "Uploaded files", q: "type:file" },
  { label: "Pinned notes", q: "type:note" },
  { label: "Recent week", q: "after:7d" },
];

type SearchMemory = {
  key: string;
  owner: string;
  query: string;
  kind: string;
  spaceId: string;
  personId: string;
  after: string;
  before: string;
  sort: "best" | "newest";
  groups: SearchGroup[];
};

/** The last search on this page, so Back from a result returns to it. In memory only: never in the address or on disk. */
let lastSearch: SearchMemory | null = null;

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
  const inputRef = useRef<HTMLInputElement>(null);
  const seqRef = useRef(0);
  const peopleSuggestSeqRef = useRef(0);

  const openedAs = JSON.stringify([openedCount, initialPersonId, initialSpaceId]);
  const [saved] = useState<SearchMemory | null>(() =>
    lastSearch && lastSearch.key === openedAs && lastSearch.owner === me.principal_id ? lastSearch : null,
  );
  const [query, setQuery] = useState(saved?.query ?? initialQuery);
  const [selectedKind, setSelectedKind] = useState<string>(saved?.kind ?? "");
  const [spaceId, setSpaceId] = useState<string>(saved?.spaceId ?? initialSpaceId);
  const [personId, setPersonId] = useState<string>(saved?.personId ?? initialPersonId);
  const [afterDate, setAfterDate] = useState<string>(saved?.after ?? "");
  const [beforeDate, setBeforeDate] = useState<string>(saved?.before ?? "");
  const [sort, setSort] = useState<"best" | "newest">(saved?.sort ?? "best");

  const [allSpaces, setAllSpaces] = useState<Space[]>(spaces);
  const [peopleOptions, setPeopleOptions] = useState<SearchPersonSuggestion[]>([]);
  const [inlinePeople, setInlinePeople] = useState<SearchPersonSuggestion[]>([]);
  const [suggestIdx, setSuggestIdx] = useState(0);
  const [suggestOpen, setSuggestOpen] = useState(false);

  const [groups, setGroups] = useState<SearchGroup[]>(saved?.groups ?? []);
  const [appliedFilters, setAppliedFilters] = useState<SearchResponse["filters"]>([]);
  const [problems, setProblems] = useState<string[]>([]);
  const [incomplete, setIncomplete] = useState(false);
  const [loading, setLoading] = useState(false);
  const [loadingMoreKind, setLoadingMoreKind] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [permissionLost, setPermissionLost] = useState<"auth" | "denied" | "space" | null>(
    null,
  );
  const [hasSearched, setHasSearched] = useState(false);
  const [retryTick, setRetryTick] = useState(0);

  // A different search opened from elsewhere mounts this page again (see its key in App).
  useEffect(() => {
    lastSearch = {
      key: openedAs,
      owner: me.principal_id,
      query,
      kind: selectedKind,
      spaceId,
      personId,
      after: afterDate,
      before: beforeDate,
      sort,
      groups,
    };
  }, [openedAs, me.principal_id, query, selectedKind, spaceId, personId, afterDate, beforeDate, sort, groups]);

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  // Load full space list (including archived) & shared-room people for filter dropdowns
  useEffect(() => {
    setAllSpaces(spaces);
    let alive = true;
    void api
      .spaces(true)
      .then((list) => {
        if (alive) setAllSpaces(list);
      })
      .catch(() => undefined);
    void searchApi
      .suggestPeople("", 20)
      .then((list) => {
        if (alive) setPeopleOptions(list);
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [spaces]);

  const memberSpaces = useMemo(
    () => allSpaces.filter((s) => s.member),
    [allSpaces],
  );

  // Filter-token autocomplete in the search input
  const activeFilter = useMemo(() => detectFilterToken(query), [query]);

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
        .then((rows) => {
          if (peopleSuggestSeqRef.current === seq) setInlinePeople(rows);
        })
        .catch(() => undefined);
    }, 80);
    return () => {
      window.clearTimeout(timer);
      ctrl.abort();
    };
  }, [activeFilter?.op, activeFilter?.prefix]);

  const suggestions: FilterSuggestion[] = useMemo(() => {
    if (!activeFilter || !suggestOpen) return [];
    return buildLocalFilterSuggestions(activeFilter, memberSpaces, inlinePeople);
  }, [activeFilter, suggestOpen, memberSpaces, inlinePeople]);

  useEffect(() => {
    setSuggestIdx(0);
  }, [suggestions.length, activeFilter?.op, activeFilter?.prefix]);

  const trimmed = query.trim();
  const hasAnyCriteria = Boolean(
    trimmed || selectedKind || spaceId || personId || afterDate || beforeDate,
  );

  // Debounced, abortable search whenever query or filters change
  useEffect(() => {
    const seq = ++seqRef.current; // answers to an earlier search, or to its "Load more", no longer count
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
          {
            q: trimmed,
            kinds: selectedKind ? [selectedKind] : undefined,
            space_id: spaceId || null,
            person_id: personId || null,
            after: afterDate || null,
            before: beforeDate || null,
            sort,
            limit: selectedKind ? 20 : 8,
          },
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
    sort,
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
        const res = await searchApi.search({
          q: trimmed,
          kinds: [group.kind],
          space_id: spaceId || null,
          person_id: personId || null,
          after: afterDate || null,
          before: beforeDate || null,
          sort,
          limit: 20,
          cursor: group.next,
        });
        if (seqRef.current !== seq) return;
        const nextGroup = res.groups.find((g) => g.kind === group.kind);
        setGroups((prev) =>
          prev.map((g) => {
            if (g.kind !== group.kind) return g;
            if (!nextGroup) return { ...g, next: null };
            const seen = new Set(g.items.map((i) => i.id));
            const added = nextGroup.items.filter((i) => !seen.has(i.id));
            return {
              ...g,
              items: [...g.items, ...added],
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
    [trimmed, spaceId, personId, afterDate, beforeDate, sort, loadingMoreKind, onAuthExpired],
  );

  const clearAllFilters = () => {
    setSelectedKind("");
    setSpaceId("");
    setPersonId("");
    setAfterDate("");
    setBeforeDate("");
    setSort("best");
    setPermissionLost(null);
    setError(null);
  };

  const hasActiveFilters = Boolean(
    selectedKind || spaceId || personId || afterDate || beforeDate || sort !== "best",
  );

  const openHit = (e: React.MouseEvent, hit: SearchHit) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.button === 1) return;
    e.preventDefault();
    if (hit.kind === "person") {
      setPersonId(hit.id);
      setSelectedKind("");
      return;
    }
    navigate(hrefToRoute(hitHref(hit)));
  };

  const pickSuggestion = (sug: FilterSuggestion) => {
    if (!activeFilter) return;
    setQuery((prev) => applyFilterSuggestion(prev, activeFilter, sug.insertValue));
    setSuggestOpen(false);
    inputRef.current?.focus();
  };

  const handleInputKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.nativeEvent.isComposing) return;
    if (suggestions.length > 0) {
      if (e.key === "ArrowDown") {
        e.preventDefault();
        setSuggestIdx((i) => (i + 1) % suggestions.length);
        return;
      }
      if (e.key === "ArrowUp") {
        e.preventDefault();
        setSuggestIdx((i) => (i <= 0 ? suggestions.length - 1 : i - 1));
        return;
      }
      if (e.key === "Tab" || e.key === "Enter") {
        e.preventDefault();
        pickSuggestion(suggestions[suggestIdx] ?? suggestions[0]!);
        return;
      }
      if (e.key === "Escape") {
        e.preventDefault();
        setSuggestOpen(false);
      }
    }
  };

  const plainQuery = stripFilterTokens(trimmed);

  return (
    <div className="search-page" data-testid="conclave-search-view">
      <div className="search-page-inner">
        <header className="search-page-head">
          <div>
            <h1>Search</h1>
            <div className="lbl" style={{ marginTop: 2 }}>
              Messages, agent answers, files, data rooms, monitors, calculators, notes, skills, and spaces you can open.
            </div>
          </div>
          {plainQuery && onAskAgent && (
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
          )}
        </header>

        {/* Search input with filter autocomplete */}
        <div className="search-box-wrap">
          <form
            className="search-box-form"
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
                setQuery(e.target.value);
                setSuggestOpen(true);
              }}
              onFocus={() => setSuggestOpen(true)}
              onBlur={() => window.setTimeout(() => setSuggestOpen(false), 140)}
              onKeyDown={handleInputKeyDown}
              placeholder="Search everything… Try quotes, -exclude, in:, from:, type:, or before:"
              aria-label="Search query"
              className="search-box-input"
              maxLength={300}
            />
            {loading && (
              <Loader2 size={15} className="animate-spin text-muted-foreground shrink-0" />
            )}
            {query && (
              <button
                type="button"
                className="cmdk-clear-btn"
                aria-label="Clear search query"
                onClick={() => {
                  setQuery("");
                  inputRef.current?.focus();
                }}
              >
                <X size={14} />
              </button>
            )}
            <Button type="submit" size="sm" variant="accent">
              Search
            </Button>
          </form>

          {suggestions.length > 0 && activeFilter && (
            <div className="search-suggest-pop" role="listbox" aria-label="Filter suggestions">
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

        {/* Filters */}
        <div className="search-controls">
          <div className="search-kind-tabs" role="tablist" aria-label="Filter by content type">
            <button
              type="button"
              role="tab"
              aria-selected={selectedKind === ""}
              className={cn("search-kind-pill", selectedKind === "" && "on")}
              onClick={() => setSelectedKind("")}
            >
              All
            </button>
            {SEARCH_KIND_OPTIONS.map((opt) => (
              <button
                key={opt.kind}
                type="button"
                role="tab"
                aria-selected={selectedKind === opt.kind}
                className={cn("search-kind-pill", selectedKind === opt.kind && "on")}
                onClick={() => setSelectedKind(selectedKind === opt.kind ? "" : opt.kind)}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <div className="search-filter-row">
            <label className="srch-filter-field">
              <span>Space</span>
              <select
                aria-label="Filter by space"
                className="srch-select"
                value={spaceId}
                onChange={(e) => setSpaceId(e.target.value)}
              >
                <option value="">All spaces</option>
                {memberSpaces.map((s) => (
                  <option key={s.space_id} value={s.space_id}>
                    {s.name}
                    {s.archived_at ? " (Archived)" : ""}
                  </option>
                ))}
              </select>
            </label>

            <label className="srch-filter-field">
              <span>From</span>
              <select
                aria-label="Filter by author"
                className="srch-select"
                value={personId}
                onChange={(e) => setPersonId(e.target.value)}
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

            <label className="srch-filter-field">
              <span>After</span>
              <input
                type="date"
                aria-label="After date"
                className="srch-date"
                value={afterDate}
                onChange={(e) => setAfterDate(e.target.value)}
              />
            </label>

            <label className="srch-filter-field">
              <span>Before</span>
              <input
                type="date"
                aria-label="Before date"
                className="srch-date"
                value={beforeDate}
                onChange={(e) => setBeforeDate(e.target.value)}
              />
            </label>

            <label className="srch-filter-field">
              <span>Sort</span>
              <select
                aria-label="Sort results"
                className="srch-select"
                value={sort}
                onChange={(e) => setSort(e.target.value as "best" | "newest")}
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
            <div className="search-applied-row">
              <span className="lbl" style={{ fontSize: 11.5 }}>
                Active query filters:
              </span>
              {appliedFilters.map((f, idx) => (
                <Badge key={`${f.op}-${f.value}-${idx}`} variant="accent">
                  {f.op}: {f.label}
                </Badge>
              ))}
            </div>
          )}
        </div>

        {/* Permission-lost / error / warning banners */}
        {error && (
          <div className="alert-box" role="alert" style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10, flexWrap: "wrap" }}>
            <span style={{ display: "inline-flex", alignItems: "center", gap: 7 }}>
              <AlertTriangle size={15} />
              {error}
            </span>
            <div style={{ display: "flex", gap: 8 }}>
              {permissionLost === "space" && (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    setSpaceId("");
                    setPermissionLost(null);
                    setError(null);
                  }}
                >
                  Search all spaces
                </Button>
              )}
              {permissionLost !== "denied" && (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => setRetryTick((t) => t + 1)}
                >
                  Retry
                </Button>
              )}
            </div>
          </div>
        )}

        {!error && problems.length > 0 && (
          <div
            className="cmdk-banner"
            style={{ borderRadius: 10, border: "1px solid var(--warn-line)" }}
            role="status"
          >
            <span>{problems.join(" ")}</span>
          </div>
        )}

        {!error && incomplete && (
          <div
            className="cmdk-banner"
            style={{ borderRadius: 10, border: "1px solid var(--warn-line)" }}
            role="status"
          >
            <span>
              Some sources took too long to finish. Narrow your search by space, type, or date for complete results.
            </span>
          </div>
        )}

        {/* Initial empty state */}
        {!hasAnyCriteria && !loading && (
          <div className="search-empty-card">
            <Search size={22} className="text-muted-foreground" />
            <strong>Search across your spaces</strong>
            <div className="lbl" style={{ maxWidth: 460 }}>
              Find messages, agent answers, uploaded files and page passages, pinned notes,
              skills, and teammates. Use quotes for exact phrases, <code>-word</code> to
              exclude, or filters like <code>in:</code>, <code>from:</code>, <code>type:</code>,
              and <code>before:</code>.
            </div>
            <div className="search-examples">
              {EXAMPLE_QUERIES.map((ex) => (
                <button
                  key={ex.q}
                  type="button"
                  className="chip"
                  onClick={() => {
                    setQuery(ex.q);
                    inputRef.current?.focus();
                  }}
                >
                  <span>{ex.label}</span>
                  <span className="lbl">{ex.q}</span>
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Loading skeleton when first searching */}
        {loading && groups.length === 0 && (
          <div className="search-empty-card">
            <Loader2 size={18} className="animate-spin text-muted-foreground" />
            <span className="lbl">Searching…</span>
          </div>
        )}

        {/* Zero results state */}
        {hasAnyCriteria && hasSearched && !loading && !error && groups.length === 0 && (
          <div className="search-empty-card" data-testid="search-no-results">
            <strong>No matching results</strong>
            <div className="lbl">
              Nothing matched in the spaces you can access. Try broader terms or fewer filters.
            </div>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap", justifyContent: "center" }}>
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
        )}

        {/* Result groups */}
        <div
          style={{
            display: "flex",
            flexDirection: "column",
            gap: 20,
            opacity: loading ? 0.65 : 1,
            transition: "opacity 120ms ease",
          }}
        >
          {groups.map((group) => (
            <section key={group.kind} className="search-section" aria-label={group.label}>
              <div className="search-section-head">
                <div className="search-section-title">
                  <KindIcon kind={group.kind} />
                  <span>{group.label}</span>
                </div>
                {!selectedKind && group.next && (
                  <button
                    type="button"
                    className="link-btn"
                    style={{ fontSize: 12 }}
                    onClick={() => setSelectedKind(group.kind)}
                  >
                    Only {group.label.toLowerCase()} →
                  </button>
                )}
              </div>

              {group.items.map((hit) => {
                const href = hitHref(hit);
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
                    href={href}
                    className="search-card"
                    data-testid={`search-hit-${hit.kind}`}
                    onClick={(e) => openHit(e, hit)}
                  >
                    <div className="search-card-head">
                      <span className="text-muted-foreground shrink-0">
                        <KindIcon kind={hit.kind} />
                      </span>
                      <span className="search-card-title">{titleNode}</span>
                      {hit.page != null && (
                        <Badge variant="accent">Page {hit.page}</Badge>
                      )}
                      {hit.pages && hit.pages.length > 0 && (
                        <Badge variant="outline">
                          +{hit.pages.length} more page{hit.pages.length === 1 ? "" : "s"}
                        </Badge>
                      )}
                      {hit.older_version && (
                        <Badge variant="warning">Older version</Badge>
                      )}
                      {hit.reply && <Badge variant="outline">Thread reply</Badge>}
                      {hit.slug && <Badge variant="outline">/{hit.slug}</Badge>}
                    </div>

                    {hit.snippet && (
                      <div className="search-card-snippet">
                        <HighlightText text={hit.snippet} ranges={hit.ranges} />
                      </div>
                    )}

                    <div className="search-card-meta">
                      {hit.space && (
                        <span style={{ display: "inline-flex", alignItems: "center", gap: 4, minWidth: 0, maxWidth: "100%" }}>
                          {hit.space.archived ? (
                            <Archive size={11} className="shrink-0" />
                          ) : hit.space.kind === "personal" ? (
                            <User size={11} className="shrink-0" />
                          ) : hit.space.kind === "division" ? (
                            <Hash size={11} className="shrink-0" />
                          ) : (
                            <Lock size={11} className="shrink-0" />
                          )}
                          <span className="truncate" title={hit.space.name}>{hit.space.name}</span>
                          {hit.space.archived && <Badge variant="outline" className="shrink-0">Archived</Badge>}
                        </span>
                      )}
                      {authorLabel && <span style={{ overflowWrap: "anywhere" }}>By {authorLabel}</span>}
                      {dateLabel && <span>{dateLabel}</span>}
                    </div>
                  </a>
                );
              })}

              <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap", marginTop: 2 }}>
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
                    className="link-btn"
                    style={{ fontSize: 12 }}
                    onClick={() => setSort("newest")}
                  >
                    Older matches exist — sort by Newest first to browse all
                  </button>
                )}
              </div>
            </section>
          ))}
        </div>
      </div>
    </div>
  );
}
