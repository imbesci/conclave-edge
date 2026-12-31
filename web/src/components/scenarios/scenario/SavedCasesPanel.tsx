import { Button } from "@/components/ui/Button";
import { formatInput, CANT } from "@/lib/calculators/engine/format-values";
import { type Values } from "@/lib/calculators/engine/engine-types";
import type { ScenarioDocument, ScenarioInputDoc } from "@/lib/calculators/scenario-types";
import { cn } from "@/lib/utils";
import { GitCompare, Plus, Trash2 } from "lucide-react";
import type { Dispatch, SetStateAction } from "react";
import {
  SC_PANEL,
  SC_PANEL_HEAD,
  SC_PANEL_TITLE,
  SC_CASE_PILL,
  SC_CASE_PILL_ON,
  SC_TABLE_WRAP,
  SC_TABLE,
  SC_NUM_CELL,
} from "../shared/scenario-styles";
import { useCaseActions } from "./hooks/useCaseActions";
import { Engine } from "@/lib/calculators/engine/engine";

type SavedCasesPanelProps = {
  activeCaseName: string;
  hasChanges: boolean;
  applyCase: (name: string, overrides: Values) => void;
  resetToBase: () => void;
  openSaveModal: (mode: "case" | "base") => void;
  caseActions: ReturnType<typeof useCaseActions>;
  compareOpen: boolean;
  setCompareOpen: Dispatch<SetStateAction<boolean>>;
  doc: ScenarioDocument;
  canEdit: boolean;
  toneCellCls: (
    tone: string | null | undefined,
  ) =>
    | ""
    | "bg-[var(--ok-bg)] text-[var(--ok-ink)] font-semibold"
    | "bg-[var(--alert-bg)] text-[var(--alert-ink)] font-semibold";
};

type CaseComparisonTableProps = {
  doc: ScenarioDocument;
  toneCellCls: (
    tone: string | null | undefined,
  ) =>
    | ""
    | "bg-[var(--ok-bg)] text-[var(--ok-ink)] font-semibold"
    | "bg-[var(--alert-bg)] text-[var(--alert-ink)] font-semibold";
  comparisonColumns: {
    key: string;
    label: string;
    sub?: string;
    values: Values;
    results: ReturnType<Engine["results"]>;
  }[];
  variedComparisonInputs: ScenarioInputDoc[];
};

function CaseComparisonTable({
  doc,
  toneCellCls,
  comparisonColumns,
  variedComparisonInputs,
}: CaseComparisonTableProps) {
  return (
    <div className={cn(SC_TABLE_WRAP, "mt-3")}>
      <table className={SC_TABLE}>
        <thead>
          <tr>
            <th>Metric</th>
            {comparisonColumns.map((col) => (
              <th key={col.key} className={SC_NUM_CELL} title={col.sub || undefined}>
                <div>{col.label}</div>
                {col.sub && (
                  <div className="lbl font-normal text-[10.5px] max-w-[130px] ml-auto truncate">
                    {col.sub}
                  </div>
                )}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {variedComparisonInputs.length > 0 && (
            <>
              <tr className="[&_td]:bg-[var(--surface-subtle)] [&_td]:text-[11px] [&_td]:font-[650] [&_td]:text-[var(--muted-text)] [&_td]:py-1.5">
                <td colSpan={comparisonColumns.length + 1}>Changed inputs</td>
              </tr>
              {variedComparisonInputs.map((inp) => (
                <tr key={`in-${inp.name}`}>
                  <td>{inp.label}</td>
                  {comparisonColumns.map((col) => (
                    <td key={col.key} className={SC_NUM_CELL}>
                      {formatInput(inp, col.values[inp.name] ?? inp.default)}
                    </td>
                  ))}
                </tr>
              ))}
            </>
          )}
          <tr className="[&_td]:bg-[var(--surface-subtle)] [&_td]:text-[11px] [&_td]:font-[650] [&_td]:text-[var(--muted-text)] [&_td]:py-1.5">
            <td colSpan={comparisonColumns.length + 1}>Outputs</td>
          </tr>
          {doc.outputs.map((out, oi) => (
            <tr key={`out-${out.name}`}>
              <td className="font-[550]">{out.label}</td>
              {comparisonColumns.map((col) => {
                const r = col.results[oi];
                return (
                  <td key={col.key} className={cn(SC_NUM_CELL, toneCellCls(r?.tone))}>
                    {r?.text ?? CANT}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function SavedCasesPanel({
  activeCaseName,
  hasChanges,
  applyCase,
  resetToBase,
  openSaveModal,
  caseActions,
  compareOpen,
  setCompareOpen,
  doc,
  canEdit,
  toneCellCls,
}: SavedCasesPanelProps) {
  const { handleDeleteCase, comparisonColumns, variedComparisonInputs } = caseActions;

  return (
    <section className={SC_PANEL} aria-label="Saved cases">
      <div className={SC_PANEL_HEAD}>
        <h2 className={SC_PANEL_TITLE}>Saved cases</h2>
        <div className="flex gap-1.5 flex-wrap">
          <Button size="sm" variant="ghost" onClick={() => setCompareOpen((o) => !o)}>
            <GitCompare size={13} /> {compareOpen ? "Hide comparison" : "Compare side by side"}
          </Button>
          {canEdit && (
            <Button size="sm" variant="outline" onClick={() => openSaveModal("case")}>
              <Plus size={12} /> Save current as case
            </Button>
          )}
        </div>
      </div>

      <div className="flex items-center gap-[7px] flex-wrap">
        <button
          type="button"
          className={cn(SC_CASE_PILL, activeCaseName === "Base case" && !hasChanges && SC_CASE_PILL_ON)}
          onClick={resetToBase}
        >
          Base case
        </button>
        {(doc.cases ?? []).map((c) => {
          const active = activeCaseName.toLowerCase() === c.name.toLowerCase();
          return (
            <span key={c.name} className="inline-flex items-center gap-0.5">
              <button
                type="button"
                className={cn(SC_CASE_PILL, active && SC_CASE_PILL_ON)}
                title={c.note || undefined}
                onClick={() => applyCase(c.name, c.values)}
              >
                {c.name}
              </button>
              {canEdit && (
                <button
                  type="button"
                  className="icon-tiny"
                  aria-label={`Remove saved case ${c.name}`}
                  title={`Remove "${c.name}"`}
                  onClick={() => void handleDeleteCase(c.name)}
                >
                  <Trash2 size={11} />
                </button>
              )}
            </span>
          );
        })}
      </div>

      {compareOpen && comparisonColumns.length > 1 && (
        <CaseComparisonTable
          doc={doc}
          toneCellCls={toneCellCls}
          comparisonColumns={comparisonColumns}
          variedComparisonInputs={variedComparisonInputs}
        />
      )}
    </section>
  );
}
