import { SegmentedControl } from "@/components/affectui/segmented-control";
import { Button } from "@/components/ui/Button";
import { type WidgetForm, type Metric, OPS, metricKey } from "@/lib/widgets/widget-form";
import { type SourceField, type WidgetSources, type Block } from "@/lib/widgets/widget-types";
import { Plus, X } from "lucide-react";
import { RowLimitFields } from "./RowLimitFields";
import { BLOCKS } from "./widget-constants";
import { WidgetRowFields } from "./WidgetRowFields";

export const COMPARE: [number, string][] = [
  [0, "Nothing"],
  [1, "Yesterday"],
  [7, "7 days earlier"],
  [30, "30 days earlier"],
  [365, "A year earlier"],
];
type FigureFieldsProps = {
  form: WidgetForm;
  change: (patch: Partial<WidgetForm>) => void;
  numbers: SourceField[];
  ops: { op: Metric["op"]; label: string; prefix: string }[];
  metrics: Metric[];
  setMetric: (i: number, m: Metric) => void;
  next: Metric | undefined;
};
function FigureFields({ form, change, numbers, ops, metrics, setMetric, next }: FigureFieldsProps) {
  return (
    <div className="field" role="group" aria-label="Figures">
      {form.block === "table" ? "Columns" : "Figure"}
      {metrics.map((m, i) => (
        <div key={i} className="widget-row is-tight">
          <select
            className="field-input"
            aria-label="How to work it out"
            value={m.op}
            onChange={(e) => {
              const op = e.target.value as Metric["op"];
              setMetric(i, {
                op,
                field: op === "count" || op === "used" ? "" : m.field || numbers[0]!.field,
              });
            }}
          >
            {ops.map((o) => (
              <option key={o.op} value={o.op}>
                {o.label}
              </option>
            ))}
          </select>
          {m.op !== "count" && m.op !== "used" && (
            <select
              className="field-input"
              aria-label="Figure"
              value={m.field}
              onChange={(e) => setMetric(i, { ...m, field: e.target.value })}
            >
              {numbers.map((f) => (
                <option key={f.field} value={f.field}>
                  {f.label}
                </option>
              ))}
            </select>
          )}
          {metrics.length > 1 && (
            <Button
              variant="ghost"
              size="icon"
              aria-label="Remove this column"
              onClick={() => change({ metrics: metrics.filter((_m, at) => at !== i) })}
            >
              <X size={14} />
            </Button>
          )}
        </div>
      ))}
      {form.block === "table" && metrics.length < 4 && next && (
        <Button
          variant="ghost"
          size="sm"
          className="self-start"
          onClick={() => change({ metrics: [...metrics, next] })}
        >
          <Plus size={13} /> Add a column
        </Button>
      )}
    </div>
  );
}

type DataFieldOptionsProps = {
  form: WidgetForm;
  change: (patch: Partial<WidgetForm>) => void;
  sources: WidgetSources;
  here: SourceField[];
  numbers: SourceField[];
  texts: SourceField[];
  ops: { op: Metric["op"]; label: string; prefix: string }[];
  metrics: Metric[];
  taken: Set<string>;
  setBlock: (block: Block) => void;
  setKind: (kind: string) => void;
  setMetric: (i: number, m: Metric) => void;
  next: Metric | undefined;
};

function DataFieldOptions({
  form,
  change,
  sources,
  here,
  numbers,
  texts,
  ops,
  metrics,
  taken,
  setBlock,
  setKind,
  setMetric,
  next,
}: DataFieldOptionsProps) {
  return (
    <>
      <div className="field">
        Show as
        <SegmentedControl
          aria-label="Show as"
          options={BLOCKS.map((b) => ({ value: b.id, label: b.label }))}
          value={form.block}
          onChange={setBlock}
        />
      </div>
      <label className="field">
        Records
        <select className="field-input" value={form.kind} onChange={(e) => setKind(e.target.value)}>
          {sources.kinds.map((k) => (
            <option key={k.kind} value={k.kind}>
              {k.label}
            </option>
          ))}
        </select>
      </label>
      <FigureFields
        form={form}
        change={change}
        numbers={numbers}
        ops={ops}
        metrics={metrics}
        setMetric={setMetric}
        next={next}
      />
      {form.block !== "number" && (
        <WidgetRowFields
          form={form}
          change={change}
          sources={sources}
          texts={texts}
          metrics={metrics}
          taken={taken}
        />
      )}
      {form.block === "number" && (
        <label className="field">
          Compare with
          <select
            className="field-input"
            value={form.compareDays}
            onChange={(e) => change({ compareDays: Number(e.target.value) })}
          >
            {COMPARE.map(([days, label]) => (
              <option key={days} value={days}>
                {label}
              </option>
            ))}
          </select>
        </label>
      )}
      <RowLimitFields form={form} change={change} here={here} texts={texts} />
    </>
  );
}

export function DataFields({
  form,
  change,
  sources,
}: {
  form: WidgetForm;
  change: (patch: Partial<WidgetForm>) => void;
  sources: WidgetSources;
}) {
  const here = sources.fields.filter((f) => f.kinds.includes(form.kind));
  const numbers = here.filter((f) => f.type === "number");
  const texts = here.filter((f) => f.type === "text");
  const ops = OPS.filter(
    (o) => o.op === "count" || (o.op === "used" ? form.kind === "exposure" : numbers.length > 0),
  );
  const metrics = form.block === "table" ? form.metrics : form.metrics.slice(0, 1);
  const taken = new Set(metrics.map(metricKey));

  const setBlock = (block: Block) => {
    const needsSplit = block === "bar" || block === "donut" || block === "table";
    change({
      block,
      split: needsSplit ? form.split || texts[0]?.field || "" : block === "line" ? "" : form.split,
    });
  };
  const setKind = (kind: string) => {
    const fields = sources.fields.filter((f) => f.kinds.includes(kind));
    const number = fields.find((f) => f.type === "number");
    change({
      kind,
      metrics: [number ? { op: "sum", field: number.field } : { op: "count", field: "" }],
      split:
        fields.some((f) => f.field === form.split) || !form.split
          ? form.split
          : (fields.find((f) => f.type === "text")?.field ?? ""),
      filters: form.filters.filter((x) => fields.some((f) => f.field === x.field)),
    });
  };
  const setMetric = (i: number, m: Metric) => change({ metrics: metrics.map((x, at) => (at === i ? m : x)) });
  const next = [
    ...numbers.map((f): Metric => ({ op: "sum", field: f.field })),
    { op: "count", field: "" } as Metric,
  ].find((m) => !taken.has(metricKey(m)));

  return (
    <DataFieldOptions
      form={form}
      change={change}
      sources={sources}
      here={here}
      numbers={numbers}
      texts={texts}
      ops={ops}
      metrics={metrics}
      taken={taken}
      setBlock={setBlock}
      setKind={setKind}
      setMetric={setMetric}
      next={next}
    />
  );
}
