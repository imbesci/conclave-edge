import { Button } from "@/components/ui/Button";
import type { FormFilter, WidgetForm } from "@/lib/widgets/widget-form";
import type { SourceField } from "@/lib/widgets/widget-types";
import { Plus, X } from "lucide-react";

export const FILTER_OPS: { op: FormFilter["op"]; label: string; for: "text" | "number" }[] = [
  { op: "eq", label: "is", for: "text" },
  { op: "neq", label: "is not", for: "text" },
  { op: "contains", label: "contains", for: "text" },
  { op: "gt", label: "is more than", for: "number" },
  { op: "lt", label: "is less than", for: "number" },
];
type RowLimitFieldsProps = {
  form: WidgetForm;
  change: (patch: Partial<WidgetForm>) => void;
  here: SourceField[];
  texts: SourceField[];
};
export function RowLimitFields({ form, change, here, texts }: RowLimitFieldsProps) {
  return (
    <div className="field" role="group" aria-label="Only include">
      Only include
      {form.filters.map((f, i) => {
        const type = here.find((x) => x.field === f.field)?.type ?? "text";
        const set = (patch: Partial<FormFilter>) =>
          change({ filters: form.filters.map((x, at) => (at === i ? { ...x, ...patch } : x)) });
        return (
          <div key={i} className="widget-row is-tight">
            <select
              className="field-input"
              aria-label="Field"
              value={f.field}
              onChange={(e) => {
                const to = here.find((x) => x.field === e.target.value)!;
                set({
                  field: to.field,
                  ...(to.type === type ? {} : { op: to.type === "number" ? "gt" : "eq", value: "" }),
                });
              }}
            >
              {here.map((x) => (
                <option key={x.field} value={x.field}>
                  {x.label}
                </option>
              ))}
            </select>
            <select
              className="field-input"
              aria-label="Condition"
              value={f.op}
              onChange={(e) => set({ op: e.target.value as FormFilter["op"] })}
            >
              {FILTER_OPS.filter((o) => o.for === type).map((o) => (
                <option key={o.op} value={o.op}>
                  {o.label}
                </option>
              ))}
            </select>
            <input
              className="field-input"
              aria-label="Value"
              type={type === "number" ? "number" : "text"}
              step="any"
              maxLength={200}
              value={f.value}
              onChange={(e) => set({ value: e.target.value })}
            />
            <Button
              variant="ghost"
              size="icon"
              aria-label="Remove this condition"
              onClick={() => change({ filters: form.filters.filter((_x, at) => at !== i) })}
            >
              <X size={14} />
            </Button>
          </div>
        );
      })}
      {form.filters.length < 4 && (
        <Button
          variant="ghost"
          size="sm"
          className="self-start"
          onClick={() =>
            change({ filters: [...form.filters, { field: texts[0]!.field, op: "eq", value: "" }] })
          }
        >
          <Plus size={13} />{" "}
          {form.filters.length ? "Add another condition" : "Everything you can see. Add a condition"}
        </Button>
      )}
    </div>
  );
}
