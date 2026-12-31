import { Badge } from "@/components/ui/Badge";
import type { Space } from "@/lib/api";
import type { DiagramSummary } from "@/lib/diagrams/diagram-types";
import type { AppRoute } from "@/lib/navigation/route-types";
import { dateTime } from "@/lib/format/times";
import { ExternalLink, Loader2, Search, Shapes } from "lucide-react";
import type { Dispatch, SetStateAction } from "react";
import { DG_GRID_CLS, DG_CARD_CLS, DG_META_CLS } from "./diagrams-constants";

type SavedDiagramsSectionProps = {
  navigate: (route: AppRoute, replace?: boolean) => void;
  memberSpaces: Space[];
  items: DiagramSummary[];
  loadingItems: boolean;
  query: string;
  setQuery: Dispatch<SetStateAction<string>>;
  spaceFilter: string;
  setSpaceFilter: Dispatch<SetStateAction<string>>;
  filtered: DiagramSummary[];
};
type SavedDiagramGridProps = {
  navigate: (route: AppRoute, replace?: boolean) => void;
  filtered: DiagramSummary[];
};

function SavedDiagramGrid({ navigate, filtered }: SavedDiagramGridProps) {
  return (
    <div className={DG_GRID_CLS}>
      {filtered.map((item) => (
        <button
          key={item.diagram_id}
          type="button"
          className={DG_CARD_CLS}
          onClick={() => navigate({ view: "diagram", diagramId: item.diagram_id })}
        >
          <div className="flex items-start justify-between gap-2">
            <div className="flex min-w-0 items-center gap-[7px]">
              <Shapes size={14} className="text-muted-foreground shrink-0" />
              <strong className="text-[13.5px] [overflow-wrap:anywhere]">{item.title}</strong>
            </div>
            <Badge variant="outline" className="shrink-0">
              v{item.version}
            </Badge>
          </div>
          {item.description && (
            <div className="lbl text-[12.5px] leading-[1.4]">
              {item.description.length > 110 ? `${item.description.slice(0, 110)}…` : item.description}
            </div>
          )}
          <div className={DG_META_CLS}>
            <span>{item.space_name}</span>
            <span>·</span>
            <span>
              {item.node_count} shape{item.node_count === 1 ? "" : "s"}
            </span>
            {item.edge_count > 0 && (
              <>
                <span>·</span>
                <span>{item.edge_count} links</span>
              </>
            )}
            <span>·</span>
            <span>{dateTime(item.created_at)}</span>
            <ExternalLink size={11} className="ml-auto opacity-60" />
          </div>
        </button>
      ))}
    </div>
  );
}

export function SavedDiagramsSection({
  navigate,
  memberSpaces,
  items,
  loadingItems,
  query,
  setQuery,
  spaceFilter,
  setSpaceFilter,
  filtered,
}: SavedDiagramsSectionProps) {
  return (
    <section className="page-sec" aria-label="Room diagrams">
      <div className="page-sec-head">
        <h2 className="page-sec-title">Saved</h2>
        <div className="flex min-w-0 flex-[0_1_440px] items-center justify-end gap-2 max-sm:flex-[1_1_100%] max-sm:flex-wrap max-sm:justify-start">
          <div className="page-search max-sm:!flex-[1_1_180px]">
            <Search size={14} />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search diagrams"
              aria-label="Search diagrams"
            />
          </div>
          <select
            aria-label="Filter by room"
            className="version-select flex-[0_1_200px] min-w-0 h-8 text-[12.5px] max-sm:!flex-[1_1_140px] max-sm:max-w-full"
            value={spaceFilter}
            onChange={(e) => setSpaceFilter(e.target.value)}
          >
            <option value="all">All rooms</option>
            {memberSpaces.map((sp) => (
              <option key={sp.space_id} value={sp.space_id}>
                {sp.name}
              </option>
            ))}
          </select>
        </div>
      </div>

      {loadingItems ? (
        <div className="lbl flex items-center gap-1.5 py-3">
          <Loader2 size={14} className="animate-spin" />
          Loading diagrams…
        </div>
      ) : filtered.length === 0 ? (
        <div className="page-empty">
          <h2>{items.length === 0 ? "No diagrams saved yet" : "No diagrams match your filter"}</h2>
          <p>
            {items.length === 0
              ? "Start from one of the templates above or ask an agent in any room to draw a diagram."
              : "Try clearing the search box or switching rooms."}
          </p>
        </div>
      ) : (
        <SavedDiagramGrid navigate={navigate} filtered={filtered} />
      )}
    </section>
  );
}
