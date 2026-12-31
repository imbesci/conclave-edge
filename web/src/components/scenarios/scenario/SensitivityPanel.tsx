import { formatInput, toneOf, formatValue } from "@/lib/calculators/engine/format-values";
import type { Value, Values, InputValue } from "@/lib/calculators/engine/engine-types";
import type { ScenarioInputDoc, ScenarioOutputDoc } from "@/lib/calculators/scenario-types";
import { cn } from "@/lib/utils";
import {
  SC_PANEL,
  SC_PANEL_HEAD,
  SC_PANEL_TITLE,
  SC_TABLE_WRAP,
  SC_TABLE,
  SC_NUM_CELL,
} from "../shared/scenario-styles";
import { valuesEqual } from "./scenario-helpers";

type SensitivityPanelProps = {
  values: Values;
  liveGrid: Value[][];
  sens: {
    output: string;
    rows: { input: string; values: InputValue[] };
    columns: { input: string; values: InputValue[] };
  };
  sensRowInput: ScenarioInputDoc;
  sensColInput: ScenarioInputDoc;
  sensOutput: ScenarioOutputDoc;
  toneCellCls: (
    tone: string | null | undefined,
  ) =>
    | ""
    | "bg-[var(--ok-bg)] text-[var(--ok-ink)] font-semibold"
    | "bg-[var(--alert-bg)] text-[var(--alert-ink)] font-semibold";
};

export function SensitivityPanel({
  values,
  liveGrid,
  sens,
  sensRowInput,
  sensColInput,
  sensOutput,
  toneCellCls,
}: SensitivityPanelProps) {
  return (
    <section className={SC_PANEL} aria-label="Sensitivity table">
      <div className={SC_PANEL_HEAD}>
        <div>
          <h2 className={SC_PANEL_TITLE}>Sensitivity: {sensOutput.label}</h2>
          <div className="lbl mt-0.5">
            Rows: {sensRowInput.label} · Columns: {sensColInput.label}
          </div>
        </div>
      </div>
      <div className={SC_TABLE_WRAP}>
        <table className={SC_TABLE} data-testid="scenario-sensitivity-table">
          <thead>
            <tr>
              <th>
                {sensRowInput.label} \ {sensColInput.label}
              </th>
              {sens.columns.values.map((cv, ci) => (
                <th key={ci} className={SC_NUM_CELL}>
                  {formatInput(sensColInput, cv)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {sens.rows.values.map((rv, ri) => (
              <tr key={ri}>
                <th scope="row">{formatInput(sensRowInput, rv)}</th>
                {sens.columns.values.map((cv, ci) => {
                  const cellVal = liveGrid[ri]?.[ci] ?? null;
                  const isCurrent =
                    valuesEqual(values[sensRowInput.name], rv) && valuesEqual(values[sensColInput.name], cv);
                  return (
                    <td
                      key={ci}
                      className={cn(
                        SC_NUM_CELL,
                        toneCellCls(toneOf(sensOutput, cellVal)),
                        isCurrent && "outline-2 outline-[var(--brand-accent)] -outline-offset-2 font-bold",
                      )}
                    >
                      {formatValue(cellVal, sensOutput.format, sensOutput.unit, sensOutput.decimals)}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
