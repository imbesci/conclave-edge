import { Button } from "@/components/ui/Button";
import type { AppRoute } from "@/lib/navigation/route-types";
import type { ScenarioSummary } from "@/lib/calculators/scenario-types";
import { cn } from "@/lib/utils";
import { plainAuthor } from "@/lib/format/preview";
import { dateTime } from "@/lib/format/times";
import { Loader2, Trash2 } from "lucide-react";
import { HeadlineMetrics } from "../shared/HeadlineMetrics";
import { SC_CARD_GRID, SC_DIR_CARD } from "../shared/scenario-styles";

type RoomCalculatorsSectionProps = {
  navigate: (route: AppRoute, replace?: boolean) => void;
  items: ScenarioSummary[];
  loadingItems: boolean;
  filteredRooms: ScenarioSummary[];
  removingId: string | null;
  removeRoomScenario: (sc: ScenarioSummary) => Promise<void>;
};
export function RoomCalculatorsSection({
  navigate,
  items,
  loadingItems,
  filteredRooms,
  removingId,
  removeRoomScenario,
}: RoomCalculatorsSectionProps) {
  return (
    <section className="page-sec" aria-label="Room calculators">
      {loadingItems ? (
        <div className="lbl flex items-center gap-2 py-3">
          <Loader2 size={14} className="animate-spin" /> Loading room calculators…
        </div>
      ) : filteredRooms.length === 0 ? (
        <div className="page-empty">
          <h2>{items.length === 0 ? "No room calculators yet" : "No calculators match your filter"}</h2>
          <p>
            {items.length === 0
              ? "Open a calculator from the library into a room, or build a custom one."
              : "Try clearing the search box or switching rooms."}
          </p>
        </div>
      ) : (
        <div className={SC_CARD_GRID}>
          {filteredRooms.map((sc) => (
            <article
              key={sc.scenario_id}
              className={cn(SC_DIR_CARD, "is-link hover:border-[var(--line-strong)]")}
            >
              <div className="flex justify-between items-start gap-2">
                <div className="min-w-0 flex-1">
                  <button
                    type="button"
                    className="link-cover !text-sm !font-semibold [overflow-wrap:anywhere]"
                    onClick={() => navigate({ view: "scenario", scenarioId: sc.scenario_id })}
                  >
                    {sc.title}
                  </button>
                  <div className="lbl mt-0.5 [overflow-wrap:anywhere]">
                    {sc.space_name} · v{sc.version}
                    {sc.cases_count > 0
                      ? ` · ${sc.cases_count} saved ${sc.cases_count === 1 ? "case" : "cases"}`
                      : ""}
                  </div>
                </div>
                {sc.can_remove === true && (
                  <Button
                    size="sm"
                    variant="ghost"
                    className="above shrink-0"
                    aria-label={`Remove ${sc.title} from ${sc.space_name}`}
                    title="Remove from room"
                    disabled={removingId === sc.scenario_id}
                    onClick={() => void removeRoomScenario(sc)}
                  >
                    <Trash2 size={12} />
                  </Button>
                )}
              </div>
              {sc.description && (
                <div className="lbl leading-[1.45] [overflow-wrap:anywhere]">
                  {sc.description.length > 130 ? `${sc.description.slice(0, 130)}…` : sc.description}
                </div>
              )}
              <HeadlineMetrics items={sc.headline} max={3} />
              <div className="lbl mt-auto text-[11.5px] [overflow-wrap:anywhere]">
                {sc.saved_by_name ? `Updated by ${plainAuthor(sc.saved_by_name)} · ` : ""}
                {dateTime(sc.created_at)}
              </div>
            </article>
          ))}
        </div>
      )}
    </section>
  );
}
