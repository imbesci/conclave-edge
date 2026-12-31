import { Button } from "@/components/ui/Button";
import type { Person } from "@/lib/api";
import type { GridSummary } from "@/lib/grids/grid-types";
import type { AppRoute } from "@/lib/navigation/route-types";
import { dateTime } from "@/lib/format/times";
import { Trash2 } from "lucide-react";
import { ProgressBar } from "../shared/ProgressBar";
import { LIST_GRID } from "./grids-types";

type GridCardsProps = {
  me: Person;
  navigate: (route: AppRoute, replace?: boolean) => void;
  handleDeleteGrid: (e: React.MouseEvent, g: GridSummary) => Promise<void>;
  filteredGrids: GridSummary[];
};
export function GridCards({ me, navigate, handleDeleteGrid, filteredGrids }: GridCardsProps) {
  return (
    <div className={LIST_GRID}>
      {filteredGrids.map((g) => {
        const pct = g.files > 0 ? Math.round((g.files_done / g.files) * 100) : 100;
        return (
          <article
            key={g.grid_id}
            className="grid-card is-link flex min-w-0 flex-col gap-2.5 rounded-xl border border-border bg-card p-4 text-left shadow-[var(--shadow-card)] transition-[border-color,box-shadow] hover:border-[var(--line-strong)]"
          >
            <div className="flex items-start justify-between gap-2.5 min-w-0">
              <div className="min-w-0 flex-1">
                <button
                  type="button"
                  className="link-cover block w-full truncate text-[15px] font-semibold text-foreground"
                  title={g.title}
                  onClick={() => navigate({ view: "grid", gridId: g.grid_id })}
                >
                  {g.title}
                </button>
                <div className="mt-1 flex items-center gap-2 flex-wrap text-xs text-muted-foreground">
                  <span className="truncate" title={g.space_name}>
                    {g.space_name}
                  </span>
                  <span>· {dateTime(g.updated_at)}</span>
                </div>
              </div>
              {g.created_by === me.principal_id && (
                <Button
                  size="icon"
                  variant="ghost"
                  className="above shrink-0"
                  aria-label={`Delete ${g.title}`}
                  title="Delete data room"
                  onClick={(e) => void handleDeleteGrid(e, g)}
                >
                  <Trash2 size={13} />
                </Button>
              )}
            </div>
            <ProgressBar pct={pct} done={g.open === 0 && g.files > 0} />
            <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground flex-wrap">
              <span>
                {g.files === 0
                  ? "No files yet"
                  : g.open > 0
                    ? `${g.files_done.toLocaleString()} of ${g.files.toLocaleString()} files done`
                    : `${g.files.toLocaleString()} ${g.files === 1 ? "file" : "files"} reviewed`}
              </span>
              <div className="inline-flex gap-2 items-center">
                {g.flagged > 0 && (
                  <span className="text-[var(--warn-ink)] font-medium">{g.flagged} flagged</span>
                )}
                {g.files_failed > 0 && (
                  <span className="text-[var(--alert-ink)] font-medium">{g.files_failed} failed</span>
                )}
              </div>
            </div>
          </article>
        );
      })}
    </div>
  );
}
