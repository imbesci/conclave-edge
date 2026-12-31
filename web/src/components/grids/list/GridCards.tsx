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
          <div
            key={g.grid_id}
            role="button"
            tabIndex={0}
            className="grid-card flex flex-col gap-2.5 px-4 py-[15px] rounded-[10px] border border-[var(--line)] bg-[var(--card)] shadow-[var(--shadow-card)] text-left cursor-pointer transition-[border-color,box-shadow] min-w-0 hover:border-[var(--line-strong)] focus-visible:outline-2 focus-visible:outline-[var(--ring)] focus-visible:outline-offset-2"
            onClick={() => navigate({ view: "grid", gridId: g.grid_id })}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                navigate({ view: "grid", gridId: g.grid_id });
              }
            }}
          >
            <div className="flex items-start justify-between gap-2.5 min-w-0">
              <div className="min-w-0 flex-1">
                <div
                  className="text-[15px] font-semibold text-[var(--text)] truncate min-w-0"
                  title={g.title}
                >
                  {g.title}
                </div>
                <div className="mt-[3px] flex items-center gap-2 flex-wrap text-xs text-[var(--muted-text)]">
                  <span className="truncate" title={g.space_name}>
                    {g.space_name}
                  </span>
                  <span>{dateTime(g.updated_at)}</span>
                </div>
              </div>
              {g.created_by === me.principal_id && (
                <Button
                  size="icon"
                  variant="ghost"
                  aria-label={`Delete ${g.title}`}
                  title="Delete review grid"
                  onClick={(e) => void handleDeleteGrid(e, g)}
                >
                  <Trash2 size={13} />
                </Button>
              )}
            </div>
            <ProgressBar pct={pct} done={g.open === 0 && g.files > 0} />
            <div className="flex items-center justify-between gap-2 text-xs text-[var(--muted-text)] flex-wrap">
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
          </div>
        );
      })}
    </div>
  );
}
