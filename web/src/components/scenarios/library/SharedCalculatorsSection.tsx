import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import type { Space } from "@/lib/api";
import type { LibraryCalculatorSummary } from "@/lib/calculators/library-types";
import { BadgeCheck, Bot, Copy, Loader2 } from "lucide-react";
import { HeadlineMetrics } from "../shared/HeadlineMetrics";
import { SC_CARD_GRID, SC_DIR_CARD } from "../shared/scenario-styles";
import { useCalculatorSharing } from "./useCalculatorSharing";
import type { Dispatch, SetStateAction } from "react";

type SharedCalculatorsSectionProps = {
  canUserAuthor: boolean;
  memberSpaces: Space[];
  loadingLib: boolean;
  filteredShared: LibraryCalculatorSummary[];
  calculatorSharing: ReturnType<typeof useCalculatorSharing>;
  stopRequiring: (calc: LibraryCalculatorSummary) => Promise<void>;
  forkToPersonal: (calc: LibraryCalculatorSummary) => Promise<void>;
};
type SharedCalculatorBadgesProps = {
  togglingId: string | null;
  toggleDiscoverable: (calc: LibraryCalculatorSummary) => Promise<void>;
  calc: LibraryCalculatorSummary;
};

function SharedCalculatorBadges({ togglingId, toggleDiscoverable, calc }: SharedCalculatorBadgesProps) {
  return (
    <div className="flex items-center justify-between gap-2">
      <Badge variant={calc.effectively_agent_discoverable ? "accent" : "outline"}>
        <Bot size={11} />
        {calc.effectively_agent_discoverable
          ? "Agent discoverable"
          : calc.agent_discoverable
            ? "Discovery paused (admin flag)"
            : "Manual use only"}
      </Badge>
      {calc.can_manage && (
        <button
          type="button"
          className="link-btn text-[11.5px]"
          disabled={togglingId === calc.calc_id}
          onClick={() => void toggleDiscoverable(calc)}
        >
          {calc.agent_discoverable ? "Pause discovery" : "Request agent discovery"}
        </button>
      )}
    </div>
  );
}

type SharedCalculatorFooterProps = {
  canUserAuthor: boolean;
  stopRequiring: (calc: LibraryCalculatorSummary) => Promise<void>;
  togglingId: string | null;
  setPromoteTarget: Dispatch<
    SetStateAction<{ calc: LibraryCalculatorSummary; kind: "publish" | "update" | "enable_discovery" } | null>
  >;
  calc: LibraryCalculatorSummary;
};

function SharedCalculatorFooter({
  canUserAuthor,
  stopRequiring,
  togglingId,
  setPromoteTarget,
  calc,
}: SharedCalculatorFooterProps) {
  return (
    <div className="flex items-center justify-between gap-2 flex-wrap">
      <span className="flex gap-1.5 flex-wrap min-w-0">
        {calc.required_for?.map((f) => (
          <Badge key={f} variant="accent">
            <BadgeCheck size={11} /> Required for {f}
          </Badge>
        ))}
      </span>
      {calc.can_manage && (
        <span className="flex gap-2.5">
          {calc.agent_discoverable && canUserAuthor && (
            <button
              type="button"
              className="link-btn text-[11.5px]"
              onClick={() => setPromoteTarget({ calc, kind: "enable_discovery" })}
            >
              {calc.required_for?.length ? "Change" : "Make required for a figure"}
            </button>
          )}
          {Boolean(calc.required_for?.length) && (
            <button
              type="button"
              className="link-btn text-[11.5px]"
              disabled={togglingId === calc.calc_id}
              onClick={() => void stopRequiring(calc)}
            >
              Stop requiring
            </button>
          )}
        </span>
      )}
    </div>
  );
}

export function SharedCalculatorsSection({
  canUserAuthor,
  memberSpaces,
  loadingLib,
  filteredShared,
  calculatorSharing,
  stopRequiring,
  forkToPersonal,
}: SharedCalculatorsSectionProps) {
  const { openingId, instantiateCalc, togglingId, setPromoteTarget, toggleDiscoverable } = calculatorSharing;

  return (
    <section className="page-sec" aria-label="Shared and official calculators">
      {loadingLib ? (
        <div className="lbl flex items-center gap-2">
          <Loader2 size={14} className="animate-spin" /> Loading shared calculators…
        </div>
      ) : filteredShared.length === 0 ? (
        <div className="page-empty">
          <h2>No shared calculators found</h2>
          <p>Approved divisional, group, and firm-wide calculators appear here.</p>
        </div>
      ) : (
        <div className={SC_CARD_GRID}>
          {filteredShared.map((calc) => (
            <article key={calc.calc_id} className={SC_DIR_CARD} data-testid={`shared-calc-card-${calc.slug}`}>
              <div className="flex justify-between items-start gap-2">
                <div className="min-w-0">
                  <strong className="text-sm font-semibold [overflow-wrap:anywhere]">{calc.title}</strong>
                  <div className="lbl mt-0.5 flex gap-1.5 flex-wrap items-center">
                    <Badge variant="outline">{calc.scope_label}</Badge>
                    {calc.status === "deprecated" && <Badge variant="destructive">Deprecated</Badge>}
                    <span>
                      <code>{calc.slug}</code> · v{calc.active_version}
                    </span>
                  </div>
                </div>
                <Badge variant="secondary">{calc.category}</Badge>
              </div>

              {calc.description && (
                <div className="lbl leading-[1.45]">
                  {calc.description.length > 130 ? `${calc.description.slice(0, 130)}…` : calc.description}
                </div>
              )}

              <HeadlineMetrics items={calc.headline} max={3} />

              <SharedCalculatorBadges
                togglingId={togglingId}
                toggleDiscoverable={toggleDiscoverable}
                calc={calc}
              />
              {(Boolean(calc.required_for?.length) ||
                (calc.agent_discoverable && calc.can_manage && canUserAuthor)) && (
                <SharedCalculatorFooter
                  canUserAuthor={canUserAuthor}
                  stopRequiring={stopRequiring}
                  togglingId={togglingId}
                  setPromoteTarget={setPromoteTarget}
                  calc={calc}
                />
              )}

              <div className="flex gap-1.5 flex-wrap mt-auto pt-1">
                <Button
                  size="sm"
                  variant="accent"
                  disabled={openingId === calc.calc_id || memberSpaces.length === 0}
                  onClick={() => void instantiateCalc(calc)}
                >
                  {openingId === calc.calc_id ? "Opening…" : "Open in room"}
                </Button>
                {canUserAuthor && (
                  <Button size="sm" variant="outline" onClick={() => void forkToPersonal(calc)}>
                    <Copy size={12} /> Customize copy
                  </Button>
                )}
              </div>
            </article>
          ))}
        </div>
      )}
    </section>
  );
}
