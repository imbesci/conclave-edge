import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import type { Space } from "@/lib/api";
import type { AppRoute } from "@/lib/navigation/route-types";
import type { LibraryCalculatorSummary } from "@/lib/calculators/library-types";
import { cn } from "@/lib/utils";
import { Bot, Edit3, Lock, Plus, Send, Trash2 } from "lucide-react";
import { HeadlineMetrics } from "../shared/HeadlineMetrics";
import { SC_CARD_GRID, SC_DIR_CARD } from "../shared/scenario-styles";
import { useCalculatorSharing } from "./useCalculatorSharing";
import { CardGridSkeleton } from "@/components/ui/Skeleton";
import { EmptyState } from "@/components/ui/EmptyState";
import { Switch } from "@/components/ui/Switch";

type PersonalCalculatorsSectionProps = {
  navigate: (route: AppRoute, replace?: boolean) => void;
  canUserAuthor: boolean;
  memberSpaces: Space[];
  loadingLib: boolean;
  personalCalcs: LibraryCalculatorSummary[];
  filteredPersonal: LibraryCalculatorSummary[];
  calculatorSharing: ReturnType<typeof useCalculatorSharing>;
  archivePersonal: (calc: LibraryCalculatorSummary) => Promise<void>;
  effectiveAgentsOn: boolean;
};
export function PersonalCalculatorsSection({
  navigate,
  canUserAuthor,
  memberSpaces,
  loadingLib,
  personalCalcs,
  filteredPersonal,
  calculatorSharing,
  archivePersonal,
  effectiveAgentsOn,
}: PersonalCalculatorsSectionProps) {
  const { openingId, instantiateCalc, togglingId, setPromoteTarget, toggleDiscoverable } = calculatorSharing;

  return (
    <section className="page-sec" aria-label="My personal calculators">
      {loadingLib ? (
        <CardGridSkeleton count={3} />
      ) : filteredPersonal.length === 0 ? (
        <EmptyState
          icon={<Bot size={20} />}
          title={personalCalcs.length === 0 ? "No personal calculators yet" : "No matching calculators"}
          description={
            personalCalcs.length === 0
              ? "Build a custom calculator private to you, opt it into agent discovery to test it in your personal chats, then submit it for divisional or firm-wide approval."
              : "Try clearing the search box."
          }
          action={
            canUserAuthor && personalCalcs.length === 0 ? (
              <Button variant="accent" onClick={() => navigate({ view: "calculator-builder" })}>
                <Plus size={14} /> Build calculator from scratch
              </Button>
            ) : undefined
          }
        />
      ) : (
        <div className={SC_CARD_GRID}>
          {filteredPersonal.map((calc) => (
            <article
              key={calc.calc_id}
              className={SC_DIR_CARD}
              data-testid={`personal-calc-card-${calc.slug}`}
            >
              <div className="flex justify-between items-start gap-2">
                <div className="min-w-0">
                  <strong className="text-sm font-semibold [overflow-wrap:anywhere]">{calc.title}</strong>
                  <div className="lbl mt-0.5 flex items-center gap-1.5 flex-wrap">
                    <span className="inline-flex items-center gap-[3px]">
                      <Lock size={11} /> Only you
                    </span>
                    <span>
                      · <code>{calc.slug}</code> · v{calc.active_version}
                    </span>
                  </div>
                </div>
                <Badge variant="outline">{calc.category}</Badge>
              </div>

              {calc.description && (
                <div className="lbl leading-[1.45]">
                  {calc.description.length > 130 ? `${calc.description.slice(0, 130)}…` : calc.description}
                </div>
              )}

              <HeadlineMetrics items={calc.headline} max={3} />

              <div
                className={cn(
                  "flex items-center justify-between gap-2 px-3 py-2 rounded-lg border border-border",
                  calc.agent_discoverable && "bg-[var(--accent-bg)] border-[var(--accent-line)]",
                )}
              >
                <div className="flex flex-col gap-px min-w-0">
                  <span className="text-xs font-[550] inline-flex items-center gap-[5px]">
                    <Bot size={13} /> Agent discoverable
                  </span>
                  <span className="lbl text-[11px]">
                    {!calc.agent_discoverable
                      ? "Private — agents cannot discover this"
                      : effectiveAgentsOn
                        ? "Active in your personal chats"
                        : "Saved (paused while admin flag is off)"}
                  </span>
                </div>
                <Switch
                  checked={calc.agent_discoverable}
                  aria-label={`Toggle agent discoverable for ${calc.title}`}
                  data-testid={`toggle-discoverable-${calc.slug}`}
                  disabled={togglingId === calc.calc_id}
                  onCheckedChange={() => void toggleDiscoverable(calc)}
                />
              </div>

              {calc.pending_promotion && (
                <div className="lbl text-[11.5px] !text-[var(--brand-accent)]">
                  Pending approval → {calc.pending_promotion.target_scope} (
                  {calc.pending_promotion.target_slug})
                </div>
              )}

              <div className="flex gap-1.5 flex-wrap mt-auto pt-1">
                {calc.can_edit && (
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => navigate({ view: "calculator-builder", calcId: calc.calc_id })}
                  >
                    <Edit3 size={12} /> Edit
                  </Button>
                )}
                {calc.can_promote && (
                  <Button
                    size="sm"
                    variant="accent"
                    data-testid={`promote-btn-${calc.slug}`}
                    onClick={() => setPromoteTarget({ calc, kind: "publish" })}
                  >
                    <Send size={12} /> Share / Promote
                  </Button>
                )}
                {canUserAuthor && (
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={openingId === calc.calc_id || memberSpaces.length === 0}
                    onClick={() => void instantiateCalc(calc)}
                  >
                    {openingId === calc.calc_id ? "Opening…" : "Open in space"}
                  </Button>
                )}
                <Button
                  size="sm"
                  variant="ghost"
                  aria-label={`Archive ${calc.title}`}
                  onClick={() => void archivePersonal(calc)}
                >
                  <Trash2 size={12} />
                </Button>
              </div>
            </article>
          ))}
        </div>
      )}
    </section>
  );
}
