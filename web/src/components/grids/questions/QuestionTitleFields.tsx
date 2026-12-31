import { ANSWER_TYPE_LABELS } from "@/lib/grids/flag-rules";
import { type GridQuestion, type AnswerType } from "@/lib/grids/grid-types";
import { GRID_INPUT } from "../shared/grid-styles";

export const UNIT_PRESETS = ["$m", "x", "%", "bps", "months", "$", "sq ft"];
type QuestionTitleFieldsProps = {
  value: GridQuestion;
  onChange: (next: GridQuestion) => void;
  lockTypeAndUnit: boolean;
  setType: (nextType: AnswerType) => void;
};
export function QuestionTitleFields({ value, onChange, lockTypeAndUnit, setType }: QuestionTitleFieldsProps) {
  return (
    <div className="grid grid-cols-[1fr_140px_110px] max-[680px]:grid-cols-1 gap-2">
      <div>
        <label className="lbl block mb-1">Column title</label>
        <input
          className={GRID_INPUT}
          value={value.title}
          maxLength={80}
          placeholder="e.g. Max leverage"
          onChange={(e) => onChange({ ...value, title: e.target.value })}
        />
      </div>
      <div>
        <label className="lbl block mb-1">Answer type</label>
        <select
          className="grids-select !w-full !max-w-none"
          value={value.answer_type}
          disabled={lockTypeAndUnit}
          onChange={(e) => setType(e.target.value as AnswerType)}
        >
          {(Object.keys(ANSWER_TYPE_LABELS) as AnswerType[]).map((t) => (
            <option key={t} value={t}>
              {ANSWER_TYPE_LABELS[t]}
            </option>
          ))}
        </select>
      </div>
      <div>
        <label className="lbl block mb-1">Unit</label>
        <input
          className={GRID_INPUT}
          value={value.unit}
          maxLength={20}
          disabled={lockTypeAndUnit || value.answer_type !== "number"}
          placeholder={value.answer_type === "number" ? "e.g. $m, x" : "—"}
          list="conclave-grid-units"
          onChange={(e) => onChange({ ...value, unit: e.target.value })}
        />
        <datalist id="conclave-grid-units">
          {UNIT_PRESETS.map((u) => (
            <option key={u} value={u} />
          ))}
        </datalist>
      </div>
    </div>
  );
}
