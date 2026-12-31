import type { Space } from "@/lib/api";
import { routePath } from "@/lib/navigation/route-path";
import {
  Archive,
  Hash,
  Lock,
  User,
  Inbox,
  Moon,
  Plus,
  Search,
  Settings,
  Shield,
  SlidersHorizontal,
  Sparkles,
  Sun,
  Wand2,
} from "lucide-react";
import { useMemo, type Dispatch, type ReactNode, type RefObject, type SetStateAction } from "react";
import { Tag } from "./CommandTag";
import type { CommandPaletteProps, Entry } from "./command-palette-types";
import type { FeatureFlagMap } from "@/lib/account/feature-flags";
import { FEATURE_NAV } from "@/lib/account/features";
import {
  stripFilterTokens,
  applyFilterSuggestion,
  type ActiveFilterToken,
  type FilterSuggestion,
} from "@/lib/search/filter-suggestions";
import { usePaletteSearch } from "./usePaletteSearch";
import { addSearchHitEntries } from "./add-search-hit-entries";

export const spaceIcon = (kind: string, archived?: boolean) =>
  archived ? (
    <Archive size={14} />
  ) : kind === "personal" ? (
    <User size={14} />
  ) : kind === "division" ? (
    <Hash size={14} />
  ) : (
    <Lock size={14} />
  );
export const kindLabel = (kind: string) =>
  kind === "personal" ? "Personal" : kind === "division" ? "Division" : "Shared";
export function buildPushSpace(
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

function startingCommands({
  pendingApprovals,
  cbRef,
  scopedSpace,
  paletteSearch,
}: UsePaletteEntriesOptions): Cmd[] {
  const { trimmed, closeAnd } = paletteSearch;
  return [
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
  ];
}

function featureCommands({ features, cbRef, paletteSearch }: UsePaletteEntriesOptions): Cmd[] {
  const { closeAnd } = paletteSearch;
  return [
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
  ];
}

function settingsCommands({
  hasAdminRole,
  isDark,
  toggle,
  cbRef,
  paletteSearch,
}: UsePaletteEntriesOptions): Cmd[] {
  const { closeAnd } = paletteSearch;
  return [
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
}

function buildPaletteCommands(options: UsePaletteEntriesOptions) {
  return [...startingCommands(options), ...featureCommands(options), ...settingsCommands(options)];
}

function startCommands(
  options: UsePaletteEntriesOptions,
  activeFilter: ActiveFilterToken | null,
  filterSuggestions: FilterSuggestion[],
  out: Entry[],
) {
  const { inputRef, setQuery } = options;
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

  const cmds = buildPaletteCommands(options);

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
  return { cmds, pushCmd };
}

export function usePaletteEntries(options: UsePaletteEntriesOptions) {
  const {
    currentSpace,
    hasAdminRole,
    pendingApprovals,
    isDark,
    toggle,
    features,
    cbRef,
    scopedSpace,
    paletteSearch,
  } = options;
  const { response, trimmed, activeFilter, filterSuggestions, closeAnd, memberSpaces, recentSpaces } =
    paletteSearch;

  const plainQuery = useMemo(() => stripFilterTokens(trimmed), [trimmed]);
  const qLower = plainQuery.toLowerCase();
  const entries: Entry[] = useMemo(() => {
    const out: Entry[] = [];

    const { cmds, pushCmd } = startCommands(options, activeFilter, filterSuggestions, out);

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
