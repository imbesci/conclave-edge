import { snap } from "@/lib/calculators/engine/read-values";
import { formatInput } from "@/lib/calculators/engine/format-values";
import { type InputValue } from "@/lib/calculators/engine/engine-types";
import type { ScenarioInputDoc } from "@/lib/calculators/scenario-types";
import { cn } from "@/lib/utils";
import { type Dispatch, type SetStateAction, useState } from "react";
import { INPUT_ROW_CLS } from "./scenario-types";
import { DateField } from "./DateField";
import { NumberField } from "./NumberField";
import { AssumptionTag } from "../shared/AssumptionTag";
import { SC_RANGE, SC_SWITCH, SC_TEXT_INPUT } from "../shared/scenario-styles";

export const fillOf = (value: number, min: number, max: number) =>
  max > min ? Math.min(100, Math.max(0, ((value - min) / (max - min)) * 100)) : 0;
export const NUMERIC_TYPES = new Set(["number", "percent", "bps", "multiple", "currency"]);
type SliderInputProps = {
  input: ScenarioInputDoc;
  value: InputValue;
  onChange: (next: InputValue) => void;
  id: string;
  unitSuffix: string;
  setProblem: Dispatch<SetStateAction<string | null>>;
};

function SliderInput({ input, value, onChange, id, unitSuffix, setProblem }: SliderInputProps) {
  return (
    <div className="grid grid-cols-[minmax(0,1fr)_114px] max-sm:grid-cols-[minmax(0,1fr)_98px] gap-2.5 max-sm:gap-2 items-center">
      <input
        type="range"
        className={SC_RANGE}
        aria-label={`${input.label} slider`}
        min={Number(input.min ?? 0)}
        max={Number(input.max ?? 100)}
        step={input.step ?? "any"}
        value={Number(value)}
        style={
          {
            "--at": `${fillOf(Number(value), Number(input.min ?? 0), Number(input.max ?? 100))}%`,
          } as React.CSSProperties
        }
        onChange={(e) => {
          setProblem(null);
          onChange(snap(input, Number(e.target.value)));
        }}
      />
      <NumberField
        id={id}
        input={input}
        value={Number(value)}
        ariaLabel={`${input.label} value${unitSuffix ? ` (${unitSuffix})` : ""}`}
        onChange={onChange}
        onProblemChange={setProblem}
      />
    </div>
  );
}

type SwitchInputProps = { value: InputValue; onChange: (next: InputValue) => void; id: string };

function SwitchInput({ value, onChange, id }: SwitchInputProps) {
  return (
    <div>
      <button
        id={id}
        type="button"
        role="switch"
        aria-checked={Boolean(value)}
        className={SC_SWITCH}
        onClick={() => onChange(!value)}
      >
        {value ? "On" : "Off"}
      </button>
    </div>
  );
}

export function ScalarInputControl({
  input,
  value,
  isChanged,
  spaceId,
  onChange,
}: {
  input: ScenarioInputDoc;
  value: InputValue;
  isChanged: boolean;
  spaceId: string;
  onChange: (next: InputValue) => void;
}) {
  const id = `sc-in-${input.name}`;
  const isNumeric = NUMERIC_TYPES.has(input.type);
  const unitSuffix =
    input.type === "percent"
      ? "%"
      : input.type === "bps"
        ? "bps"
        : input.type === "multiple"
          ? "x"
          : input.unit || "";
  const [problem, setProblem] = useState<string | null>(null);
  return (
    <div className={cn(INPUT_ROW_CLS, isChanged && "border-[var(--accent-line)] bg-[var(--accent-bg)]")}>
      <div className="flex items-baseline justify-between gap-2">
        <label htmlFor={id} className="text-[13px] font-[550] text-[var(--text)] [overflow-wrap:anywhere]">
          {input.label}
        </label>
        <span className="lbl tabular-nums whitespace-nowrap">{formatInput(input, value)}</span>
      </div>

      {isNumeric && (
        <SliderInput
          input={input}
          value={value}
          onChange={onChange}
          id={id}
          unitSuffix={unitSuffix}
          setProblem={setProblem}
        />
      )}

      {input.type === "choice" && (
        <select
          id={id}
          className="sc-select !w-full !max-w-none"
          value={String(value)}
          onChange={(e) => onChange(e.target.value)}
        >
          {(input.options ?? []).map((opt) => (
            <option key={opt} value={opt}>
              {opt}
            </option>
          ))}
        </select>
      )}

      {input.type === "switch" && <SwitchInput value={value} onChange={onChange} id={id} />}

      {input.type === "date" && (
        <DateField
          id={id}
          input={input}
          value={String(value)}
          className={SC_TEXT_INPUT}
          onChange={onChange}
          onProblemChange={setProblem}
        />
      )}

      {problem && (
        <div className="text-[11.5px] text-[var(--alert-ink)]" role="alert">
          {problem}
        </div>
      )}

      <div className="flex items-center justify-between gap-2 flex-wrap text-[11.5px] text-[var(--muted-text)]">
        <div className="flex items-center gap-1.5 flex-wrap">
          <AssumptionTag source={input.source} setByName={input.set_by?.name} spaceId={spaceId} />
          {isChanged && <span className="lbl">Base: {formatInput(input, input.default)}</span>}
        </div>
        {input.note && <span title={input.note}>{input.note}</span>}
      </div>
    </div>
  );
}
