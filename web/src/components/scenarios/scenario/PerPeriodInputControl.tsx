import type { InputValue } from "@/lib/calculators/engine/engine-types";
import type { ScenarioInputDoc } from "@/lib/calculators/scenario-types";
import { cn } from "@/lib/utils";
import { useState, useCallback } from "react";
import { AssumptionTag } from "../shared/AssumptionTag";
import { SC_NUM_INPUT } from "../shared/scenario-styles";
import { DateField } from "./DateField";
import { NumberField } from "./NumberField";
import { INPUT_ROW_CLS } from "./scenario-types";

export function PerPeriodInputControl({
  input,
  value,
  labels,
  isChanged,
  spaceId,
  onChange,
}: {
  input: ScenarioInputDoc;
  value: InputValue;
  labels: string[];
  isChanged: boolean;
  spaceId: string;
  onChange: (next: InputValue) => void;
}) {
  const arr = Array.isArray(value) ? value : labels.map(() => (typeof value === "number" ? value : 0));
  const [problems, setProblems] = useState<Record<number, string | null>>({});
  const setCellProblem = useCallback((idx: number, next: string | null) => {
    setProblems((prev) => (prev[idx] === next ? prev : { ...prev, [idx]: next }));
  }, []);
  const activeProblem = Object.values(problems).find((p): p is string => Boolean(p)) ?? null;

  return (
    <div className={cn(INPUT_ROW_CLS, isChanged && "border-[var(--accent-line)] bg-[var(--accent-bg)]")}>
      <div className="flex items-baseline justify-between gap-2">
        <span className="text-[13px] font-[550] text-[var(--text)] [overflow-wrap:anywhere]">
          {input.label}
        </span>
        <span className="lbl">
          {input.unit || (input.type === "percent" ? "%" : input.type === "bps" ? "bps" : "")}
        </span>
      </div>
      <div className="grid grid-cols-[repeat(auto-fill,minmax(92px,1fr))] gap-1.5">
        {labels.map((lbl, idx) => (
          <div key={idx} className="flex flex-col gap-[3px]">
            <label htmlFor={`sc-pp-${input.name}-${idx}`} className="text-[11px] text-[var(--muted-text)]">
              {lbl}
            </label>
            {input.type === "date" ? (
              <DateField
                id={`sc-pp-${input.name}-${idx}`}
                input={input}
                value={String(arr[idx] ?? "")}
                className={cn(SC_NUM_INPUT, "!text-left")}
                onChange={(v) => {
                  const next = [...arr];
                  next[idx] = v;
                  onChange(next);
                }}
                onProblemChange={(p) => setCellProblem(idx, p)}
              />
            ) : (
              <NumberField
                id={`sc-pp-${input.name}-${idx}`}
                input={input}
                value={Number(arr[idx] ?? 0)}
                onChange={(v) => {
                  const next = [...arr];
                  next[idx] = v;
                  onChange(next);
                }}
                onProblemChange={(p) => setCellProblem(idx, p)}
              />
            )}
          </div>
        ))}
      </div>
      {activeProblem && (
        <div className="text-[11.5px] text-[var(--alert-ink)]" role="alert">
          {activeProblem}
        </div>
      )}
      <div className="flex items-center justify-between gap-2 flex-wrap text-[11.5px] text-[var(--muted-text)]">
        <AssumptionTag source={input.source} setByName={input.set_by?.name} spaceId={spaceId} />
      </div>
    </div>
  );
}
