import type { ChartSpec } from "@/lib/api";
import type { ChartAnchor } from "@/lib/review/review-types";
import {
  ResponsiveContainer,
  BarChart,
  CartesianGrid,
  XAxis,
  YAxis,
  Tooltip,
  Bar,
  Cell,
  Pie,
  PieChart,
  Scatter,
  ScatterChart,
  ZAxis,
} from "recharts";
import { fmtCompact, fmtExact } from "./inline-chart-helpers";
import { useChartData } from "./useChartData";
import { renderCartesianChart } from "./render-cartesian-chart";
import { PALETTE } from "./inline-chart-constants";

export type UseChartBodyOptions = {
  compact: boolean;
  onRequestComment: ((anchor: ChartAnchor) => void) | undefined;
  bare: number | undefined;
  chart: ChartSpec;
  chartData: ReturnType<typeof useChartData>;
  prefix: string;
  suffix: string;
  height: number;
};
type PieChartBodyProps = {
  onRequestComment: ((anchor: ChartAnchor) => void) | undefined;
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
export function PieChartBody({
  onRequestComment,
  chartData,
  prefix,
  suffix,
  height,
  tooltipStyle,
}: PieChartBodyProps) {
  const { pickPoint, seriesWithColors, waterfallData } = chartData;

  return (
    <ResponsiveContainer width="100%" height={height}>
      <BarChart data={waterfallData} margin={{ top: 10, right: 16, left: 6, bottom: 8 }}>
        <CartesianGrid strokeDasharray="3 3" stroke="var(--line)" vertical={false} />
        <XAxis dataKey="label" tick={{ fontSize: 11, fill: "var(--muted-text)" }} />
        <YAxis
          tick={{ fontSize: 11, fill: "var(--muted-text)" }}
          tickFormatter={(v) => fmtCompact(Number(v), prefix, suffix)}
        />
        <Tooltip
          contentStyle={tooltipStyle}
          formatter={(_v: unknown, _name: unknown, item: any) => [
            fmtExact(Number(item?.payload?.raw ?? 0), prefix, suffix),
            seriesWithColors[0]?.label ?? "Value",
          ]}
        />
        <Bar dataKey="base" stackId="wf" fill="transparent" isAnimationActive={false} />
        <Bar
          dataKey="value"
          stackId="wf"
          radius={[4, 4, 0, 0]}
          isAnimationActive={false}
          onClick={(entry: any) => pickPoint(seriesWithColors[0]?.label, entry?.label)}
          style={onRequestComment ? { cursor: "pointer" } : undefined}
        >
          {waterfallData.map((entry, idx) => (
            <Cell key={idx} fill={entry.color} />
          ))}
        </Bar>
      </BarChart>
    </ResponsiveContainer>
  );
}
type DonutChartBodyProps = {
  compact: boolean;
  onRequestComment: ((anchor: ChartAnchor) => void) | undefined;
  bare: number | undefined;
  prefix: string;
  suffix: string;
  height: number;
  pickPoint: (seriesLabel?: string, pointLabel?: string | number) => void;
  seriesWithColors: { color: string; key: string; label: string }[];
  tooltipStyle: {
    backgroundColor: string;
    border: string;
    borderRadius: string;
    fontSize: string;
    color: string;
    boxShadow: string;
  };
  pieData: { name: string; value: number; color: string }[];
};

function DonutChartBody({
  compact,
  onRequestComment,
  bare,
  prefix,
  suffix,
  height,
  pickPoint,
  seriesWithColors,
  tooltipStyle,
  pieData,
}: DonutChartBodyProps) {
  return (
    <ResponsiveContainer width="100%" height={height}>
      <PieChart>
        <Pie
          data={pieData}
          dataKey="value"
          nameKey="name"
          cx="50%"
          cy="50%"
          innerRadius={bare ? bare * 0.28 : compact ? 50 : 68}
          outerRadius={bare ? bare * 0.46 : compact ? 84 : 112}
          paddingAngle={2}
          onClick={(entry: any) => pickPoint(seriesWithColors[0]?.label, entry?.name)}
          style={onRequestComment ? { cursor: "pointer" } : undefined}
        >
          {pieData.map((entry, idx) => (
            <Cell key={idx} fill={entry.color} />
          ))}
        </Pie>
        <Tooltip
          contentStyle={tooltipStyle}
          formatter={(v: unknown) => fmtExact(Number(v ?? 0), prefix, suffix)}
        />
      </PieChart>
    </ResponsiveContainer>
  );
}

type ScatterChartBodyProps = {
  onRequestComment: ((anchor: ChartAnchor) => void) | undefined;
  prefix: string;
  suffix: string;
  height: number;
  pickPoint: (seriesLabel?: string, pointLabel?: string | number) => void;
  visibleSeries: { color: string; key: string; label: string }[];
  xKey: string;
  tooltipStyle: {
    backgroundColor: string;
    border: string;
    borderRadius: string;
    fontSize: string;
    color: string;
    boxShadow: string;
  };
  yKey: string;
  pts: { x: number; y: number; label: string }[];
};

function ScatterChartBody({
  onRequestComment,
  prefix,
  suffix,
  height,
  pickPoint,
  visibleSeries,
  xKey,
  tooltipStyle,
  yKey,
  pts,
}: ScatterChartBodyProps) {
  return (
    <ResponsiveContainer width="100%" height={height}>
      <ScatterChart margin={{ top: 10, right: 16, left: 6, bottom: 8 }}>
        <CartesianGrid strokeDasharray="3 3" stroke="var(--line)" />
        <XAxis type="number" dataKey="x" name={xKey} tick={{ fontSize: 11, fill: "var(--muted-text)" }} />
        <YAxis
          type="number"
          dataKey="y"
          name={visibleSeries[0]?.label ?? yKey}
          tick={{ fontSize: 11, fill: "var(--muted-text)" }}
          tickFormatter={(v) => fmtCompact(Number(v), prefix, suffix)}
        />
        <ZAxis range={[45, 45]} />
        <Tooltip
          contentStyle={tooltipStyle}
          formatter={(v: unknown) => fmtExact(Number(v ?? 0), prefix, suffix)}
        />
        <Scatter
          name={visibleSeries[0]?.label ?? yKey}
          data={pts}
          fill={visibleSeries[0]?.color ?? PALETTE[0]}
          isAnimationActive={false}
          onClick={(entry: any) => pickPoint(visibleSeries[0]?.label ?? yKey, entry?.label ?? entry?.x)}
          style={onRequestComment ? { cursor: "pointer" } : undefined}
        />
      </ScatterChart>
    </ResponsiveContainer>
  );
}

export function useChartBody(options: UseChartBodyOptions) {
  const { compact, onRequestComment, bare, chart, chartData, prefix, suffix, height } = options;
  const { containerRef, pickPoint, seriesWithColors, visibleSeries, xKey } = chartData;

  const downloadSvg = () => {
    const svg = containerRef.current?.querySelector("svg");
    if (!svg) return;
    const xml = new XMLSerializer().serializeToString(svg);
    const blob = new Blob([xml], { type: "image/svg+xml;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${(chart.title || "chart").toLowerCase().replace(/[^a-z0-9]+/g, "-")}.svg`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
  };

  const tooltipStyle = {
    backgroundColor: "var(--card)",
    border: "1px solid var(--line-strong)",
    borderRadius: "8px",
    fontSize: "12px",
    color: "var(--text)",
    boxShadow: "var(--shadow-float)",
  };

  const renderChartBody = () => {
    if (chart.type === "donut") {
      const valKey = seriesWithColors[0]?.key ?? "";
      const pieData = chart.data.map((row, idx) => ({
        name: String(row[xKey] ?? `#${idx + 1}`),
        value: Math.max(0, Number(row[valKey] ?? 0)),
        color: PALETTE[idx % PALETTE.length]!,
      }));
      return (
        <DonutChartBody
          compact={compact}
          onRequestComment={onRequestComment}
          bare={bare}
          prefix={prefix}
          suffix={suffix}
          height={height}
          pickPoint={pickPoint}
          seriesWithColors={seriesWithColors}
          tooltipStyle={tooltipStyle}
          pieData={pieData}
        />
      );
    }

    if (chart.type === "waterfall") {
      return (
        <PieChartBody
          onRequestComment={onRequestComment}
          chartData={chartData}
          prefix={prefix}
          suffix={suffix}
          height={height}
          tooltipStyle={tooltipStyle}
        />
      );
    }

    if (chart.type === "scatter") {
      const yKey = visibleSeries[0]?.key ?? seriesWithColors[0]?.key ?? "y";
      const pts = chart.data.map((row) => ({
        x: Number(row[xKey] ?? 0),
        y: Number(row[yKey] ?? 0),
        label: String(row["label"] ?? row[xKey] ?? ""),
      }));
      return (
        <ScatterChartBody
          onRequestComment={onRequestComment}
          prefix={prefix}
          suffix={suffix}
          height={height}
          pickPoint={pickPoint}
          visibleSeries={visibleSeries}
          xKey={xKey}
          tooltipStyle={tooltipStyle}
          yKey={yKey}
          pts={pts}
        />
      );
    }

    return renderCartesianChart({
      onRequestComment,
      chart,
      chartData,
      prefix,
      suffix,
      height,
      tooltipStyle,
    });
  };
  return { downloadSvg, renderChartBody };
}
