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
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import type { Space } from "@/lib/api";
import { useFeatures } from "@/lib/feature-flags";
import { FEATURE_NAV } from "@/lib/features";
import { routePath, type AppRoute } from "@/lib/router";
import {
  applyFilterSuggestion,
  buildLocalFilterSuggestions,
  detectFilterToken,
  hitHref,
  hrefToRoute,
  searchApi,
  searchDate,
  splitHighlight,
  stripFilterTokens,
  type FilterSuggestion,
  type SearchHit,
  type SearchPersonSuggestion,
  type SearchResponse,
} from "@/lib/search";
import { useTheme } from "@/lib/theme";
import "../search/search.css";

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

type PaletteEntry = {
  key: string;
  group: string;
  href?: string;
  run: () => void;
  render: (selected: boolean) => React.ReactNode;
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

function SpaceKindIcon({ kind, archived }: { kind: string; archived?: boolean }) {
  if (archived) return <Archive size={14} />;
  if (kind === "personal") return <User size={14} />;
  if (kind === "division") return <Hash size={14} />;
  return <Lock size={14} />;
}

function HitKindIcon({ kind }: { kind: string }) {
  if (kind === "file") return <FileText size={14} />;
  if (kind === "grid") return <Table2 size={14} />;
  if (kind === "monitor") return <Radar size={14} />;
  if (kind === "scenario") return <Calculator size={14} />;
  if (kind === "diagram") return <Shapes size={14} />;
  if (kind === "answer") return <Bot size={14} />;
  if (kind === "message") return <MessageSquare size={14} />;
  if (kind === "note") return <Pin size={14} />;
  if (kind === "skill") return <Wand2 size={14} />;
  if (kind === "person") return <User size={14} />;
  if (kind === "room") return <Lock size={14} />;
  return <Search size={14} />;
}

const FILTER_STARTERS: { token: string; label: string }[] = [
  { token: "in:", label: "room" },
  { token: "from:", label: "person or agent" },
  { token: "type:", label: "kind" },
  { token: "before:", label: "date" },
];

export function CommandPalette({
  open,
  onOpenChange,
  spaces,
  recentSpaceIds,
  currentSpace,
  hasAdminRole,
  pendingApprovals,
  onNavigate,
  onSelectSpace,
  onNewPersonal,
  onNewRoom,
  onOpenInbox,
  onOpenSkills,
  onOpenCompliance,
  onOpenAdmin,
  onOpenSearchPage,
  onAskAgent,
  onAuthExpired,
}: CommandPaletteProps) {
  const { isDark, toggle } = useTheme();
  const features = useFeatures();
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const searchSeqRef = useRef(0);
  const peopleSeqRef = useRef(0);

  const [query, setQuery] = useState("");
  const [scopedSpace, setScopedSpace] = useState<Space | null>(null);
  const [selectedKey, setSelectedKey] = useState<string | null>(null);

  const [response, setResponse] = useState<SearchResponse | null>(null);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [retryTick, setRetryTick] = useState(0);

  const [peopleSuggestions, setPeopleSuggestions] = useState<SearchPersonSuggestion[]>([]);

  // Global ⌘K / Ctrl-K toggle & Escape close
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

  // Reset transient state each time palette opens
  useEffect(() => {
    if (!open) return;
    setQuery("");
    setScopedSpace(null);
    setResponse(null);
    setSearchError(null);
    setSearching(false);
    setSelectedKey(null);
    window.setTimeout(() => inputRef.current?.focus(), 0);
  }, [open]);

  const trimmed = query.trim();
  const activeFilter = useMemo(() => detectFilterToken(query), [query]);

  // Fetch people suggestions when typing `from:...`
  useEffect(() => {
    if (!open || activeFilter?.op !== "from") {
      setPeopleSuggestions([]);
      return;
    }
    const seq = ++peopleSeqRef.current;
    const ctrl = new AbortController();
    const timer = window.setTimeout(() => {
      void searchApi
        .suggestPeople(activeFilter.prefix, 6, ctrl.signal)
        .then((rows) => {
          if (peopleSeqRef.current === seq) setPeopleSuggestions(rows);
        })
        .catch(() => {
          /* ignore aborted/transient suggestion fetch */
        });
    }, 90);
    return () => {
      window.clearTimeout(timer);
      ctrl.abort();
    };
  }, [open, activeFilter?.op, activeFilter?.prefix]);

  const filterSuggestions: FilterSuggestion[] = useMemo(() => {
    if (!activeFilter) return [];
    return buildLocalFilterSuggestions(activeFilter, spaces, peopleSuggestions);
  }, [activeFilter, spaces, peopleSuggestions]);

  // Debounced, abortable server search while typing
  useEffect(() => {
    if (!open) return;
    if (!trimmed && !scopedSpace) {
      setResponse(null);
      setSearchError(null);
      setSearching(false);
      return;
    }
    // Wait until a trailing bare filter token has a value or there are other terms
    const strippedForEmpty = trimmed.replace(/(?:^|\s)(?:in|from|type|before|after|on):$/i, "").trim();
    if (!strippedForEmpty && !scopedSpace) {
      setResponse(null);
      setSearching(false);
      return;
    }
    const seq = ++searchSeqRef.current;
    const ctrl = new AbortController();
    setSearching(true);
    setSearchError(null);
    const timer = window.setTimeout(() => {
      void searchApi
        .search(
          {
            q: trimmed,
            space_id: scopedSpace?.space_id ?? null,
            limit: 5,
          },
          ctrl.signal,
        )
        .then((res) => {
          if (searchSeqRef.current !== seq) return;
          setResponse(res);
          setSearching(false);
        })
        .catch((err: any) => {
          if (ctrl.signal.aborted || searchSeqRef.current !== seq) return;
          setSearching(false);
          if (err?.status === 401) {
            setSearchError("Your session has expired. Sign in again to search.");
            onAuthExpired?.();
          } else if (err?.status === 404 && scopedSpace) {
            setScopedSpace(null);
            setSearchError("That space is no longer available.");
          } else {
            setSearchError((err as Error).message || "Search could not be completed.");
          }
        });
    }, 150);
    return () => {
      window.clearTimeout(timer);
      ctrl.abort();
    };
  }, [open, trimmed, scopedSpace, retryTick, onAuthExpired]);

  const closeAnd = useCallback(
    (fn: () => void) => {
      onOpenChange(false);
      fn();
    },
    [onOpenChange],
  );

  const openHit = useCallback(
    (hit: SearchHit, newTab = false) => {
      const href = hitHref(hit);
      if (newTab) {
        window.open(href, "_blank", "noopener,noreferrer");
        onOpenChange(false);
        return;
      }
      onOpenChange(false);
      onNavigate(hrefToRoute(href));
    },
    [onNavigate, onOpenChange],
  );

  const memberSpaces = useMemo(
    () => spaces.filter((s) => s.member),
    [spaces],
  );

  const recentSpaces = useMemo(() => {
    const byId = new Map(memberSpaces.map((s) => [s.space_id, s]));
    const ordered: Space[] = [];
    for (const id of recentSpaceIds) {
      const sp = byId.get(id);
      if (sp && !sp.archived_at) ordered.push(sp);
    }
    const remaining = memberSpaces
      .filter((s) => !s.archived_at && !ordered.some((o) => o.space_id === s.space_id))
      .sort((a, b) =>
        String(b.last_activity_at || "").localeCompare(String(a.last_activity_at || "")),
      );
    return [...ordered, ...remaining].slice(0, 5);
  }, [memberSpaces, recentSpaceIds]);

  const plainQuery = useMemo(() => stripFilterTokens(trimmed), [trimmed]);
  const qLower = plainQuery.toLowerCase();

  // Build flat ordered entries so selection stays stable across async updates
  const entries: PaletteEntry[] = useMemo(() => {
    const out: PaletteEntry[] = [];

    // 1. Active filter-token suggestions come first when typing `in:`, `from:`, `type:`, `before:`
    if (activeFilter && filterSuggestions.length > 0) {
      for (const sug of filterSuggestions) {
        out.push({
          key: `suggest:${sug.key}`,
          group: `Filter by ${activeFilter.op}`,
          run: () => {
            setQuery((prev) => applyFilterSuggestion(prev, activeFilter, sug.insertValue));
            inputRef.current?.focus();
          },
          render: () => (
            <>
              <span className="cmdk-row-ico">
                <Search size={14} />
              </span>
              <span className="cmdk-row-body">
                <span className="cmdk-row-top">
                  <span className="cmdk-row-title">{sug.label}</span>
                  {sug.detail && <span className="cmdk-row-right">{sug.detail}</span>}
                </span>
              </span>
            </>
          ),
        });
      }
    }

    // 2. Commands (all shown when empty; matched instantaneously while typing)
    type CmdSpec = {
      id: string;
      label: string;
      keywords: string;
      meta?: string;
      pill?: string;
      href?: string;
      icon: React.ReactNode;
      action: () => void;
    };

    const cmds: CmdSpec[] = [
      {
        id: "new-personal",
        label: "New personal agent session",
        keywords: "new personal session chat agent workspace",
        meta: "Private workspace",
        icon: <Sparkles size={14} />,
        action: () => closeAnd(onNewPersonal),
      },
      {
        id: "new-room",
        label: "Start a shared space",
        keywords: "new room shared space create invite",
        meta: "Invite teammates",
        href: routePath({ view: "new-room" }),
        icon: <Plus size={14} />,
        action: () => closeAnd(onNewRoom),
      },
      {
        id: "open-search",
        label: "Open full search page",
        keywords: "search all filters results history",
        meta: "Filters & sort",
        href: routePath({ view: "search" }),
        icon: <Search size={14} />,
        action: () =>
          closeAnd(() =>
            onOpenSearchPage({ q: trimmed, spaceId: scopedSpace?.space_id ?? null }),
          ),
      },
      {
        id: "inbox",
        label: "Open Inbox & approvals",
        keywords: "inbox approvals notifications mentions",
        pill: pendingApprovals > 0 ? `${pendingApprovals} pending` : undefined,
        href: routePath({ view: "inbox" }),
        icon: <Inbox size={14} />,
        action: () => closeAnd(onOpenInbox),
      },
      ...(features["automations.skills"] !== false
        ? [
            {
              id: "skills",
              label: "Skills",
              keywords: "skills templates slash commands prompts",
              meta: "Slash commands",
              href: routePath({ view: "skills" }),
              icon: <Wand2 size={14} />,
              action: () => closeAnd(onOpenSkills),
            },
          ]
        : []),
      ...FEATURE_NAV.filter((f) => f.ready && (!f.flag || features[f.flag] !== false)).map((f) => ({
        id: `feature:${f.label.toLowerCase()}`,
        label: f.label,
        keywords: `${f.label.toLowerCase()} ${f.views.join(" ")}`,
        href: routePath(f.route),
        icon: <f.icon size={14} />,
        action: () => closeAnd(() => onNavigate(f.route)),
      })),
      {
        id: "compliance",
        label: "Compliance",
        keywords: "compliance barriers wall crossings releases audit",
        meta: "Governance",
        href: routePath({ view: "compliance" }),
        icon: <Shield size={14} />,
        action: () => closeAnd(onOpenCompliance),
      },
      ...(hasAdminRole
        ? [
            {
              id: "admin",
              label: "Admin",
              keywords: "admin policy config playbooks divisions",
              meta: "Rules & playbooks",
              href: routePath({ view: "admin", tab: "approvals" }),
              icon: <SlidersHorizontal size={14} />,
              action: () => closeAnd(onOpenAdmin),
            },
          ]
        : []),
      {
        id: "preferences",
        label: "Open Preferences",
        keywords: "preferences settings theme density model keyboard defaults",
        href: routePath({ view: "preferences" }),
        icon: <Settings size={14} />,
        action: () => closeAnd(() => onNavigate({ view: "preferences" })),
      },
      {
        id: "theme",
        label: `Switch to ${isDark ? "light" : "dark"} mode`,
        keywords: "theme dark light appearance color mode",
        icon: isDark ? <Sun size={14} /> : <Moon size={14} />,
        action: () => closeAnd(toggle),
      },
    ];

    // Before typing (and no room scope): Recent spaces first, then Commands
    if (!trimmed && !scopedSpace) {
      for (const s of recentSpaces) {
        const href = routePath({ view: "space", spaceId: s.space_id });
        out.push({
          key: `recent:${s.space_id}`,
          group: "Recent spaces",
          href,
          run: () => closeAnd(() => onSelectSpace(s.space_id)),
          render: () => (
            <>
              <span className="cmdk-row-ico">
                <SpaceKindIcon kind={s.kind} archived={Boolean(s.archived_at)} />
              </span>
              <span className="cmdk-row-body">
                <span className="cmdk-row-top">
                  <span className="cmdk-row-title">{s.name}</span>
                  <span className="cmdk-row-right">
                    {s.activity_state === "working" && (
                      <span className="cmdk-tag is-accent">Working</span>
                    )}
                    {s.activity_state === "needs_input" && (
                      <span className="cmdk-tag is-warn">Approval</span>
                    )}
                    <span>
                      {s.kind === "personal"
                        ? "Personal"
                        : s.kind === "division"
                          ? "Division"
                          : "Shared"}
                    </span>
                  </span>
                </span>
              </span>
            </>
          ),
        });
      }

      for (const c of cmds) {
        out.push({
          key: `cmd:${c.id}`,
          group: "Commands",
          href: c.href,
          run: c.action,
          render: () => (
            <>
              <span className="cmdk-row-ico">{c.icon}</span>
              <span className="cmdk-row-body">
                <span className="cmdk-row-top">
                  <span className="cmdk-row-title">{c.label}</span>
                  <span className="cmdk-row-right">
                    {c.pill && <span className="cmdk-tag is-warn">{c.pill}</span>}
                    {c.meta && <span>{c.meta}</span>}
                  </span>
                </span>
              </span>
            </>
          ),
        });
      }
      return out;
    }

    // While typing: instant matching rooms (unless narrowed to one room)
    const instantRoomIds = new Set<string>();
    if (!scopedSpace && plainQuery) {
      const matchedRooms = memberSpaces
        .filter((s) => s.name.toLowerCase().includes(qLower))
        .slice(0, 4);
      for (const s of matchedRooms) {
        instantRoomIds.add(s.space_id);
        const href = routePath({ view: "space", spaceId: s.space_id });
        out.push({
          key: `room:${s.space_id}`,
          group: "Spaces",
          href,
          run: () => closeAnd(() => onSelectSpace(s.space_id)),
          render: () => (
            <>
              <span className="cmdk-row-ico">
                <SpaceKindIcon kind={s.kind} archived={Boolean(s.archived_at)} />
              </span>
              <span className="cmdk-row-body">
                <span className="cmdk-row-top">
                  <span className="cmdk-row-title">{s.name}</span>
                  <span className="cmdk-row-right">
                    {s.archived_at && <span className="cmdk-tag">{s.closed ? "Closed" : "Archived"}</span>}
                    <span>
                      {s.kind === "personal"
                        ? "Personal"
                        : s.kind === "division"
                          ? "Division"
                          : "Shared"}
                    </span>
                  </span>
                </span>
              </span>
            </>
          ),
        });
      }
    }

    // Matching commands immediately while typing
    if (plainQuery) {
      const matchedCmds = cmds
        .filter(
          (c) =>
            c.label.toLowerCase().includes(qLower) ||
            c.keywords.includes(qLower),
        )
        .slice(0, 4);
      for (const c of matchedCmds) {
        out.push({
          key: `cmd:${c.id}`,
          group: "Commands",
          href: c.href,
          run: c.action,
          render: () => (
            <>
              <span className="cmdk-row-ico">{c.icon}</span>
              <span className="cmdk-row-body">
                <span className="cmdk-row-top">
                  <span className="cmdk-row-title">{c.label}</span>
                  <span className="cmdk-row-right">
                    {c.pill && <span className="cmdk-tag is-warn">{c.pill}</span>}
                    {c.meta && <span>{c.meta}</span>}
                  </span>
                </span>
              </span>
            </>
          ),
        });
      }
    }

    // Server search results grouped by kind
    for (const grp of response?.groups ?? []) {
      for (const hit of grp.items) {
        if (hit.kind === "room" && instantRoomIds.has(hit.id)) continue;
        const href = hitHref(hit);
        const authorLabel = hit.author
          ? hit.author.agent
            ? "Agent"
            : hit.author.name || hit.author.id
          : null;
        const dateLabel = searchDate(hit.created_at);
        const headingTitle =
          hit.title ||
          (hit.kind === "answer"
            ? "Agent answer"
            : hit.kind === "message"
              ? authorLabel || "Message"
              : grp.label);
        out.push({
          key: `hit:${hit.kind}:${hit.id}`,
          group: grp.label,
          href,
          run: () => openHit(hit, false),
          render: () => (
            <>
              <span className="cmdk-row-ico">
                <HitKindIcon kind={hit.kind} />
              </span>
              <span className="cmdk-row-body">
                <span className="cmdk-row-top">
                  <span className="cmdk-row-title">
                    {hit.title ? (
                      <HighlightText text={hit.title} ranges={hit.title_ranges} />
                    ) : (
                      headingTitle
                    )}
                  </span>
                  {hit.page != null && (
                    <span className="cmdk-tag is-accent">p. {hit.page}</span>
                  )}
                  {hit.pages && hit.pages.length > 0 && (
                    <span className="cmdk-tag">+{hit.pages.length} pg</span>
                  )}
                  {hit.older_version && (
                    <span className="cmdk-tag is-warn">Older version</span>
                  )}
                  {hit.reply && <span className="cmdk-tag">Reply</span>}
                  {hit.slug && <span className="cmdk-tag">/{hit.slug}</span>}
                  {dateLabel && <span className="cmdk-row-right">{dateLabel}</span>}
                </span>
                {hit.snippet && (
                  <span className="cmdk-row-snippet">
                    <HighlightText text={hit.snippet} ranges={hit.ranges} />
                  </span>
                )}
                {(hit.space || authorLabel) && (
                  <span className="cmdk-row-meta">
                    {hit.space && (
                      <span>
                        {hit.space.name}
                        {hit.space.archived ? " (Archived)" : ""}
                      </span>
                    )}
                    {authorLabel && <span>{authorLabel}</span>}
                  </span>
                )}
              </span>
            </>
          ),
        });
      }
    }

    // "Ask the agent about ..." with the query prefilled in the current room
    if (plainQuery) {
      const targetName = scopedSpace?.name || currentSpace?.name;
      out.push({
        key: "action:ask-agent",
        group: "Actions",
        run: () => closeAnd(() => onAskAgent(plainQuery)),
        render: () => (
          <>
            <span className="cmdk-row-ico">
              <Sparkles size={14} />
            </span>
            <span className="cmdk-row-body">
              <span className="cmdk-row-top">
                <span className="cmdk-row-title">
                  Ask the agent about “{plainQuery}”
                </span>
                {targetName && (
                  <span className="cmdk-row-right truncate">in {targetName}</span>
                )}
              </span>
            </span>
          </>
        ),
      });
    }

    // Full search page action
    out.push({
      key: "action:full-search",
      group: "Actions",
      href: routePath({
        view: "search",
        initialSpaceId: scopedSpace?.space_id,
      }),
      run: () =>
        closeAnd(() =>
          onOpenSearchPage({ q: trimmed, spaceId: scopedSpace?.space_id ?? null }),
        ),
      render: () => (
        <>
          <span className="cmdk-row-ico">
            <ArrowRight size={14} />
          </span>
          <span className="cmdk-row-body">
            <span className="cmdk-row-top">
              <span className="cmdk-row-title">
                {trimmed ? `View all results for “${trimmed}”` : "Open full search"}
              </span>
              <span className="cmdk-row-right">Filters &amp; sort</span>
            </span>
          </span>
        </>
      ),
    });

    return out;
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
    openHit,
    onNavigate,
    onSelectSpace,
    onNewPersonal,
    onNewRoom,
    onOpenInbox,
    onOpenSkills,
    onOpenCompliance,
    onOpenAdmin,
    onOpenSearchPage,
    onAskAgent,
  ]);

  // Keep selection stable when async results arrive!
  const activeKey = useMemo(() => {
    if (entries.length === 0) return null;
    if (selectedKey && entries.some((e) => e.key === selectedKey)) {
      return selectedKey;
    }
    return entries[0]!.key;
  }, [entries, selectedKey]);

  const activeIndex = useMemo(
    () => (activeKey ? entries.findIndex((e) => e.key === activeKey) : -1),
    [entries, activeKey],
  );

  // Scroll highlighted option into view on keyboard movement
  useEffect(() => {
    if (!open || !activeKey) return;
    const el = listRef.current?.querySelector<HTMLElement>(
      `[data-entry-key="${CSS.escape(activeKey)}"]`,
    );
    el?.scrollIntoView({ block: "nearest" });
  }, [open, activeKey]);

  const grouped = useMemo(() => {
    const groups: { name: string; items: PaletteEntry[] }[] = [];
    for (const item of entries) {
      const last = groups[groups.length - 1];
      if (last && last.name === item.group) last.items.push(item);
      else groups.push({ name: item.group, items: [item] });
    }
    return groups;
  }, [entries]);

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.nativeEvent.isComposing) return;
    if (e.key === "ArrowDown") {
      e.preventDefault();
      if (entries.length === 0) return;
      const next = (activeIndex + 1) % entries.length;
      setSelectedKey(entries[next]!.key);
      return;
    }
    if (e.key === "ArrowUp") {
      e.preventDefault();
      if (entries.length === 0) return;
      const prev = activeIndex <= 0 ? entries.length - 1 : activeIndex - 1;
      setSelectedKey(entries[prev]!.key);
      return;
    }
    if (e.key === "Tab") {
      e.preventDefault();
      // If typing a filter suggestion, Tab completes the selected suggestion
      if (activeFilter && filterSuggestions.length > 0) {
        const chosen =
          (activeIndex >= 0 && entries[activeIndex]?.key.startsWith("suggest:")
            ? entries[activeIndex]
            : entries[0]) ?? null;
        chosen?.run();
        return;
      }
      // Otherwise Tab toggles narrowing search to the current room
      if (currentSpace) {
        setScopedSpace((prev) =>
          prev?.space_id === currentSpace.space_id ? null : currentSpace,
        );
      }
      return;
    }
    if (e.key === "Backspace" && !query && scopedSpace) {
      e.preventDefault();
      setScopedSpace(null);
      return;
    }
    if (e.key === "Enter") {
      e.preventDefault();
      const chosen = activeIndex >= 0 ? entries[activeIndex] : entries[0];
      if (!chosen) return;
      if ((e.metaKey || e.ctrlKey) && chosen.href) {
        window.open(chosen.href, "_blank", "noopener,noreferrer");
        onOpenChange(false);
        return;
      }
      chosen.run();
    }
  };

  if (!open) return null;

  const hasContentHits = (response?.groups.length ?? 0) > 0;
  const noResults =
    Boolean(trimmed) &&
    !searching &&
    !searchError &&
    !hasContentHits &&
    entries.every((e) => e.group === "Actions");

  return (
    <div
      className="overlay cmdk-overlay"
      role="dialog"
      aria-modal="true"
      aria-label="Search everything and commands"
      data-testid="conclave-command-palette"
      onClick={() => onOpenChange(false)}
    >
      <div
        className="cmdk-shell cmdk-search-shell"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="cmdk-search-head">
          <Search size={16} className="text-muted-foreground shrink-0" />

          {scopedSpace && (
            <span className="cmdk-scope-pill" data-testid="cmdk-room-scope">
              <span className="truncate">in: {scopedSpace.name}</span>
              <button
                type="button"
                aria-label="Search all spaces"
                onClick={() => {
                  setScopedSpace(null);
                  inputRef.current?.focus();
                }}
              >
                <X size={12} />
              </button>
            </span>
          )}

          <div className="cmdk-input-row">
            <input
              ref={inputRef}
              type="text"
              role="combobox"
              aria-expanded="true"
              aria-controls="cmdk-results-listbox"
              aria-activedescendant={activeKey ? `cmdk-opt-${activeKey}` : undefined}
              aria-label="Search messages, files, notes, skills, and commands"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={handleKeyDown}
              placeholder={
                scopedSpace
                  ? `Search in ${scopedSpace.name}…`
                  : "Search messages, files, notes, skills, or run a command…"
              }
              className="cmdk-search-input"
              maxLength={300}
            />
            {searching && (
              <Loader2 size={14} className="animate-spin text-muted-foreground shrink-0" />
            )}
            {query && (
              <button
                type="button"
                className="cmdk-clear-btn"
                aria-label="Clear search"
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
              className="cmdk-scope-toggle"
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
            className="cmdk-mobile-close"
            aria-label="Close search"
            onClick={() => onOpenChange(false)}
          >
            <X size={14} />
          </button>
        </div>

        {/* Quick filter hints */}
        <div className="cmdk-filter-bar" aria-label="Search filters">
          <span className="lbl" style={{ fontSize: 11, whiteSpace: "nowrap" }}>
            Filters:
          </span>
          {FILTER_STARTERS.map((f) => (
            <button
              key={f.token}
              type="button"
              className="cmdk-filter-chip"
              onClick={() => {
                setQuery((prev) =>
                  prev.length === 0 || prev.endsWith(" ")
                    ? `${prev}${f.token}`
                    : `${prev} ${f.token}`,
                );
                inputRef.current?.focus();
              }}
            >
              <code>{f.token}</code>
              <span>{f.label}</span>
            </button>
          ))}
        </div>

        {/* Problems or errors */}
        {searchError && (
          <div className="cmdk-banner is-error" role="alert">
            <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
              <AlertTriangle size={14} />
              {searchError}
            </span>
            <button
              type="button"
              className="link-btn"
              onClick={() => setRetryTick((t) => t + 1)}
            >
              Retry
            </button>
          </div>
        )}
        {!searchError && response && response.problems.length > 0 && (
          <div className="cmdk-banner" role="status">
            <span>{response.problems.join(" ")}</span>
          </div>
        )}
        {!searchError && response?.incomplete && (
          <div className="cmdk-banner" role="status">
            <span>Some sources took too long. Narrow your search for complete results.</span>
          </div>
        )}

        {/* Results & commands */}
        <div
          ref={listRef}
          id="cmdk-results-listbox"
          role="listbox"
          className="cmdk-results-list"
        >
          {noResults && (
            <div className="cmdk-empty" style={{ padding: "16px 12px 10px" }}>
              No matching content in your accessible spaces.
            </div>
          )}

          {grouped.map((group) => (
            <div key={group.name}>
              <div className="cmdk-group-head">{group.name}</div>
              {group.items.map((item) => {
                const selected = item.key === activeKey;
                const commonProps = {
                  id: `cmdk-opt-${item.key}`,
                  role: "option" as const,
                  "aria-selected": selected,
                  "data-entry-key": item.key,
                  className: "cmdk-row",
                  onMouseMove: () => {
                    if (selectedKey !== item.key) setSelectedKey(item.key);
                  },
                };
                if (item.href) {
                  return (
                    <a
                      key={item.key}
                      href={item.href}
                      {...commonProps}
                      onClick={(e) => {
                        if (e.metaKey || e.ctrlKey || e.shiftKey || e.button === 1) {
                          onOpenChange(false);
                          return;
                        }
                        e.preventDefault();
                        item.run();
                      }}
                    >
                      {item.render(selected)}
                    </a>
                  );
                }
                return (
                  <button
                    key={item.key}
                    type="button"
                    {...commonProps}
                    onClick={() => item.run()}
                  >
                    {item.render(selected)}
                  </button>
                );
              })}
            </div>
          ))}
        </div>

        <div className="cmdk-footer">
          <div className="cmdk-footer-hints">
            <span className="cmdk-footer-hint">
              <kbd className="cmdk-kbd">↑↓</kbd> Move
            </span>
            <span className="cmdk-footer-hint">
              <kbd className="cmdk-kbd">
                <CornerDownLeft size={10} />
              </kbd>{" "}
              Open
            </span>
            <span className="cmdk-footer-hint">
              <kbd className="cmdk-kbd">⌘↵</kbd> New tab
            </span>
            {currentSpace && (
              <span className="cmdk-footer-hint">
                <kbd className="cmdk-kbd">Tab</kbd>{" "}
                {scopedSpace ? "All spaces" : `Only ${currentSpace.name}`}
              </span>
            )}
          </div>
          <button
            type="button"
            className="link-btn"
            style={{ fontSize: 12 }}
            onClick={() =>
              closeAnd(() =>
                onOpenSearchPage({
                  q: trimmed,
                  spaceId: scopedSpace?.space_id ?? null,
                }),
              )
            }
          >
            Full search →
          </button>
        </div>
      </div>
    </div>
  );
}
