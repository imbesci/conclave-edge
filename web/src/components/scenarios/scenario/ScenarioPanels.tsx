import type { Engine } from "@/lib/calculators/engine/engine";
import type { Result, Run, Value, InputValue, Values } from "@/lib/calculators/engine/engine-types";
import type {
  ScenarioDetail,
  ScenarioDocument,
  ScenarioFormulaDoc,
  ScenarioInputDoc,
  ScenarioOutputDoc,
} from "@/lib/calculators/scenario-types";
import { cn } from "@/lib/utils";
import { SC_KPI } from "../shared/scenario-styles";
import type { Dispatch, SetStateAction } from "react";
import { ScenarioCharts } from "./ScenarioCharts";
import { ModelDetailsPanel } from "./ModelDetailsPanel";
import { SensitivityPanel } from "./SensitivityPanel";
import { SavedCasesPanel } from "./SavedCasesPanel";
import { useCaseActions } from "./hooks/useCaseActions";
import { ScenarioInputsPanel } from "./ScenarioInputsPanel";

type ScenarioResultsPanelProps = { liveResults: Result[]; doc: ScenarioDocument };
export function ScenarioResultsPanel({ liveResults, doc }: ScenarioResultsPanelProps) {
  return (
    <section aria-label="Results">
      <div className="grid grid-cols-[repeat(auto-fit,minmax(185px,1fr))] max-sm:grid-cols-2 gap-2.5">
        {doc.outputs.map((out, idx) => {
          const res = liveResults[idx];
          if (!res) return null;
          return (
            <div key={out.name} className={SC_KPI} data-testid={`scenario-output-${out.name}`}>
              <div className="flex items-start justify-between gap-2">
                <span className="text-[11.5px] font-[550] leading-snug text-[var(--muted-text)] [overflow-wrap:anywhere]">
                  {res.label}
                </span>
                {res.tone === "good" && (
                  <span className="shrink-0 text-[10.5px] font-semibold px-[7px] py-px rounded-full border border-[var(--ok-line)] bg-[var(--ok-bg)] text-[var(--ok-ink)] whitespace-nowrap">
                    Target met
                  </span>
                )}
                {res.tone === "bad" && (
                  <span className="shrink-0 text-[10.5px] font-semibold px-[7px] py-px rounded-full border border-[var(--alert-line)] bg-[var(--alert-bg)] text-[var(--alert-ink)] whitespace-nowrap">
                    Attention
                  </span>
                )}
              </div>
              <div
                className={cn(
                  "text-[22px] max-sm:text-lg font-[620] tracking-[-0.02em] tabular-nums leading-[1.2]",
                  res.tone === "bad" ? "text-[var(--alert-ink)]" : "text-[var(--text)]",
                )}
              >
                {res.text}
              </div>
              {res.reason ? (
                <div className="text-[11.5px] text-[var(--alert-ink)] leading-[1.4]">{res.reason}</div>
              ) : out.note ? (
                <div className="text-[11.5px] text-[var(--muted-text)] leading-[1.4]">{out.note}</div>
              ) : null}
            </div>
          );
        })}
      </div>
    </section>
  );
}
type ScenarioPanelsProps = {
  detail: ScenarioDetail;
  values: Values;
  setValues: Dispatch<SetStateAction<Values>>;
  activeCaseName: string;
  setActiveCaseName: Dispatch<SetStateAction<string>>;
  detailTab: "working" | "periods" | "sources";
  setDetailTab: Dispatch<SetStateAction<"working" | "periods" | "sources">>;
  engine: Engine;
  liveRun: Run;
  liveResults: Result[];
  liveGrid: Value[][] | null;
  scenarioInputs: {
    changedInputs: Set<string>;
    hasChanges: boolean;
    groupedInputs: { name: string; items: ScenarioInputDoc[] }[];
    applyCase: (name: string, overrides: Values) => void;
  };
  resetToBase: () => void;
  openSaveModal: (mode: "case" | "base") => void;
  caseActions: ReturnType<typeof useCaseActions>;
  compareOpen: boolean;
  setCompareOpen: Dispatch<SetStateAction<boolean>>;
  doc: ScenarioDocument;
  canEdit: boolean;
  sens:
    | {
        output: string;
        rows: { input: string; values: InputValue[] };
        columns: { input: string; values: InputValue[] };
      }
    | undefined;
  sensRowInput: ScenarioInputDoc | undefined;
  sensColInput: ScenarioInputDoc | undefined;
  sensOutput: ScenarioOutputDoc | undefined;
  periodLabels: string[];
  perPeriodFormulas: ScenarioFormulaDoc[];
  toneCellCls: (
    tone: string | null | undefined,
  ) =>
    | ""
    | "bg-[var(--ok-bg)] text-[var(--ok-ink)] font-semibold"
    | "bg-[var(--alert-bg)] text-[var(--alert-ink)] font-semibold";
};
export function ScenarioPanels({
  detail,
  values,
  setValues,
  activeCaseName,
  setActiveCaseName,
  detailTab,
  setDetailTab,
  engine,
  liveRun,
  liveResults,
  liveGrid,
  scenarioInputs,
  resetToBase,
  openSaveModal,
  caseActions,
  compareOpen,
  setCompareOpen,
  doc,
  canEdit,
  sens,
  sensRowInput,
  sensColInput,
  sensOutput,
  periodLabels,
  perPeriodFormulas,
  toneCellCls,
}: ScenarioPanelsProps) {
  const { hasChanges, applyCase } = scenarioInputs;

  return (
    <div className="grid grid-cols-[minmax(320px,410px)_minmax(0,1fr)] max-[920px]:grid-cols-1 gap-5 items-start">
      <ScenarioInputsPanel
        detail={detail}
        values={values}
        setValues={setValues}
        setActiveCaseName={setActiveCaseName}
        scenarioInputs={scenarioInputs}
        resetToBase={resetToBase}
        doc={doc}
        periodLabels={periodLabels}
      />

      <div className="flex flex-col gap-[18px] min-w-0">
        <ScenarioResultsPanel liveResults={liveResults} doc={doc} />

        <SavedCasesPanel
          activeCaseName={activeCaseName}
          hasChanges={hasChanges}
          applyCase={applyCase}
          resetToBase={resetToBase}
          openSaveModal={openSaveModal}
          caseActions={caseActions}
          compareOpen={compareOpen}
          setCompareOpen={setCompareOpen}
          doc={doc}
          canEdit={canEdit}
          toneCellCls={toneCellCls}
        />

        {(doc.charts?.length ?? 0) > 0 && (
          <section aria-label="Charts">
            <ScenarioCharts doc={doc} engine={engine} run={liveRun} values={values} />
          </section>
        )}

        {sens && sensRowInput && sensColInput && sensOutput && liveGrid && (
          <SensitivityPanel
            values={values}
            liveGrid={liveGrid}
            sens={sens}
            sensRowInput={sensRowInput}
            sensColInput={sensColInput}
            sensOutput={sensOutput}
            toneCellCls={toneCellCls}
          />
        )}

        <ModelDetailsPanel
          detail={detail}
          detailTab={detailTab}
          setDetailTab={setDetailTab}
          engine={engine}
          liveRun={liveRun}
          doc={doc}
          periodLabels={periodLabels}
          perPeriodFormulas={perPeriodFormulas}
        />
      </div>
    </div>
  );
}
