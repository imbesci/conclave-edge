import { useMemo } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

import { formatInput, formatValue } from "@/lib/calculators/engine/format-values";
import { Engine } from "@/lib/calculators/engine/engine";
import type { Run, Values, Format } from "@/lib/calculators/engine/engine-types";
import type { ScenarioChartDoc, ScenarioDocument, ScenarioInputDoc } from "@/lib/calculators/scenario-types";

const PALETTE = ["#2563eb", "#059669", "#d97706", "#7c3aed", "#e11d48", "#0891b2"];

const SCALE: Record<string, number> = { percent: 100, bps: 10_000 };

function scaleFor(format: string): number {
  return SCALE[format] ?? 1;
}

type ScenarioChartCardProps = {
  chart: ScenarioChartDoc;
  seriesMeta: {
    name: string;
    label: string;
    format: Format;
    unit: string;
    decimals: number | undefined;
    scale: number;
    color: string;
  }[];
  isPeriods: boolean;
  overInput: ScenarioInputDoc | undefined;
  data: Record<string, string | number | null>[];
  currentX: number | undefined;
  tooltipStyle: {
    backgroundColor: string;
    border: string;
    borderRadius: string;
    fontSize: string;
    color: string;
    boxShadow: string;
  };
  formatY: (val: number) => string;
  formatTooltipValue: (val: unknown, name: unknown) => string[];
};

function ScenarioChartCard({
  chart,
  seriesMeta,
  isPeriods,
  overInput,
  data,
  currentX,
  tooltipStyle,
  formatY,
  formatTooltipValue,
}: ScenarioChartCardProps) {
  return (
    <div className="border border-[var(--line)] rounded-[10px] p-3 bg-[var(--card)] min-w-0">
      <h4 className="m-0 mb-2 text-[13px] font-semibold text-[var(--text)]">{chart.title}</h4>
      <ResponsiveContainer width="100%" height={230}>
        {chart.type === "bar" ? (
          <BarChart data={data} margin={{ top: 8, right: 14, left: 4, bottom: 4 }}>
            <CartesianGrid strokeDasharray="3 3" stroke="var(--line)" vertical={false} />
            <XAxis dataKey={isPeriods ? "x" : "xLabel"} tick={{ fontSize: 11, fill: "var(--muted-text)" }} />
            <YAxis
              tick={{ fontSize: 11, fill: "var(--muted-text)" }}
              tickFormatter={(v) => formatY(Number(v))}
              width={66}
            />
            <Tooltip contentStyle={tooltipStyle} formatter={formatTooltipValue} />
            {seriesMeta.length > 1 && <Legend wrapperStyle={{ fontSize: 12 }} />}
            {seriesMeta.map((s) => (
              <Bar
                key={s.name}
                dataKey={s.name}
                name={s.label}
                fill={s.color}
                radius={[4, 4, 0, 0]}
                isAnimationActive={false}
              />
            ))}
          </BarChart>
        ) : (
          <LineChart data={data} margin={{ top: 8, right: 14, left: 4, bottom: 4 }}>
            <CartesianGrid strokeDasharray="3 3" stroke="var(--line)" vertical={false} />
            {isPeriods ? (
              <XAxis dataKey="x" tick={{ fontSize: 11, fill: "var(--muted-text)" }} />
            ) : (
              <XAxis
                dataKey="x"
                type="number"
                domain={["dataMin", "dataMax"]}
                tick={{ fontSize: 11, fill: "var(--muted-text)" }}
                tickFormatter={(v) => (overInput ? formatInput(overInput, Number(v)) : String(v))}
              />
            )}
            <YAxis
              tick={{ fontSize: 11, fill: "var(--muted-text)" }}
              tickFormatter={(v) => formatY(Number(v))}
              width={66}
            />
            <Tooltip
              contentStyle={tooltipStyle}
              labelFormatter={(lbl) =>
                !isPeriods && overInput
                  ? `${overInput.label}: ${formatInput(overInput, Number(lbl))}`
                  : String(lbl)
              }
              formatter={formatTooltipValue}
            />
            {seriesMeta.length > 1 && <Legend wrapperStyle={{ fontSize: 12 }} />}
            {currentX !== undefined && (
              <ReferenceLine
                x={currentX}
                stroke="var(--brand-accent)"
                strokeDasharray="4 3"
                strokeWidth={1.5}
              />
            )}
            {seriesMeta.map((s) => (
              <Line
                key={s.name}
                type="monotone"
                dataKey={s.name}
                name={s.label}
                stroke={s.color}
                strokeWidth={2.2}
                dot={isPeriods ? { r: 3 } : false}
                activeDot={{ r: 4 }}
                connectNulls
                isAnimationActive={false}
              />
            ))}
          </LineChart>
        )}
      </ResponsiveContainer>
    </div>
  );
}

type UseScenarioSeriesOptions = {
  chart: ScenarioChartDoc;
  doc: ScenarioDocument;
  engine: Engine;
  run: Run;
  values: Values;
};

function useScenarioSeries({ chart, doc, engine, run, values }: UseScenarioSeriesOptions) {
  const byFormula = useMemo(() => Object.fromEntries(doc.formulas.map((f) => [f.name, f])), [doc.formulas]);
  const byOutput = useMemo(() => Object.fromEntries(doc.outputs.map((o) => [o.name, o])), [doc.outputs]);

  const seriesMeta = useMemo(
    () =>
      chart.show.map((name, idx) => {
        const meta = byOutput[name] ?? byFormula[name];
        const fmt = meta?.format ?? "number";
        return {
          name,
          label: meta?.label ?? name,
          format: fmt,
          unit: meta?.unit ?? "",
          decimals: meta?.decimals,
          scale: scaleFor(fmt),
          color: PALETTE[idx % PALETTE.length]!,
        };
      }),
    [chart.show, byOutput, byFormula],
  );

  const isPeriods = chart.over === "periods";
  const overInput = !isPeriods ? doc.inputs.find((i) => i.name === chart.over) : undefined;

  const data = useMemo(() => {
    if (isPeriods) {
      const labels = doc.periods?.labels ?? [];
      return labels.map((lbl, idx) => {
        const row: Record<string, string | number | null> = { x: lbl };
        for (const s of seriesMeta) {
          const arr = run.values[s.name];
          const raw = Array.isArray(arr) ? arr[idx] : null;
          row[s.name] = typeof raw === "number" ? raw * s.scale : null;
        }
        return row;
      });
    }
    if (!overInput) return [];
    const pts = engine.sweep(run, overInput.name, chart.show, 25);
    return pts.map((pt) => {
      const row: Record<string, string | number | null> = {
        x: pt.at,
        xLabel: formatInput(overInput, pt.at),
      };
      seriesMeta.forEach((s, i) => {
        const raw = pt.values[i];
        row[s.name] = typeof raw === "number" ? raw * s.scale : null;
      });
      return row;
    });
  }, [isPeriods, doc.periods, seriesMeta, run, overInput, engine, chart.show]);

  const primary = seriesMeta[0];
  const currentX =
    !isPeriods && overInput && typeof values[overInput.name] === "number"
      ? (values[overInput.name] as number)
      : undefined;

  const tooltipStyle = {
    backgroundColor: "var(--card)",
    border: "1px solid var(--line-strong)",
    borderRadius: "8px",
    fontSize: "12px",
    color: "var(--text)",
    boxShadow: "var(--shadow-float)",
  };

  const formatY = (val: number) => {
    if (!primary) return String(val);
    return formatValue(val / primary.scale, primary.format, primary.unit, primary.decimals);
  };
  return { seriesMeta, isPeriods, overInput, data, currentX, tooltipStyle, formatY };
}

function SingleScenarioChart({
  chart,
  doc,
  engine,
  run,
  values,
}: {
  chart: ScenarioChartDoc;
  doc: ScenarioDocument;
  engine: Engine;
  run: Run;
  values: Values;
}) {
  const { seriesMeta, isPeriods, overInput, data, currentX, tooltipStyle, formatY } = useScenarioSeries({
    chart,
    doc,
    engine,
    run,
    values,
  });

  const formatTooltipValue = (val: unknown, name: unknown) => {
    const s = seriesMeta.find((item) => item.name === name || item.label === name);
    if (!s || typeof val !== "number") return [String(val ?? "—"), String(name ?? "")];
    return [formatValue(val / s.scale, s.format, s.unit, s.decimals), s.label];
  };

  return (
    <ScenarioChartCard
      chart={chart}
      seriesMeta={seriesMeta}
      isPeriods={isPeriods}
      overInput={overInput}
      data={data}
      currentX={currentX}
      tooltipStyle={tooltipStyle}
      formatY={formatY}
      formatTooltipValue={formatTooltipValue}
    />
  );
}

export function ScenarioCharts({
  doc,
  engine,
  run,
  values,
}: {
  doc: ScenarioDocument;
  engine: Engine;
  run: Run;
  values: Values;
}) {
  const charts = doc.charts ?? [];
  if (charts.length === 0) return null;
  return (
    <div className="grid grid-cols-[repeat(auto-fit,minmax(min(300px,100%),1fr))] max-sm:grid-cols-1 gap-3.5">
      {charts.map((chart, idx) => (
        <SingleScenarioChart
          key={`${chart.title}-${idx}`}
          chart={chart}
          doc={doc}
          engine={engine}
          run={run}
          values={values}
        />
      ))}
    </div>
  );
}
