import { type WidgetForm, type Metric, metricKey, metricLabel } from "@/lib/widgets/widget-form";
import { type WidgetSources, type SourceField } from "@/lib/widgets/widget-types";

export const PERIODS = [30, 90, 365, 1095];
export const PERIOD_LABELS: Record<number, string> = {
  30: "30 days",
  90: "3 months",
  365: "Year",
  1095: "3 years",
};
type WidgetRowFieldsProps = {
  form: WidgetForm;
  change: (patch: Partial<WidgetForm>) => void;
  sources: WidgetSources;
  texts: SourceField[];
  metrics: Metric[];
  taken: Set<string>;
};
export function WidgetRowFields({ form, change, sources, texts, metrics, taken }: WidgetRowFieldsProps) {
  return (
    <div className="widget-row">
      <label className="field">
        {form.block === "table" ? "One row for each" : "Split by"}
        <select
          className="field-input"
          value={form.split}
          onChange={(e) => change({ split: e.target.value })}
        >
          {form.block === "line" && <option value="">Nothing, one line</option>}
          {texts.map((f) => (
            <option key={f.field} value={f.field}>
              {f.label}
            </option>
          ))}
        </select>
      </label>
      {form.block === "table" && metrics.length > 1 && (
        <label className="field">
          Highest first by
          <select
            className="field-input"
            value={taken.has(form.main) ? form.main : metricKey(metrics[0]!)}
            onChange={(e) => change({ main: e.target.value })}
          >
            {metrics.map((m) => (
              <option key={metricKey(m)} value={metricKey(m)}>
                {metricLabel(m, sources.fields)}
              </option>
            ))}
          </select>
        </label>
      )}
      {form.block !== "line" && (
        <label className="field">
          Show at most
          <select
            className="field-input"
            value={form.limit}
            onChange={(e) => change({ limit: Number(e.target.value) })}
          >
            {[...new Set([5, 8, 10, 20, 50, form.limit])]
              .sort((a, b) => a - b)
              .map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
          </select>
        </label>
      )}
      {form.block === "line" && (
        <>
          <label className="field">
            A point for each
            <select
              className="field-input"
              value={form.every}
              onChange={(e) => change({ every: e.target.value as WidgetForm["every"] })}
            >
              <option value="day">Day</option>
              <option value="month">Month</option>
              <option value="quarter">Quarter</option>
            </select>
          </label>
          <label className="field">
            Over the last
            <select
              className="field-input"
              value={form.lastDays}
              onChange={(e) => change({ lastDays: Number(e.target.value) })}
            >
              {[...new Set([...PERIODS, form.lastDays])]
                .sort((a, b) => a - b)
                .map((n) => (
                  <option key={n} value={n}>
                    {PERIOD_LABELS[n] ?? `${n} days`}
                  </option>
                ))}
            </select>
          </label>
        </>
      )}
    </div>
  );
}
