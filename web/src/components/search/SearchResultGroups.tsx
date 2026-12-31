import { hitHref, searchDate, splitHighlight } from "@/lib/search/search-hits";
import { type SearchGroup, type SearchHit } from "@/lib/search/search-types";
import { cn } from "@/lib/utils";
import {
  Archive,
  Hash,
  Loader2,
  Search,
  Bot,
  Calculator,
  FileText,
  Lock,
  MessageSquare,
  Pin,
  Radar,
  Shapes,
  Table2,
  User,
  Wand2,
  type LucideIcon,
} from "lucide-react";
import { Badge } from "../ui/Badge";
import { Button } from "../ui/Button";
import { useSearchController } from "./useSearchController";
import type { SearchFilters } from "./search-types";

export const KIND_ICONS: Record<string, LucideIcon> = {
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
export function HighlightText({ text, ranges }: { text: string; ranges?: [number, number][] | null }) {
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
export function KindIcon({ kind }: { kind: string }) {
  const Icon = KIND_ICONS[kind] ?? Search;
  return <Icon size={14} />;
}
type SearchResultGroupsProps = {
  setFilter: <K extends keyof SearchFilters>(key: K, value: SearchFilters[K]) => void;
  selectedKind: string;
  sort: "best" | "newest";
  groups: SearchGroup[];
  searchController: ReturnType<typeof useSearchController>;
  openHit: (e: React.MouseEvent, hit: SearchHit) => void;
};
export function SearchResultGroups({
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
