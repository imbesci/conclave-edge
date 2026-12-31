import type { Format, Rule } from "@/lib/calculators/engine/engine-types";
import { Select, NumberBox } from "../controls";
import { RULE_WORDS } from "../model/model-types";

const NOT_SET = "none";
const UNIT: Partial<Record<Format, string>> = { percent: "%", bps: "bps", multiple: "x" };

export function RulePicker({
  rule,
  format,
  onChange,
}: {
  rule: Rule | undefined;
  format: Format;
  onChange: (rule: Rule | undefined) => void;
}) {
  if (format === "yes_no") {
    return (
      <Select
        value={rule ? (rule.value ? "yes" : "no") : NOT_SET}
        options={[
          { value: NOT_SET, label: "Not set" },
          { value: "yes", label: "Yes" },
          { value: "no", label: "No" },
        ]}
        onChange={(v) => onChange(v === NOT_SET ? undefined : { op: "=", value: v === "yes" })}
      />
    );
  }
  const value = typeof rule?.value === "number" ? rule.value : 0;
  return (
    <div className="flex items-center gap-1.5">
      <Select
        className={rule ? "!w-[112px] flex-none" : undefined}
        value={rule ? rule.op : NOT_SET}
        options={[
          { value: NOT_SET, label: "Not set" },
          ...RULE_WORDS.map((w) => ({ value: w.op as string, label: w.label })),
        ]}
        onChange={(op) => onChange(op === NOT_SET ? undefined : { op: op as Rule["op"], value })}
      />
      {rule && (
        <>
          <NumberBox
            value={value}
            aria-label="Value"
            className="min-w-0"
            onChange={(v) => v !== undefined && onChange({ op: rule.op, value: v })}
          />
          {UNIT[format] && <span className="text-[12.5px] text-[var(--muted-text)]">{UNIT[format]}</span>}
        </>
      )}
    </div>
  );
}
