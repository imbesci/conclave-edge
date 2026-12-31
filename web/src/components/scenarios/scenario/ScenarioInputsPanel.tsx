import { formatInput } from "@/lib/calculators/engine/format-values";
import { type Values } from "@/lib/calculators/engine/engine-types";
import type { ScenarioDetail, ScenarioDocument, ScenarioInputDoc } from "@/lib/calculators/scenario-types";
import { cn } from "@/lib/utils";
import type { Dispatch, SetStateAction } from "react";
import {
  SC_PANEL,
  SC_PANEL_HEAD,
  SC_PANEL_TITLE,
  SC_TABLE_WRAP,
  SC_TABLE,
  SC_NUM_CELL,
} from "../shared/scenario-styles";
import { useScenarioInputs } from "./hooks/useScenarioInputs";
import { PerPeriodInputControl } from "./PerPeriodInputControl";
import { ScalarInputControl } from "./ScalarInputControl";

type ScenarioInputsPanelProps = {
  detail: ScenarioDetail;
  values: Values;
  setValues: Dispatch<SetStateAction<Values>>;
  setActiveCaseName: Dispatch<SetStateAction<string>>;
  scenarioInputs: ReturnType<typeof useScenarioInputs>;
  resetToBase: () => void;
  doc: ScenarioDocument;
  periodLabels: string[];
};
type InputGroupsProps = {
  detail: ScenarioDetail;
  values: Values;
  setValues: Dispatch<SetStateAction<Values>>;
  setActiveCaseName: Dispatch<SetStateAction<string>>;
  periodLabels: string[];
  changedInputs: Set<string>;
  groupedInputs: { name: string; items: ScenarioInputDoc[] }[];
};

function InputGroups({
  detail,
  values,
  setValues,
  setActiveCaseName,
  periodLabels,
  changedInputs,
  groupedInputs,
}: InputGroupsProps) {
  return (
    <div className="flex flex-col gap-3.5">
      {groupedInputs.map((grp, gIdx) => (
        <div key={grp.name} className="flex flex-col gap-2">
          {groupedInputs.length > 1 && (
            <div
              className={cn(
                "text-[11px] font-semibold text-[var(--muted-text)]",
                gIdx > 0 && "pt-2 border-t border-[var(--line)]",
              )}
            >
              {grp.name}
            </div>
          )}
          {grp.items.map((inp) =>
            inp.per_period ? (
              <PerPeriodInputControl
                key={`${detail.scenario_id}:${inp.name}`}
                input={inp}
                value={values[inp.name] ?? inp.default}
                labels={periodLabels}
                isChanged={changedInputs.has(inp.name)}
                spaceId={detail.space_id}
                onChange={(next) => {
                  setValues((p) => ({ ...p, [inp.name]: next }));
                  setActiveCaseName("Custom");
                }}
              />
            ) : (
              <ScalarInputControl
                key={`${detail.scenario_id}:${inp.name}`}
                input={inp}
                value={values[inp.name] ?? inp.default}
                isChanged={changedInputs.has(inp.name)}
                spaceId={detail.space_id}
                onChange={(next) => {
                  setValues((p) => ({ ...p, [inp.name]: next }));
                  setActiveCaseName("Custom");
                }}
              />
            ),
          )}
        </div>
      ))}
    </div>
  );
}

export function ScenarioInputsPanel({
  detail,
  values,
  setValues,
  setActiveCaseName,
  scenarioInputs,
  resetToBase,
  doc,
  periodLabels,
}: ScenarioInputsPanelProps) {
  const { changedInputs, hasChanges, groupedInputs } = scenarioInputs;

  return (
    <section className={SC_PANEL} aria-label="Adjustable inputs">
      <div className={SC_PANEL_HEAD}>
        <h2 className={SC_PANEL_TITLE}>Inputs</h2>
        {hasChanges && (
          <button type="button" className="link-btn text-xs" onClick={resetToBase}>
            Reset all
          </button>
        )}
      </div>

      <InputGroups
        detail={detail}
        values={values}
        setValues={setValues}
        setActiveCaseName={setActiveCaseName}
        periodLabels={periodLabels}
        changedInputs={changedInputs}
        groupedInputs={groupedInputs}
      />

      {(doc.tables?.length ?? 0) > 0 && (
        <details className="mt-3.5">
          <summary className="lbl cursor-pointer font-semibold">
            Reference tables ({doc.tables!.length})
          </summary>
          <div className="flex flex-col gap-2.5 mt-2">
            {doc.tables!.map((tbl) => (
              <div key={tbl.name} className={SC_TABLE_WRAP}>
                <div className="text-[12.5px] font-semibold mb-1">{tbl.label}</div>
                <table className={SC_TABLE}>
                  <thead>
                    <tr>
                      <th>{tbl.key_label || "Key"}</th>
                      <th className={SC_NUM_CELL}>{tbl.label}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {tbl.keys.map((k, idx) => (
                      <tr key={idx}>
                        <td>{String(k)}</td>
                        <td className={SC_NUM_CELL}>{formatInput(tbl, tbl.values[idx]!)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ))}
          </div>
        </details>
      )}
    </section>
  );
}
