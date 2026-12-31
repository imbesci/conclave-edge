import type { Artifact } from "@/lib/api";
import { navigateToScenario } from "@/lib/calculators/scenarios-api";
import { type ScenarioHeadline } from "@/lib/calculators/scenario-types";
import { ArrowUpRight, Plus, Trash2 } from "lucide-react";
import type { RefObject, Dispatch, SetStateAction } from "react";

type CalculatorsSectionProps = {
  closed: boolean;
  calcHeadingRef: RefObject<HTMLSpanElement | null>;
  setScenarioPickerOpen: Dispatch<SetStateAction<boolean>>;
  removingScenarioId: string | null;
  roomScenarios: Artifact[];
  removeScenario: (sc: Artifact) => Promise<void>;
};

export function CalculatorsSection({
  closed,
  calcHeadingRef,
  setScenarioPickerOpen,
  removingScenarioId,
  roomScenarios,
  removeScenario,
}: CalculatorsSectionProps) {
  return (
    <section className="sidecard-sec" aria-label="Calculators">
      <div className="sidecard-head">
        <span ref={calcHeadingRef} tabIndex={-1} className="sidecard-title">
          {roomScenarios.length === 1 ? "Linked calculator" : "Calculators"}
        </span>
        {!closed && (
          <button
            type="button"
            className="icon-tiny"
            title="New calculator"
            aria-label="New calculator"
            onClick={() => setScenarioPickerOpen(true)}
          >
            <Plus size={14} />
          </button>
        )}
      </div>
      {roomScenarios.length > 0 ? (
        <div className="sidecard-list">
          {roomScenarios.map((sc) => {
            const title = sc.title || sc.name;
            const hl = Array.isArray(sc.meta?.headline)
              ? (sc.meta.headline as ScenarioHeadline[]).slice(0, 2)
              : [];
            return (
              <div key={sc.artifact_id} className="sidecard-calc-card is-link">
                <div className="sidecard-calc-top">
                  <button
                    type="button"
                    className="link-cover sidecard-calc-title truncate"
                    onClick={() => navigateToScenario(sc.artifact_id)}
                  >
                    {title}
                  </button>
                  <span className="sidecard-calc-open">
                    {sc.version ? <span className="lbl">v{sc.version}</span> : null}
                    <ArrowUpRight size={13} aria-hidden="true" />
                    {!closed && sc.can_remove === true && (
                      <button
                        type="button"
                        className="icon-tiny sidecard-row-act above"
                        title="Remove calculator from this room"
                        aria-label={`Remove ${title} from room`}
                        disabled={removingScenarioId === sc.artifact_id}
                        onClick={() => void removeScenario(sc)}
                      >
                        <Trash2 size={11} />
                      </button>
                    )}
                  </span>
                </div>
                {hl.length > 0 && (
                  <div className="sidecard-calc-nums">
                    {hl.map((h, i) => (
                      <div key={i} className="sidecard-calc-stat">
                        <span className="sidecard-calc-k">{h.label}</span>
                        <strong className="sidecard-calc-v">{h.text}</strong>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      ) : (
        <div className="sidecard-empty">
          {closed ? "No calculators linked." : "Add a calculator model with +."}
        </div>
      )}
    </section>
  );
}
