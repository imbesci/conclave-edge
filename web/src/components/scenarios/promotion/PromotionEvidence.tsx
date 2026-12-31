import type { CalculatorPromotionDetail } from "@/lib/calculators/library-types";
import type { ScenarioDocument } from "@/lib/calculators/scenario-types";
import { cn } from "@/lib/utils";
import { HeadlineMetrics } from "../shared/HeadlineMetrics";
import { SC_TABLE, SC_WORKING_ROW } from "../shared/scenario-styles";
import { fmtJson } from "./calculator-promotion-review-helpers";

type PromotionEvidenceProps = { detail: CalculatorPromotionDetail; snap: ScenarioDocument };
type EvidenceInputsTableProps = { snap: ScenarioDocument };

function EvidenceInputsTable({ snap }: EvidenceInputsTableProps) {
  return (
    <div>
      <div className="lbl font-semibold mb-1.5">Inputs ({snap.inputs?.length ?? 0})</div>
      <div className="overflow-x-auto">
        <table className={cn(SC_TABLE, "text-xs")}>
          <thead>
            <tr>
              <th>Name</th>
              <th>Label</th>
              <th>Type</th>
              <th>Default</th>
              <th>Range / Options</th>
              <th>Note</th>
            </tr>
          </thead>
          <tbody>
            {(snap.inputs ?? []).map((inp) => (
              <tr key={inp.name}>
                <td>
                  <code>{inp.name}</code>
                </td>
                <td>{inp.label}</td>
                <td>
                  {inp.type}
                  {inp.unit ? ` (${inp.unit})` : ""}
                  {inp.per_period ? " · per period" : ""}
                </td>
                <td>
                  <code>{fmtJson(inp.default)}</code>
                </td>
                <td>
                  {inp.options?.length
                    ? inp.options.join(", ")
                    : inp.min !== undefined || inp.max !== undefined
                      ? `${inp.min ?? "−∞"} .. ${inp.max ?? "+∞"}${inp.step !== undefined ? ` (step ${inp.step})` : ""}`
                      : "—"}
                </td>
                <td>{inp.note || "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

type EvidenceLookupTablesProps = { tables: NonNullable<ScenarioDocument["tables"]> };

function EvidenceLookupTables({ tables }: EvidenceLookupTablesProps) {
  return (
    <div>
      <div className="lbl font-semibold mb-1.5">Lookup tables ({tables.length})</div>
      <div className="flex flex-col gap-2">
        {tables.map((tbl) => (
          <div key={tbl.name} className="aside-card">
            <div className="text-[12.5px] mb-1.5">
              <strong>{tbl.label || tbl.name}</strong> (<code>{tbl.name}</code> · type: {tbl.type})
            </div>
            <div className="overflow-x-auto">
              <table className={cn(SC_TABLE, "text-[11.5px]")}>
                <thead>
                  <tr>
                    <th>Key</th>
                    <th>Value</th>
                  </tr>
                </thead>
                <tbody>
                  {(tbl.keys ?? []).map((k, rIdx) => (
                    <tr key={rIdx}>
                      <td>
                        <code>{fmtJson(k)}</code>
                      </td>
                      <td>
                        <code>{fmtJson(tbl.values?.[rIdx])}</code>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

export function PromotionEvidence({ detail, snap }: PromotionEvidenceProps) {
  return (
    <>
      {detail.results && detail.results.length > 0 && (
        <div>
          <div className="lbl font-semibold mb-1.5">Base-case outputs</div>
          <HeadlineMetrics items={detail.results} max={detail.results.length} />
        </div>
      )}

      {snap.periods && (
        <div className="aside-card">
          <div className="lbl font-semibold mb-1">Multi-period schedule</div>
          <div className="lbl text-xs">
            {snap.periods.count} periods
            {snap.periods.labels?.length ? ` (${snap.periods.labels.join(", ")})` : ""}
          </div>
        </div>
      )}

      <EvidenceInputsTable snap={snap} />

      {snap.tables && snap.tables.length > 0 && <EvidenceLookupTables tables={snap.tables} />}

      {detail.working && (
        <div>
          <div className="lbl font-semibold mb-1.5">
            Formulas ({detail.working.length}) · SHA-256 <code>{detail.document_sha256.slice(0, 12)}</code>
          </div>
          <div className="flex flex-col gap-2">
            {detail.working.map((w) => (
              <div key={w.name} className={SC_WORKING_ROW}>
                <div className="text-[13px] leading-[1.55] text-[var(--soft)] flex-[1_1_260px] min-w-0">
                  <strong className="text-[var(--text)]">{w.label}</strong>{" "}
                  <code className="text-[11.5px]">{w.name}</code>
                  {w.per_period && <span className="lbl"> (per period)</span>}
                  <div className="text-[12.5px] mt-0.5">{w.plain}</div>
                  <code className="lbl text-[11.5px]">{w.formula}</code>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      <div>
        <div className="lbl font-semibold mb-1.5">Outputs &amp; thresholds ({snap.outputs?.length ?? 0})</div>
        <div className="flex flex-col gap-1 text-xs">
          {(snap.outputs ?? []).map((o) => {
            const out = typeof o === "string" ? { name: o, label: o } : o;
            return (
              <div key={out.name} className="aside-card !px-2.5 !py-1.5">
                <strong>{out.label || out.name}</strong> (<code>{out.name}</code>)
                {"format" in out && out.format ? ` · ${out.format}` : ""}
                {"good" in out && out.good ? ` · good: ${out.good}` : ""}
                {"bad" in out && out.bad ? ` · bad: ${out.bad}` : ""}
                {"headline" in out && out.headline ? " · headline" : ""}
              </div>
            );
          })}
        </div>
      </div>

      {snap.cases && snap.cases.length > 0 && (
        <div>
          <div className="lbl font-semibold mb-1.5">Saved cases ({snap.cases.length})</div>
          <div className="flex flex-col gap-1 text-xs">
            {snap.cases.map((c) => (
              <div key={c.name} className="aside-card !px-2.5 !py-1.5">
                <strong>{c.name}:</strong> <code>{fmtJson(c.values)}</code>
              </div>
            ))}
          </div>
        </div>
      )}
    </>
  );
}
