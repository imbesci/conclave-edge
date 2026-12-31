import type { ReactElement } from "react";
import type { ChartSpec } from "@/lib/api";
import type { ChartAnchor } from "@/lib/review/review-types";
import {
  ResponsiveContainer,
  LineChart,
  CartesianGrid,
  XAxis,
  YAxis,
  Tooltip,
  Line,
  AreaChart,
  Area,
  BarChart,
  Bar,
} from "recharts";
import { fmtCompact, fmtExact } from "./inline-chart-helpers";
import { useChartData } from "./useChartData";

type RenderCartesianChartOptions = {
  onRequestComment: ((anchor: ChartAnchor) => void) | undefined;
  chart: ChartSpec;
  chartData: ReturnType<typeof useChartData>;
  prefix: string;
  suffix: string;
  height: number;
  tooltipStyle: {
    backgroundColor: string;
    border: string;
    borderRadius: string;
    fontSize: string;
    color: string;
    boxShadow: string;
  };
};

type RenderLineOrAreaChartOptions = {
  chart: ChartSpec;
  prefix: string;
  suffix: string;
  height: number;
  tooltipStyle: {
    backgroundColor: string;
    border: string;
    borderRadius: string;
    fontSize: string;
    color: string;
    boxShadow: string;
  };
  pickPoint: (seriesLabel?: string, pointLabel?: string | number) => void;
  visibleSeries: { color: string; key: string; label: string }[];
  xKey: string;
};

function renderLineOrAreaChart({
  chart,
  prefix,
  suffix,
  height,
  tooltipStyle,
  pickPoint,
  visibleSeries,
  xKey,
}: RenderLineOrAreaChartOptions): ReactElement | undefined {
  if (chart.type === "line") {
    return (
      <ResponsiveContainer width="100%" height={height}>
        <LineChart
          data={chart.data}
          margin={{ top: 10, right: 16, left: 6, bottom: 8 }}
          onClick={(st: any) => {
            if (st?.activeLabel !== undefined) pickPoint(visibleSeries[0]?.label, st.activeLabel);
          }}
        >
          <CartesianGrid strokeDasharray="3 3" stroke="var(--line)" vertical={false} />
          <XAxis dataKey={xKey} tick={{ fontSize: 11, fill: "var(--muted-text)" }} />
          <YAxis
            tick={{ fontSize: 11, fill: "var(--muted-text)" }}
            tickFormatter={(v) => fmtCompact(Number(v), prefix, suffix)}
          />
          <Tooltip
            contentStyle={tooltipStyle}
            formatter={(v: unknown) => fmtExact(Number(v ?? 0), prefix, suffix)}
          />
          {visibleSeries.map((s) => (
            <Line
              key={s.key}
              type="monotone"
              dataKey={s.key}
              name={s.label}
              stroke={s.color}
              strokeWidth={2}
              dot={{ r: 3 }}
              activeDot={{ r: 5 }}
              isAnimationActive={false}
            />
          ))}
        </LineChart>
      </ResponsiveContainer>
    );
  }

  if (chart.type === "area") {
    return (
      <ResponsiveContainer width="100%" height={height}>
        <AreaChart
          data={chart.data}
          margin={{ top: 10, right: 16, left: 6, bottom: 8 }}
          onClick={(st: any) => {
            if (st?.activeLabel !== undefined) pickPoint(visibleSeries[0]?.label, st.activeLabel);
          }}
        >
          <CartesianGrid strokeDasharray="3 3" stroke="var(--line)" vertical={false} />
          <XAxis dataKey={xKey} tick={{ fontSize: 11, fill: "var(--muted-text)" }} />
          <YAxis
            tick={{ fontSize: 11, fill: "var(--muted-text)" }}
            tickFormatter={(v) => fmtCompact(Number(v), prefix, suffix)}
          />
          <Tooltip
            contentStyle={tooltipStyle}
            formatter={(v: unknown) => fmtExact(Number(v ?? 0), prefix, suffix)}
          />
          {visibleSeries.map((s) => (
            <Area
              key={s.key}
              type="monotone"
              dataKey={s.key}
              name={s.label}
              stroke={s.color}
              fill={s.color}
              fillOpacity={0.18}
              strokeWidth={2}
              isAnimationActive={false}
            />
          ))}
        </AreaChart>
      </ResponsiveContainer>
    );
  }
  return undefined;
}

export function renderCartesianChart({
  onRequestComment,
  chart,
  chartData,
  prefix,
  suffix,
  height,
  tooltipStyle,
}: RenderCartesianChartOptions) {
  const { pickPoint, visibleSeries, xKey } = chartData;

  const decided = renderLineOrAreaChart({
    chart,
    prefix,
    suffix,
    height,
    tooltipStyle,
    pickPoint,
    visibleSeries,
    xKey,
  });
  if (decided !== undefined) return decided;

  const stacked = chart.type === "stacked_bar";
  return (
    <ResponsiveContainer width="100%" height={height}>
      <BarChart
        data={chart.data}
        margin={{ top: 10, right: 16, left: 6, bottom: 8 }}
        stackOffset={stacked ? "sign" : undefined}
      >
        <CartesianGrid strokeDasharray="3 3" stroke="var(--line)" vertical={false} />
        <XAxis dataKey={xKey} tick={{ fontSize: 11, fill: "var(--muted-text)" }} />
        <YAxis
          tick={{ fontSize: 11, fill: "var(--muted-text)" }}
          tickFormatter={(v) => fmtCompact(Number(v), prefix, suffix)}
        />
        <Tooltip
          contentStyle={tooltipStyle}
          formatter={(v: unknown) => fmtExact(Number(v ?? 0), prefix, suffix)}
        />
        {visibleSeries.map((s) => (
          <Bar
            key={s.key}
            dataKey={s.key}
            name={s.label}
            fill={s.color}
            stackId={stacked ? "stack" : undefined}
            radius={stacked ? undefined : [4, 4, 0, 0]}
            isAnimationActive={false}
            onClick={(entry: any) => pickPoint(s.label, entry?.payload?.[xKey] ?? entry?.[xKey])}
            style={onRequestComment ? { cursor: "pointer" } : undefined}
          />
        ))}
      </BarChart>
    </ResponsiveContainer>
  );
}
