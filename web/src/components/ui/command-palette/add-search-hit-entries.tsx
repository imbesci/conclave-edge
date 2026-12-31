import type { Space } from "@/lib/api";
import { routePath } from "@/lib/navigation/route-path";
import { hitHref, hrefToRoute, searchDate, splitHighlight } from "@/lib/search/search-hits";
import {
  ArrowRight,
  Sparkles,
  Bot,
  Calculator,
  FileText,
  Lock,
  MessageSquare,
  Pin,
  Radar,
  Search,
  Shapes,
  Table2,
  User,
  Wand2,
} from "lucide-react";
import type { RefObject } from "react";
import { usePaletteSearch } from "./usePaletteSearch";
import type { CommandPaletteProps, Entry } from "./command-palette-types";

export const HIT_ICONS: Record<string, typeof Search> = {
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
export const HighlightText = ({ text, ranges }: { text: string; ranges?: [number, number][] | null }) => (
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
type AddSearchHitEntriesOptions = {
  currentSpace: Space | null | undefined;
  cbRef: RefObject<CommandPaletteProps>;
  scopedSpace: Space | null;
  paletteSearch: ReturnType<typeof usePaletteSearch>;
  plainQuery: string;
  out: Entry[];
  instantRoomIds: Set<string>;
};
export function addSearchHitEntries({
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
