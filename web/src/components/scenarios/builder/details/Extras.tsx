import { Input } from "@/components/ui/Input";
import { Button } from "@/components/ui/Button";
import type { ScenarioChartDoc } from "@/lib/calculators/scenario-types";
import { Plus, Trash2 } from "lucide-react";
import { type Builder, useBuilder } from "../context";
import { Field, Select, Section, Switch } from "../controls";
import { isNumeric } from "../model/item-types";

type ExtraTableCardProps = {
  b: Builder;
  drawable: (over: string) => { value: string; label: string }[];
  overOptions: { value: string; label: string }[];
  setChart: (index: number, patch: Partial<ScenarioChartDoc>) => void;
  addChart: () => void;
};
function ExtraTableCard({ b, drawable, overOptions, setChart, addChart }: ExtraTableCardProps) {
  const { doc } = b;

  return (
    <div className="cb-card flex flex-col gap-2.5">
      {(doc.charts ?? []).map((chart, index) => (
        <div
          key={index}
          className="grid grid-cols-[minmax(0,1fr)_100px_150px_150px_32px] items-end gap-2 max-sm:grid-cols-2"
        >
          <Field label="Chart title">
            <Input
              value={chart.title}
              maxLength={80}
              onChange={(e) => setChart(index, { title: e.target.value })}
            />
          </Field>
          <Field label="Kind">
            <Select
              value={chart.type}
              options={[
                { value: "line", label: "Line" },
                { value: "bar", label: "Bars" },
              ]}
              onChange={(type) => setChart(index, { type })}
            />
          </Field>
          <Field label="Along the bottom">
            <Select
              value={chart.over}
              options={overOptions}
              onChange={(over) =>
                setChart(index, { over, show: [drawable(over)[0]?.value ?? ""].filter(Boolean) })
              }
            />
          </Field>
          <Field label={chart.show.length > 1 ? `Showing (and ${chart.show.length - 1} more)` : "Showing"}>
            <Select
              value={chart.show[0] ?? ""}
              options={drawable(chart.over)}
              onChange={(name) =>
                setChart(index, { show: [name, ...chart.show.slice(1).filter((n) => n !== name)] })
              }
            />
          </Field>
          <Button
            size="icon"
            variant="ghost"
            aria-label="Remove chart"
            onClick={() =>
              b.changeDoc((d) => ({ ...d, charts: (d.charts ?? []).filter((_, i) => i !== index) }))
            }
          >
            <Trash2 size={13} />
          </Button>
        </div>
      ))}
      <button
        type="button"
        className="cb-link self-start"
        disabled={(doc.charts?.length ?? 0) >= 4 || !overOptions.length}
        onClick={addChart}
      >
        <Plus size={12} className="inline -mt-px" /> Add chart
      </button>
    </div>
  );
}
export function Extras() {
  const b = useBuilder();
  const { doc } = b;
  const scalars = doc.inputs.filter((i) => !i.per_period && i.type !== "date");
  const numbers = scalars.filter((i) => isNumeric(i.type));
  const results = doc.outputs.map((o) => ({ value: o.name, label: o.label }));
  const eachPeriod = doc.formulas
    .filter((f) => b.perPeriod.has(f.name) && f.format !== "yes_no" && f.format !== "date")
    .map((f) => ({ value: f.name, label: f.label }));
  const drawable = (over: string) => (over === "periods" ? eachPeriod : results);
  const axes = scalars.map((i) => ({ value: i.name, label: i.label }));
  const s = doc.sensitivity;
  const canGrid = scalars.length >= 2 && doc.outputs.length >= 1;
  const side = (input: string) => ({ input }) as NonNullable<typeof s>["rows"];
  const overOptions = [
    ...(doc.periods && eachPeriod.length ? [{ value: "periods", label: "Periods" }] : []),
    ...(results.length ? numbers.map((i) => ({ value: i.name, label: i.label })) : []),
  ];
  const setChart = (index: number, patch: Partial<ScenarioChartDoc>) =>
    b.changeDoc((d) => ({
      ...d,
      charts: (d.charts ?? []).map((c, i) => (i === index ? { ...c, ...patch } : c)),
    }));
  const addChart = () => {
    const over = overOptions[0]!.value;
    const first = drawable(over)[0]!;
    b.changeDoc((d) => ({
      ...d,
      charts: [...(d.charts ?? []), { title: first.label, type: "line", over, show: [first.value] }],
    }));
  };

  return (
    <Section title="Table and charts" hint="Shown under the results when the calculator is used">
      <div className="cb-card flex flex-col gap-3">
        <Switch
          checked={Boolean(s)}
          disabled={!s && !canGrid}
          label="Show how one result moves with two inputs"
          onChange={(on) =>
            b.changeDoc((d) => {
              if (on)
                return {
                  ...d,
                  sensitivity: {
                    output: d.outputs[0]!.name,
                    rows: side(scalars[0]!.name),
                    columns: side(scalars[1]!.name),
                  },
                };
              const next = { ...d };
              delete next.sensitivity;
              return next;
            })
          }
        />
        {!s && !canGrid && (
          <span className="text-[12.5px] text-[var(--muted-text)]">Needs two inputs and one result.</span>
        )}
        {s && (
          <div className="grid grid-cols-3 gap-2.5 max-sm:grid-cols-1">
            <Field label="Result">
              <Select
                value={s.output}
                options={results}
                onChange={(output) => b.changeDoc((d) => ({ ...d, sensitivity: { ...s, output } }))}
              />
            </Field>
            {(["rows", "columns"] as const).map((where) => (
              <Field key={where} label={where === "rows" ? "Down the side" : "Across the top"}>
                <Select
                  value={s[where].input}
                  options={axes}
                  onChange={(input) =>
                    b.changeDoc((d) => ({ ...d, sensitivity: { ...s, [where]: side(input) } }))
                  }
                />
              </Field>
            ))}
          </div>
        )}
      </div>
      <ExtraTableCard
        b={b}
        drawable={drawable}
        overOptions={overOptions}
        setChart={setChart}
        addChart={addChart}
      />
    </Section>
  );
}
