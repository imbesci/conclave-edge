import { EvidenceLink } from "@/components/viewers/evidence/EvidenceLink";
import { formatInput, formatValue } from "@/lib/calculators/engine/format-values";
import { Failure } from "@/lib/calculators/engine/failure";
import { Engine } from "@/lib/calculators/engine/engine";
import { type Run } from "@/lib/calculators/engine/engine-types";
import type { ScenarioDetail, ScenarioDocument, ScenarioFormulaDoc } from "@/lib/calculators/scenario-types";
import { cn } from "@/lib/utils";
import type { Dispatch, SetStateAction } from "react";
import { AssumptionTag } from "../shared/AssumptionTag";
import {
  SC_TABLE_WRAP,
  SC_TABLE,
  SC_NUM_CELL,
  SC_PANEL,
  SC_TABS,
  SC_TAB,
  SC_TAB_ON,
  SC_WORKING_ROW,
} from "../shared/scenario-styles";

type ModelDetailsPanelProps = {
  detail: ScenarioDetail;
  detailTab: "working" | "sources" | "periods";
  setDetailTab: Dispatch<SetStateAction<"working" | "sources" | "periods">>;
  engine: Engine;
  liveRun: Run;
  doc: ScenarioDocument;
  periodLabels: string[];
  perPeriodFormulas: ScenarioFormulaDoc[];
};
type ScenarioSourcesProps = { detail: ScenarioDetail; doc: ScenarioDocument };
function ScenarioSources({ detail, doc }: ScenarioSourcesProps) {
  return (
    <div className={SC_TABLE_WRAP} data-testid="scenario-sources">
      <table className={SC_TABLE}>
        <thead>
          <tr>
            <th>Input</th>
            <th className={SC_NUM_CELL}>Starting value</th>
            <th>Basis</th>
            <th>Note</th>
          </tr>
        </thead>
        <tbody>
          {doc.inputs.map((inp) => (
            <tr key={inp.name}>
              <td className="font-[550]">{inp.label}</td>
              <td className={SC_NUM_CELL}>{formatInput(inp, inp.default)}</td>
              <td>
                {inp.source ? (
                  <div className="flex flex-col gap-1">
                    <EvidenceLink evidence={inp.source} context={{ spaceId: detail.space_id }} />
                    {inp.source.quote && <span className="lbl italic">“{inp.source.quote}”</span>}
                  </div>
                ) : (
                  <AssumptionTag setByName={inp.set_by?.name} spaceId={detail.space_id} />
                )}
              </td>
              <td className="lbl">{inp.note || "—"}</td>
            </tr>
          ))}
          {(doc.tables ?? []).map((tbl) => (
            <tr key={`tbl-${tbl.name}`}>
              <td className="font-[550]">{tbl.label} (table)</td>
              <td className={SC_NUM_CELL}>{tbl.keys.length} rows</td>
              <td>
                <AssumptionTag source={tbl.source} spaceId={detail.space_id} />
              </td>
              <td className="lbl">{tbl.note || "—"}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

type LineItemsTableProps = { liveRun: Run; periodLabels: string[]; perPeriodFormulas: ScenarioFormulaDoc[] };

function LineItemsTable({ liveRun, periodLabels, perPeriodFormulas }: LineItemsTableProps) {
  return (
    <div className={SC_TABLE_WRAP}>
      <table className={SC_TABLE}>
        <thead>
          <tr>
            <th>Line item</th>
            {periodLabels.map((lbl, idx) => (
              <th key={idx} className={SC_NUM_CELL}>
                {lbl}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {perPeriodFormulas.map((f) => {
            const arr = liveRun.values[f.name];
            return (
              <tr key={f.name}>
                <td className="font-[550]">{f.label}</td>
                {periodLabels.map((_, idx) => {
                  const v = Array.isArray(arr) ? arr[idx] : null;
                  return (
                    <td key={idx} className={SC_NUM_CELL} title={v instanceof Failure ? v.reason : undefined}>
                      {formatValue(v ?? null, f.format, f.unit, f.decimals)}
                    </td>
                  );
                })}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

export function ModelDetailsPanel({
  detail,
  detailTab,
  setDetailTab,
  engine,
  liveRun,
  doc,
  periodLabels,
  perPeriodFormulas,
}: ModelDetailsPanelProps) {
  return (
    <section className={SC_PANEL} aria-label="Model details">
      <div className={SC_TABS} role="tablist">
        <button
          type="button"
          role="tab"
          aria-selected={detailTab === "working"}
          className={cn(SC_TAB, detailTab === "working" && SC_TAB_ON)}
          onClick={() => setDetailTab("working")}
        >
          Show the working ({detail.working.length})
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={detailTab === "sources"}
          className={cn(SC_TAB, detailTab === "sources" && SC_TAB_ON)}
          onClick={() => setDetailTab("sources")}
        >
          Sources &amp; assumptions ({doc.inputs.length + (doc.tables?.length ?? 0)})
        </button>
        {perPeriodFormulas.length > 0 && (
          <button
            type="button"
            role="tab"
            aria-selected={detailTab === "periods"}
            className={cn(SC_TAB, detailTab === "periods" && SC_TAB_ON)}
            onClick={() => setDetailTab("periods")}
          >
            By period ({periodLabels.length})
          </button>
        )}
      </div>

      {detailTab === "working" && (
        <div className="flex flex-col gap-2" data-testid="scenario-working">
          {detail.working.map((w) => {
            const liveVal = liveRun.values[w.name];
            const formatted = Array.isArray(liveVal)
              ? liveVal.map((item) => formatValue(item, w.format, w.unit)).join(" · ")
              : formatValue(liveVal ?? null, w.format, w.unit);
            return (
              <div key={w.name} className={SC_WORKING_ROW}>
                <div className="text-[13px] leading-[1.55] text-[var(--soft)] flex-[1_1_260px] min-w-0">
                  <strong className="text-[var(--text)]">{w.label}</strong>
                  {w.per_period && <span className="lbl ml-[5px]">(each period)</span>}
                  <span> = </span>
                  {w.parts.map((part, idx) =>
                    typeof part === "string" ? (
                      <span key={idx}>{part}</span>
                    ) : (
                      <span
                        key={idx}
                        className="inline-block px-[5px] mx-px rounded-[5px] bg-[var(--card)] border border-[var(--line)] text-[var(--text)] font-[550] text-[12.5px]"
                      >
                        {engine.label(part.name)}
                      </span>
                    ),
                  )}
                  {w.note && <div className="lbl mt-[3px]">{w.note}</div>}
                </div>
                <div className="font-mono text-[13px] font-semibold text-[var(--text)] whitespace-nowrap">
                  {formatted}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {detailTab === "sources" && <ScenarioSources detail={detail} doc={doc} />}

      {detailTab === "periods" && perPeriodFormulas.length > 0 && (
        <LineItemsTable liveRun={liveRun} periodLabels={periodLabels} perPeriodFormulas={perPeriodFormulas} />
      )}
    </section>
  );
}
