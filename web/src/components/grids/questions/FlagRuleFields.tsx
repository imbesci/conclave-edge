import type { GridQuestion, FlagRuleWhen, FlagRule } from "@/lib/grids/grid-types";
import { GRID_INPUT } from "../shared/grid-styles";

type FlagRuleFieldsProps = {
  value: GridQuestion;
  onChange: (next: GridQuestion) => void;
  rules: { value: FlagRuleWhen; label: string; needsValue: boolean }[];
  activeRule: FlagRule | null;
  selectedRuleMeta: { value: FlagRuleWhen; label: string; needsValue: boolean } | null | undefined;
  setRuleWhen: (whenStr: string) => void;
};
export function FlagRuleFields({
  value,
  onChange,
  rules,
  activeRule,
  selectedRuleMeta,
  setRuleWhen,
}: FlagRuleFieldsProps) {
  return (
    <div className="flex gap-2 flex-wrap items-end">
      <div className="min-w-[150px]">
        <label className="lbl block mb-1">Flag rule (optional)</label>
        <select
          className="grids-select !w-full !max-w-none"
          value={activeRule?.when ?? ""}
          onChange={(e) => setRuleWhen(e.target.value)}
        >
          <option value="">No automatic flag</option>
          {rules.map((r) => (
            <option key={r.value} value={r.value}>
              Flag when: {r.label}
            </option>
          ))}
        </select>
      </div>

      {activeRule && selectedRuleMeta?.needsValue && (
        <div className="min-w-[130px] flex-[0_1_160px]">
          <label className="lbl block mb-1">Threshold / value</label>
          {value.answer_type === "yes_no" ? (
            <select
              className="grids-select !w-full !max-w-none"
              value={activeRule.value}
              onChange={(e) => onChange({ ...value, flag_rule: { ...activeRule, value: e.target.value } })}
            >
              <option value="Yes">Yes</option>
              <option value="No">No</option>
            </select>
          ) : value.answer_type === "choice" && value.options.length > 0 ? (
            <select
              className="grids-select !w-full !max-w-none"
              value={activeRule.value}
              onChange={(e) => onChange({ ...value, flag_rule: { ...activeRule, value: e.target.value } })}
            >
              <option value="">Pick choice…</option>
              {value.options.map((opt) => (
                <option key={opt} value={opt}>
                  {opt}
                </option>
              ))}
            </select>
          ) : (
            <input
              className={GRID_INPUT}
              type={value.answer_type === "date" ? "date" : "text"}
              value={activeRule.value}
              placeholder={value.answer_type === "number" ? "e.g. 6" : "Value"}
              onChange={(e) => onChange({ ...value, flag_rule: { ...activeRule, value: e.target.value } })}
            />
          )}
        </div>
      )}

      {activeRule && (
        <div className="flex-[1_1_180px]">
          <label className="lbl block mb-1">Flag explanation (optional)</label>
          <input
            className={GRID_INPUT}
            value={activeRule.note}
            maxLength={200}
            placeholder="e.g. High for a maintenance covenant."
            onChange={(e) => onChange({ ...value, flag_rule: { ...activeRule, note: e.target.value } })}
          />
        </div>
      )}
    </div>
  );
}
