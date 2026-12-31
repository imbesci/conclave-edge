import * as Dialog from "@radix-ui/react-dialog";
import { Command } from "cmdk";
import {
  AlertTriangle,
  Archive,
  ArrowRight,
  Bot,
  Calculator,
  CornerDownLeft,
  FileText,
  Hash,
  Inbox,
  Loader2,
  Lock,
  MessageSquare,
  Moon,
  Pin,
  Plus,
  Radar,
  Search,
  Settings,
  Shapes,
  Shield,
  SlidersHorizontal,
  Sparkles,
  Sun,
  Table2,
  User,
  Wand2,
  X,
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
  type ReactNode,
} from "react";

import type { Space } from "@/lib/api";
import { type FeatureFlagMap, useFeatures } from "@/lib/feature-flags";
import { FEATURE_NAV } from "@/lib/features";
import { routePath, type AppRoute } from "@/lib/router";
import {
  type ActiveFilterToken,
  applyFilterSuggestion,
  buildLocalFilterSuggestions,
  detectFilterToken,
  type FilterSuggestion,
  hitHref,
  hrefToRoute,
  searchApi,
  searchDate,
  splitHighlight,
  stripFilterTokens,
  type SearchPersonSuggestion,
  type SearchResponse,
} from "@/lib/search";
import { useTheme } from "@/lib/theme";
import { cn } from "@/lib/utils";
import { useDialogLayerProps, type RadixOutsideEvent } from "./Modal";

type CommandPaletteProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  spaces: Space[];
  recentSpaceIds: string[];
  currentSpace?: Space | null;
  hasAdminRole: boolean;
  pendingApprovals: number;
  onNavigate: (route: AppRoute) => void;
  onSelectSpace: (spaceId: string) => void;
  onNewPersonal: () => void;
  onNewRoom: () => void;
  onOpenInbox: () => void;
  onOpenSkills: () => void;
  onOpenCompliance: () => void;
  onOpenAdmin: () => void;
  onOpenSearchPage: (opts: { q: string; spaceId?: string | null }) => void;
  onAskAgent: (prompt: string) => void;
  onAuthExpired?: () => void;
};

type TagTone = "default" | "accent" | "warn";
type Entry = {
  key: string;
  group: string;
  href?: string;
  icon: ReactNode;
  title: ReactNode;
  tags?: { label: string; tone?: TagTone }[];
  right?: ReactNode;
  snippet?: ReactNode;
  meta?: ReactNode;
  run: () => void;
};

const FILTER_STARTERS = [
  { token: "in:", label: "room" },
  { token: "from:", label: "person or agent" },
  { token: "type:", label: "kind" },
  { token: "before:", label: "date" },
];

const HIT_ICONS: Record<string, typeof Search> = {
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

const TAG_TONE: Record<TagTone, string> = {
  default: "border-[var(--line)] bg-[var(--surface-subtle)] text-[var(--muted-text)]",
  accent: "border-[var(--accent-line)] bg-[var(--accent-bg)] text-[var(--accent-ink)]",
  warn: "border-[var(--warn-line)] bg-[var(--warn-bg)] text-[var(--warn-ink)]",
};

const Tag = ({ label, tone = "default" }: { label: string; tone?: TagTone }) => (
  <span
    className={cn(
      "inline-flex items-center whitespace-nowrap rounded-full border px-1.5 py-px text-[10.5px] font-medium",
      TAG_TONE[tone],
    )}
  >
    {label}
  </span>
);

const HighlightText = ({ text, ranges }: { text: string; ranges?: [number, number][] | null }) => (
  <>
    {splitHighlight(text, ranges).map((p, i) =>
      p.hit ? (
        <mark
          key={i}
          className="search-hit rounded-[3px] bg-[var(--highlight-bg)] px-0.5 font-semibold text-[var(--text)]"
        >
          {p.text}
        </mark>
      ) : (
        <span key={i}>{p.text}</span>
      ),
    )}
  </>
);

const spaceIcon = (kind: string, archived?: boolean) =>
  archived ? (
    <Archive size={14} />
  ) : kind === "personal" ? (
    <User size={14} />
  ) : kind === "division" ? (
    <Hash size={14} />
  ) : (
    <Lock size={14} />
  );

const kindLabel = (kind: string) =>
  kind === "personal" ? "Personal" : kind === "division" ? "Division" : "Shared";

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

function usePaletteSearch({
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

  const closeAnd = useCallback(
    (fn: () => void) => {
      onOpenChange(false);
      fn();
    },
    [onOpenChange],
  );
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

function buildPushSpace(
  cbRef: RefObject<CommandPaletteProps>,
  closeAnd: (fn: () => void) => void,
  out: Entry[],
) {
  const pushSpace = (s: Space, group: string, prefix: string, activity = false) =>
    out.push({
      key: `${prefix}:${s.space_id}`,
      group,
      href: routePath({ view: "space", spaceId: s.space_id }),
      icon: spaceIcon(s.kind, Boolean(s.archived_at)),
      title: s.name,
      right: (
        <>
          {activity && s.activity_state === "working" && <Tag label="Working" tone="accent" />}
          {activity && s.activity_state === "needs_input" && <Tag label="Needs input" tone="warn" />}
          {!activity && s.archived_at && <Tag label={s.closed ? "Closed" : "Archived"} />}
          <span>{kindLabel(s.kind)}</span>
        </>
      ),
      run: () => closeAnd(() => cbRef.current.onSelectSpace(s.space_id)),
    });
  return pushSpace;
}

type AddSearchHitEntriesOptions = {
  currentSpace: Space | null | undefined;
  cbRef: RefObject<CommandPaletteProps>;
  scopedSpace: Space | null;
  paletteSearch: ReturnType<typeof usePaletteSearch>;
  plainQuery: string;
  out: Entry[];
  instantRoomIds: Set<string>;
};

function addSearchHitEntries({
  currentSpace,
  cbRef,
  scopedSpace,
  paletteSearch,
  plainQuery,
  out,
  instantRoomIds,
}: AddSearchHitEntriesOptions) {
  const { response, trimmed, closeAnd } = paletteSearch;

  for (const grp of response?.groups ?? []) {
    for (const hit of grp.items) {
      if (hit.kind === "room" && instantRoomIds.has(hit.id)) continue;
      const Icon = HIT_ICONS[hit.kind] ?? Search;
      const author = hit.author ? (hit.author.agent ? "Agent" : hit.author.name || hit.author.id) : null;
      const fallbackTitle =
        hit.kind === "answer" ? "Agent answer" : hit.kind === "message" ? author || "Message" : grp.label;
      const tags: Entry["tags"] = [
        ...(hit.page != null ? [{ label: `p. ${hit.page}`, tone: "accent" as const }] : []),
        ...(hit.pages?.length ? [{ label: `+${hit.pages.length} pg` }] : []),
        ...(hit.older_version ? [{ label: "Older version", tone: "warn" as const }] : []),
        ...(hit.reply ? [{ label: "Reply" }] : []),
        ...(hit.slug ? [{ label: `/${hit.slug}` }] : []),
      ];
      const href = hitHref(hit);
      out.push({
        key: `hit:${hit.kind}:${hit.id}`,
        group: grp.label,
        href,
        icon: <Icon size={14} />,
        title: hit.title ? <HighlightText text={hit.title} ranges={hit.title_ranges} /> : fallbackTitle,
        tags,
        right: searchDate(hit.created_at) || undefined,
        snippet: hit.snippet ? <HighlightText text={hit.snippet} ranges={hit.ranges} /> : undefined,
        meta:
          hit.space || author ? (
            <>
              {hit.space && (
                <span>
                  {hit.space.name}
                  {hit.space.archived ? " (Archived)" : ""}
                </span>
              )}
              {author && <span>{author}</span>}
            </>
          ) : undefined,
        run: () => closeAnd(() => cbRef.current.onNavigate(hrefToRoute(href))),
      });
    }
  }

  if (plainQuery) {
    const target = scopedSpace?.name || currentSpace?.name;
    out.push({
      key: "action:ask-agent",
      group: "Actions",
      icon: <Sparkles size={14} />,
      title: `Ask the agent about “${plainQuery}”`,
      right: target ? <span className="truncate">in {target}</span> : undefined,
      run: () => closeAnd(() => cbRef.current.onAskAgent(plainQuery)),
    });
  }

  out.push({
    key: "action:full-search",
    group: "Actions",
    href: routePath({ view: "search", initialSpaceId: scopedSpace?.space_id }),
    icon: <ArrowRight size={14} />,
    title: trimmed ? `View all results for “${trimmed}”` : "Open full search",
    right: "Filters & sort",
    run: () =>
      closeAnd(() => cbRef.current.onOpenSearchPage({ q: trimmed, spaceId: scopedSpace?.space_id ?? null })),
  });
  return out;
}

type UsePaletteKeyboardOptions = {
  onOpenChange: (open: boolean) => void;
  currentSpace: Space | null | undefined;
  query: string;
  scopedSpace: Space | null;
  setScopedSpace: Dispatch<SetStateAction<Space | null>>;
  selectedKey: string;
  activeFilter: ActiveFilterToken | null;
  filterSuggestions: FilterSuggestion[];
  entries: Entry[];
};

function usePaletteKeyboard({
  onOpenChange,
  currentSpace,
  query,
  scopedSpace,
  setScopedSpace,
  selectedKey,
  activeFilter,
  filterSuggestions,
  entries,
}: UsePaletteKeyboardOptions) {
  const entryByKey = useMemo(() => new Map(entries.map((e) => [e.key, e])), [entries]);
  const activeKey =
    entries.length === 0 ? "" : selectedKey && entryByKey.has(selectedKey) ? selectedKey : entries[0]!.key;

  const grouped = useMemo(() => {
    const groups: { name: string; items: Entry[] }[] = [];
    for (const item of entries) {
      const last = groups[groups.length - 1];
      if (last && last.name === item.group) last.items.push(item);
      else groups.push({ name: item.group, items: [item] });
    }
    return groups;
  }, [entries]);

  const openHrefInNewTab = (href: string) => {
    window.open(href, "_blank", "noopener,noreferrer");
    onOpenChange(false);
  };

  const handleInputKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.nativeEvent.isComposing) return;
    if (e.key === "Home" || e.key === "End") {
      e.stopPropagation();
      return;
    }
    if (e.key === "Tab") {
      e.preventDefault();
      if (activeFilter && filterSuggestions.length > 0) {
        (activeKey.startsWith("suggest:") ? entryByKey.get(activeKey) : entries[0])?.run();
      } else if (currentSpace) {
        setScopedSpace((prev) => (prev?.space_id === currentSpace.space_id ? null : currentSpace));
      }
    } else if (e.key === "Backspace" && !query && scopedSpace) {
      e.preventDefault();
      setScopedSpace(null);
    } else if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
      const chosen = entryByKey.get(activeKey) ?? entries[0];
      if (chosen?.href) {
        e.preventDefault();
        e.stopPropagation();
        openHrefInNewTab(chosen.href);
      }
    }
  };
  return { activeKey, grouped, openHrefInNewTab, handleInputKeyDown };
}

type PaletteInputBarProps = {
  onOpenChange: (open: boolean) => void;
  currentSpace: Space | null | undefined;
  inputRef: RefObject<HTMLInputElement | null>;
  query: string;
  setQuery: Dispatch<SetStateAction<string>>;
  scopedSpace: Space | null;
  setScopedSpace: Dispatch<SetStateAction<Space | null>>;
  searching: boolean;
  handleInputKeyDown: (e: React.KeyboardEvent<HTMLInputElement>) => void;
};

function PaletteInputBar({
  onOpenChange,
  currentSpace,
  inputRef,
  query,
  setQuery,
  scopedSpace,
  setScopedSpace,
  searching,
  handleInputKeyDown,
}: PaletteInputBarProps) {
  return (
    <div className="flex flex-wrap items-center gap-2 border-b border-[var(--line)] px-3.5 py-2.5 max-[640px]:px-2.5 max-[640px]:py-[9px]">
      <Search size={16} className="shrink-0 text-muted-foreground" />
      {scopedSpace && (
        <span
          className="inline-flex max-w-[220px] shrink-0 items-center gap-[5px] rounded-full border border-[var(--accent-line)] bg-[var(--accent-bg)] px-2 py-0.5 text-[12px] font-medium text-[var(--accent-ink)]"
          data-testid="cmdk-room-scope"
        >
          <span className="truncate">in: {scopedSpace.name}</span>
          <button
            type="button"
            aria-label="Search all spaces"
            className="inline-flex cursor-pointer items-center border-0 bg-transparent p-0 text-inherit"
            onClick={() => {
              setScopedSpace(null);
              inputRef.current?.focus();
            }}
          >
            <X size={12} />
          </button>
        </span>
      )}
      <div className="flex min-w-[160px] flex-1 items-center gap-2">
        <Command.Input
          ref={inputRef}
          value={query}
          onValueChange={setQuery}
          onKeyDown={handleInputKeyDown}
          aria-label="Search messages, files, notes, skills, and commands"
          placeholder={
            scopedSpace
              ? `Search in ${scopedSpace.name}…`
              : "Search messages, files, notes, skills, or run a command…"
          }
          maxLength={300}
          className="min-w-0 flex-1 border-0 bg-transparent text-[14.5px] leading-[1.4] text-[var(--text)] outline-none placeholder:text-[var(--muted-text)]"
        />
        {searching && <Loader2 size={14} className="shrink-0 animate-spin text-muted-foreground" />}
        {query && (
          <button
            type="button"
            aria-label="Clear search"
            className="inline-flex h-[22px] w-[22px] max-[640px]:h-7 max-[640px]:w-7 shrink-0 cursor-pointer items-center justify-center rounded-full border-0 bg-transparent text-[var(--muted-text)] hover:bg-[var(--hover)] hover:text-[var(--text)]"
            onClick={() => {
              setQuery("");
              inputRef.current?.focus();
            }}
          >
            <X size={13} />
          </button>
        )}
      </div>
      {currentSpace && !scopedSpace && (
        <button
          type="button"
          className="inline-flex max-w-[180px] shrink-0 cursor-pointer items-center gap-1 rounded-md border border-[var(--line)] bg-[var(--surface-subtle)] px-2 py-0.5 text-[11.5px] text-[var(--muted-text)] hover:border-[var(--brand-accent)] hover:text-[var(--text)]"
          title={`Narrow to ${currentSpace.name} (Tab)`}
          onClick={() => {
            setScopedSpace(currentSpace);
            inputRef.current?.focus();
          }}
        >
          <span className="truncate">In this space</span>
          <kbd className="cmdk-kbd hide-sm">Tab</kbd>
        </button>
      )}
      <kbd className="cmdk-kbd hide-sm">Esc</kbd>
      <button
        type="button"
        aria-label="Close search"
        className="hidden h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-[7px] border border-[var(--line)] bg-[var(--surface-subtle)] text-[var(--text)] max-[640px]:inline-flex"
        onClick={() => onOpenChange(false)}
      >
        <X size={14} />
      </button>
    </div>
  );
}

type SearchFiltersProps = {
  inputRef: RefObject<HTMLInputElement | null>;
  setQuery: Dispatch<SetStateAction<string>>;
};

function SearchFilters({ inputRef, setQuery }: SearchFiltersProps) {
  return (
    <div
      className="flex shrink-0 flex-wrap items-center gap-1.5 border-b border-[var(--line)] bg-[var(--panel)] px-3.5 py-1.5 max-[640px]:flex-nowrap max-[640px]:overflow-x-auto max-[640px]:[-webkit-overflow-scrolling:touch] max-[640px]:[scrollbar-width:none] max-[640px]:[&::-webkit-scrollbar]:hidden max-[640px]:gap-[5px] max-[640px]:px-2.5"
      aria-label="Search filters"
    >
      <span className="lbl whitespace-nowrap text-[11px]">Filters:</span>
      {FILTER_STARTERS.map((f) => (
        <button
          key={f.token}
          type="button"
          className="inline-flex shrink-0 cursor-pointer items-center gap-1 whitespace-nowrap rounded-md border border-[var(--line)] bg-[var(--card)] px-2 py-0.5 max-[640px]:min-h-[28px] text-[11.5px] text-[var(--muted-text)] hover:border-[var(--brand-accent)] hover:text-[var(--text)]"
          onClick={() => {
            setQuery((prev) => (!prev || prev.endsWith(" ") ? `${prev}${f.token}` : `${prev} ${f.token}`));
            inputRef.current?.focus();
          }}
        >
          <code className="font-mono text-[11px] text-[var(--brand-accent)]">{f.token}</code>
          <span>{f.label}</span>
        </button>
      ))}
    </div>
  );
}

type PaletteResultsProps = {
  openInNewTabRef: RefObject<boolean>;
  paletteController: ReturnType<typeof usePaletteController>;
};

function PaletteResults({ openInNewTabRef, paletteController }: PaletteResultsProps) {
  const { grouped, openHrefInNewTab, noResults } = paletteController;

  return (
    <Command.List className="min-h-0 flex-1 overflow-y-auto px-2 pb-2.5 pt-1.5">
      <Command.Empty className="cmdk-empty px-3 pb-2.5 pt-4">
        No matching content in your accessible spaces.
      </Command.Empty>
      {noResults && (
        <div className="cmdk-empty px-3 pb-2.5 pt-4">No matching content in your accessible spaces.</div>
      )}
      {grouped.map((group) => (
        <Command.Group
          key={group.name}
          heading={group.name}
          className="[&_[cmdk-group-heading]]:px-2 [&_[cmdk-group-heading]]:pb-1 [&_[cmdk-group-heading]]:pt-2 [&_[cmdk-group-heading]]:text-[11px] [&_[cmdk-group-heading]]:font-semibold [&_[cmdk-group-heading]]:text-[var(--muted-text)]"
        >
          {group.items.map((item) => {
            const content = (
              <>
                <span className="cmdk-ico mt-0.5 shrink-0 text-[var(--muted-text)]">{item.icon}</span>
                <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                  <span className="flex min-w-0 items-center gap-1.5">
                    <span className="cmdk-title min-w-0 flex-[0_1_auto] truncate font-medium">
                      {item.title}
                    </span>
                    {item.tags?.map((t, i) => (
                      <Tag key={i} label={t.label} tone={t.tone} />
                    ))}
                    {item.right && (
                      <span className="ml-auto inline-flex shrink-0 items-center gap-1.5 text-[11.5px] text-[var(--muted-text)]">
                        {item.right}
                      </span>
                    )}
                  </span>
                  {item.snippet && (
                    <span className="line-clamp-2 text-[12.5px] leading-[1.45] text-[var(--soft)] [overflow-wrap:anywhere]">
                      {item.snippet}
                    </span>
                  )}
                  {item.meta && (
                    <span className="mt-px flex flex-wrap items-center gap-x-3.5 text-[11.5px] text-[var(--muted-text)]">
                      {item.meta}
                    </span>
                  )}
                </span>
              </>
            );
            return (
              <Command.Item
                key={item.key}
                value={item.key}
                data-entry-key={item.key}
                onMouseDown={(e) => {
                  openInNewTabRef.current = Boolean(item.href && (e.metaKey || e.ctrlKey || e.shiftKey));
                }}
                onAuxClick={(e) => {
                  if (e.button === 1 && item.href) {
                    e.preventDefault();
                    openHrefInNewTab(item.href);
                  }
                }}
                onSelect={() => {
                  const newTab = openInNewTabRef.current;
                  openInNewTabRef.current = false;
                  if (newTab && item.href) openHrefInNewTab(item.href);
                  else item.run();
                }}
                className="flex w-full cursor-pointer items-start gap-2.5 rounded-lg px-2.5 py-2 max-[640px]:min-h-[40px] max-[640px]:items-center text-left text-[13px] text-[var(--text)] hover:bg-[var(--hover)] data-[selected=true]:bg-[var(--accent-bg)] data-[selected=true]:[&_.cmdk-ico]:text-[var(--brand-accent)] data-[selected=true]:[&_.cmdk-title]:text-[var(--accent-ink)]"
              >
                {item.href ? (
                  <a
                    href={item.href}
                    tabIndex={-1}
                    onClick={(e) => e.preventDefault()}
                    className="cmdk-row flex w-full items-start max-[640px]:items-center max-[640px]:min-h-[28px] gap-2.5 !p-0 text-inherit no-underline"
                  >
                    {content}
                  </a>
                ) : (
                  content
                )}
              </Command.Item>
            );
          })}
        </Command.Group>
      ))}
    </Command.List>
  );
}

type PaletteFooterProps = {
  currentSpace: Space | null | undefined;
  cbRef: RefObject<CommandPaletteProps>;
  scopedSpace: Space | null;
  trimmed: string;
  closeAnd: (fn: () => void) => void;
};

function PaletteFooter({ currentSpace, cbRef, scopedSpace, trimmed, closeAnd }: PaletteFooterProps) {
  return (
    <div className="flex shrink-0 flex-wrap items-center justify-between gap-2.5 border-t border-[var(--line)] bg-[var(--panel)] px-3.5 py-[7px] text-[11.5px] text-[var(--muted-text)]">
      <div className="flex flex-wrap items-center gap-2.5 max-[640px]:hidden">
        <span className="inline-flex items-center gap-1">
          <kbd className="cmdk-kbd">↑↓</kbd> Move
        </span>
        <span className="inline-flex items-center gap-1">
          <kbd className="cmdk-kbd">
            <CornerDownLeft size={10} />
          </kbd>{" "}
          Open
        </span>
        <span className="inline-flex items-center gap-1">
          <kbd className="cmdk-kbd">⌘↵</kbd> New tab
        </span>
        {currentSpace && (
          <span className="inline-flex items-center gap-1">
            <kbd className="cmdk-kbd">Tab</kbd> {scopedSpace ? "All spaces" : `Only ${currentSpace.name}`}
          </span>
        )}
      </div>
      <button
        type="button"
        className="link-btn text-[12px]"
        onClick={() =>
          closeAnd(() =>
            cbRef.current.onOpenSearchPage({ q: trimmed, spaceId: scopedSpace?.space_id ?? null }),
          )
        }
      >
        Full search →
      </button>
    </div>
  );
}

type UsePaletteControllerOptions = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  spaces: Space[];
  recentSpaceIds: string[];
  currentSpace: Space | null | undefined;
  hasAdminRole: boolean;
  pendingApprovals: number;
  isDark: boolean;
  toggle: () => void;
  features: FeatureFlagMap;
  cbRef: RefObject<CommandPaletteProps>;
  selectedKey: string;
  setSelectedKey: Dispatch<SetStateAction<string>>;
  inputRef: RefObject<HTMLInputElement | null>;
  searchSeqRef: RefObject<number>;
  peopleSeqRef: RefObject<number>;
  query: string;
  setQuery: Dispatch<SetStateAction<string>>;
  scopedSpace: Space | null;
  setScopedSpace: Dispatch<SetStateAction<Space | null>>;
};

type UsePaletteEntriesOptions = {
  currentSpace: Space | null | undefined;
  hasAdminRole: boolean;
  pendingApprovals: number;
  isDark: boolean;
  toggle: () => void;
  features: FeatureFlagMap;
  cbRef: RefObject<CommandPaletteProps>;
  inputRef: RefObject<HTMLInputElement | null>;
  setQuery: Dispatch<SetStateAction<string>>;
  scopedSpace: Space | null;
  paletteSearch: ReturnType<typeof usePaletteSearch>;
};

function usePaletteEntries({
  currentSpace,
  hasAdminRole,
  pendingApprovals,
  isDark,
  toggle,
  features,
  cbRef,
  inputRef,
  setQuery,
  scopedSpace,
  paletteSearch,
}: UsePaletteEntriesOptions) {
  const { response, trimmed, activeFilter, filterSuggestions, closeAnd, memberSpaces, recentSpaces } =
    paletteSearch;

  const plainQuery = useMemo(() => stripFilterTokens(trimmed), [trimmed]);
  const qLower = plainQuery.toLowerCase();
  const entries: Entry[] = useMemo(() => {
    const out: Entry[] = [];

    if (activeFilter && filterSuggestions.length > 0) {
      for (const sug of filterSuggestions) {
        out.push({
          key: `suggest:${sug.key}`,
          group: `Filter by ${activeFilter.op}`,
          icon: <Search size={14} />,
          title: sug.label,
          right: sug.detail,
          run: () => {
            setQuery((prev) => applyFilterSuggestion(prev, activeFilter, sug.insertValue));
            inputRef.current?.focus();
          },
        });
      }
    }

    type Cmd = {
      id: string;
      label: string;
      kw: string;
      meta?: string;
      pill?: string;
      href?: string;
      icon: ReactNode;
      run: () => void;
    };
    const cmds: Cmd[] = [
      {
        id: "new-personal",
        label: "New personal agent session",
        kw: "new personal session chat agent workspace",
        meta: "Private workspace",
        icon: <Sparkles size={14} />,
        run: () => closeAnd(() => cbRef.current.onNewPersonal()),
      },
      {
        id: "new-room",
        label: "Start a shared space",
        kw: "new room shared space create invite",
        meta: "Invite teammates",
        href: routePath({ view: "new-room" }),
        icon: <Plus size={14} />,
        run: () => closeAnd(() => cbRef.current.onNewRoom()),
      },
      {
        id: "open-search",
        label: "Open full search page",
        kw: "search all filters results history",
        meta: "Filters & sort",
        href: routePath({ view: "search" }),
        icon: <Search size={14} />,
        run: () =>
          closeAnd(() =>
            cbRef.current.onOpenSearchPage({ q: trimmed, spaceId: scopedSpace?.space_id ?? null }),
          ),
      },
      {
        id: "inbox",
        label: "Open Inbox & approvals",
        kw: "inbox approvals notifications mentions",
        pill: pendingApprovals > 0 ? `${pendingApprovals} pending` : undefined,
        href: routePath({ view: "inbox" }),
        icon: <Inbox size={14} />,
        run: () => closeAnd(() => cbRef.current.onOpenInbox()),
      },
      ...(features["skills"] !== false
        ? [
            {
              id: "skills",
              label: "Skills",
              kw: "skills templates slash commands prompts",
              meta: "Slash commands",
              href: routePath({ view: "skills" }),
              icon: <Wand2 size={14} />,
              run: () => closeAnd(() => cbRef.current.onOpenSkills()),
            },
          ]
        : []),
      ...FEATURE_NAV.filter((f) => f.ready && (!f.flag || features[f.flag] !== false)).map((f) => ({
        id: `feature:${f.label.toLowerCase()}`,
        label: f.label,
        kw: `${f.label.toLowerCase()} ${f.views.join(" ")}`,
        href: routePath(f.route),
        icon: <f.icon size={14} />,
        run: () => closeAnd(() => cbRef.current.onNavigate(f.route)),
      })),
      {
        id: "compliance",
        label: "Compliance",
        kw: "compliance barriers wall crossings releases audit",
        meta: "Governance",
        href: routePath({ view: "compliance" }),
        icon: <Shield size={14} />,
        run: () => closeAnd(() => cbRef.current.onOpenCompliance()),
      },
      ...(hasAdminRole
        ? [
            {
              id: "admin",
              label: "Admin",
              kw: "admin policy config playbooks divisions",
              meta: "Rules & playbooks",
              href: routePath({ view: "admin", tab: "approvals" }),
              icon: <SlidersHorizontal size={14} />,
              run: () => closeAnd(() => cbRef.current.onOpenAdmin()),
            },
          ]
        : []),
      {
        id: "preferences",
        label: "Open Preferences",
        kw: "preferences settings theme density model keyboard defaults",
        href: routePath({ view: "preferences" }),
        icon: <Settings size={14} />,
        run: () => closeAnd(() => cbRef.current.onNavigate({ view: "preferences" })),
      },
      {
        id: "theme",
        label: `Switch to ${isDark ? "light" : "dark"} mode`,
        kw: "theme dark light appearance color mode",
        icon: isDark ? <Sun size={14} /> : <Moon size={14} />,
        run: () => closeAnd(toggle),
      },
    ];

    const pushCmd = (c: Cmd) =>
      out.push({
        key: `cmd:${c.id}`,
        group: "Commands",
        href: c.href,
        icon: c.icon,
        title: c.label,
        right: (
          <>
            {c.pill && <Tag label={c.pill} tone="warn" />}
            {c.meta && <span>{c.meta}</span>}
          </>
        ),
        run: c.run,
      });

    const pushSpace = buildPushSpace(cbRef, closeAnd, out);

    if (!trimmed && !scopedSpace) {
      recentSpaces.forEach((s) => pushSpace(s, "Recent spaces", "recent", true));
      cmds.forEach(pushCmd);
      return out;
    }

    const instantRoomIds = new Set<string>();
    if (!scopedSpace && plainQuery) {
      memberSpaces
        .filter((s) => s.name.toLowerCase().includes(qLower))
        .slice(0, 4)
        .forEach((s) => {
          instantRoomIds.add(s.space_id);
          pushSpace(s, "Spaces", "room");
        });
    }
    if (plainQuery)
      cmds
        .filter((c) => c.label.toLowerCase().includes(qLower) || c.kw.includes(qLower))
        .slice(0, 4)
        .forEach(pushCmd);

    return addSearchHitEntries({
      currentSpace,
      cbRef,
      scopedSpace,
      paletteSearch,
      plainQuery,
      out,
      instantRoomIds,
    });
  }, [
    activeFilter,
    filterSuggestions,
    trimmed,
    scopedSpace,
    plainQuery,
    qLower,
    recentSpaces,
    memberSpaces,
    response,
    currentSpace,
    hasAdminRole,
    pendingApprovals,
    isDark,
    toggle,
    features,
    closeAnd,
  ]);
  return entries;
}

function usePaletteController({
  open,
  onOpenChange,
  spaces,
  recentSpaceIds,
  currentSpace,
  hasAdminRole,
  pendingApprovals,
  isDark,
  toggle,
  features,
  cbRef,
  selectedKey,
  setSelectedKey,
  inputRef,
  searchSeqRef,
  peopleSeqRef,
  query,
  setQuery,
  scopedSpace,
  setScopedSpace,
}: UsePaletteControllerOptions): {
  searching: boolean;
  searchError: string | null;
  setRetryTick: Dispatch<SetStateAction<number>>;
  trimmed: string;
  closeAnd: (fn: () => void) => void;
  activeKey: string;
  grouped: { name: string; items: Entry[] }[];
  openHrefInNewTab: (href: string) => void;
  handleInputKeyDown: (e: React.KeyboardEvent<HTMLInputElement>) => void;
  modal: true;
  contentProps: {
    onPointerDownOutside: (e: RadixOutsideEvent) => void;
    onInteractOutside: (e: RadixOutsideEvent) => void;
    onFocusOutside: (e: RadixOutsideEvent) => void;
    onEscapeKeyDown: (e: KeyboardEvent) => void;
  };
  noResults: boolean;
  problemsBanner: string | null;
  incompleteBanner: "Some sources took too long. Narrow your search for complete results." | null;
} {
  const paletteSearch = usePaletteSearch({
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
  });
  const {
    response,
    searching,
    searchError,
    setRetryTick,
    trimmed,
    activeFilter,
    filterSuggestions,
    closeAnd,
  } = paletteSearch;
  const entries = usePaletteEntries({
    currentSpace,
    hasAdminRole,
    pendingApprovals,
    isDark,
    toggle,
    features,
    cbRef,
    inputRef,
    setQuery,
    scopedSpace,
    paletteSearch,
  });
  const { activeKey, grouped, openHrefInNewTab, handleInputKeyDown } = usePaletteKeyboard({
    onOpenChange,
    currentSpace,
    query,
    scopedSpace,
    setScopedSpace,
    selectedKey,
    activeFilter,
    filterSuggestions,
    entries,
  });
  const { modal, contentProps } = useDialogLayerProps({ aboveEvidence: true });
  const noResults =
    Boolean(trimmed) &&
    !searching &&
    !searchError &&
    (response?.groups.length ?? 0) === 0 &&
    entries.every((e) => e.group === "Actions");
  const problemsBanner = !searchError && response?.problems.length ? response.problems.join(" ") : null;
  const incompleteBanner =
    !searchError && response?.incomplete
      ? "Some sources took too long. Narrow your search for complete results."
      : null;
  return {
    searching,
    searchError,
    setRetryTick,
    trimmed,
    closeAnd,
    activeKey,
    grouped,
    openHrefInNewTab,
    handleInputKeyDown,
    modal,
    contentProps,
    noResults,
    problemsBanner,
    incompleteBanner,
  };
}

export function CommandPalette(props: CommandPaletteProps) {
  const { open, onOpenChange, spaces, recentSpaceIds, currentSpace, hasAdminRole, pendingApprovals } = props;
  const { isDark, toggle } = useTheme();
  const features = useFeatures();
  const cbRef = useRef(props);
  cbRef.current = props;
  const [selectedKey, setSelectedKey] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);
  const searchSeqRef = useRef(0);
  const peopleSeqRef = useRef(0);
  const [query, setQuery] = useState("");
  const [scopedSpace, setScopedSpace] = useState<Space | null>(null);
  const paletteController = usePaletteController({
    open,
    onOpenChange,
    spaces,
    recentSpaceIds,
    currentSpace,
    hasAdminRole,
    pendingApprovals,
    isDark,
    toggle,
    features,
    cbRef,
    selectedKey,
    setSelectedKey,
    inputRef,
    searchSeqRef,
    peopleSeqRef,
    query,
    setQuery,
    scopedSpace,
    setScopedSpace,
  });
  const {
    searching,
    searchError,
    setRetryTick,
    trimmed,
    closeAnd,
    activeKey,
    handleInputKeyDown,
    modal,
    contentProps,
    problemsBanner,
    incompleteBanner,
  } = paletteController;
  const openInNewTabRef = useRef(false);
  return (
    <Dialog.Root open={open} modal={modal} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay
          className="overlay cmdk-overlay !items-start !pt-[min(10vh,72px)] max-[640px]:!px-2.5 max-[640px]:!pt-[max(12px,env(safe-area-inset-top))] max-[640px]:!pb-[max(12px,env(safe-area-inset-bottom))]"
          data-testid="conclave-command-palette"
        >
          <Dialog.Content
            aria-label="Search everything and commands"
            aria-describedby={undefined}
            {...contentProps}
            className="dialog cmdk-shell !flex !max-h-[min(76vh,620px)] !max-w-[680px] flex-col !gap-0 !overflow-hidden !p-0 max-[640px]:!max-h-[calc(100dvh-max(24px,env(safe-area-inset-top)+env(safe-area-inset-bottom)))] max-[640px]:!max-w-[calc(100vw-20px)] max-[640px]:!rounded-[14px]"
          >
            <Dialog.Title className="sr-only">Search everything and commands</Dialog.Title>
            <Command
              shouldFilter={false}
              vimBindings={false}
              loop
              value={activeKey}
              onValueChange={setSelectedKey}
              label="Search everything and commands"
              className="flex min-h-0 flex-1 flex-col"
            >
              <PaletteInputBar
                onOpenChange={onOpenChange}
                currentSpace={currentSpace}
                inputRef={inputRef}
                query={query}
                setQuery={setQuery}
                scopedSpace={scopedSpace}
                setScopedSpace={setScopedSpace}
                searching={searching}
                handleInputKeyDown={handleInputKeyDown}
              />

              <SearchFilters inputRef={inputRef} setQuery={setQuery} />

              {searchError && (
                <div
                  className="flex shrink-0 items-center justify-between gap-2 border-b border-[var(--line)] bg-[var(--alert-bg)] px-3.5 py-2 text-[12.5px] text-[var(--alert-ink)]"
                  role="alert"
                >
                  <span className="inline-flex items-center gap-1.5">
                    <AlertTriangle size={14} />
                    {searchError}
                  </span>
                  <button type="button" className="link-btn" onClick={() => setRetryTick((t) => t + 1)}>
                    Retry
                  </button>
                </div>
              )}
              {problemsBanner && (
                <div
                  className="flex shrink-0 items-center justify-between gap-2 border-b border-[var(--line)] bg-[var(--warn-bg)] px-3.5 py-2 text-[12.5px] text-[var(--warn-ink)]"
                  role="status"
                >
                  <span>{problemsBanner}</span>
                </div>
              )}
              {incompleteBanner && (
                <div
                  className="flex shrink-0 items-center justify-between gap-2 border-b border-[var(--line)] bg-[var(--warn-bg)] px-3.5 py-2 text-[12.5px] text-[var(--warn-ink)]"
                  role="status"
                >
                  <span>{incompleteBanner}</span>
                </div>
              )}

              <PaletteResults openInNewTabRef={openInNewTabRef} paletteController={paletteController} />

              <PaletteFooter
                currentSpace={currentSpace}
                cbRef={cbRef}
                scopedSpace={scopedSpace}
                trimmed={trimmed}
                closeAnd={closeAnd}
              />
            </Command>
          </Dialog.Content>
        </Dialog.Overlay>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
