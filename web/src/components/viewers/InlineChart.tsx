import { BarChart3, MapPin, Maximize2, MessageSquarePlus, Table2 } from "lucide-react";
import { type Dispatch, type RefObject, type SetStateAction, useMemo, useRef, useState } from "react";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Scatter,
  ScatterChart,
  Tooltip,
  XAxis,
  YAxis,
  ZAxis,
} from "recharts";

import type { ArtifactComment, ChartSpec } from "@/lib/api";
import { parseChartSpec, waterfallTotals } from "@/lib/chart-spec";
import type { ChartAnchor } from "@/lib/review";
import { cn, exactNumber } from "@/lib/utils";

export { parseChartSpec };

export const PALETTE = [
  "#2563eb",
  "#059669",
  "#d97706",
  "#7c3aed",
  "#e11d48",
  "#0891b2",
  "#4f46e5",
  "#65a30d",
];

function fmtCompact(v: number, prefix = "", suffix = ""): string {
  const abs = Math.abs(v);
  let num: string;
  if (abs >= 1e9) num = `${(v / 1e9).toFixed(2)}B`;
  else if (abs >= 1e6) num = `${(v / 1e6).toFixed(2)}M`;
  else if (abs >= 1e4) num = `${(v / 1e3).toFixed(1)}K`;
  else num = Number.isInteger(v) ? String(v) : v.toFixed(2).replace(/\.?0+$/, "");
  return `${prefix}${num}${suffix}`;
}

function fmtExact(v: number, prefix = "", suffix = ""): string {
  const sign = v < 0 ? "−" : "";
  return `${sign}${prefix}${exactNumber(Math.abs(v))}${suffix}`;
}

type InlineChartProps = {
  spec: ChartSpec | string | null | undefined;
  compact?: boolean;
  showExpand?: boolean;
  onExpand?: () => void;
  comments?: ArtifactComment[];
  activeCommentId?: string | null;
  onRequestComment?: (anchor: ChartAnchor) => void;
  onClickCommentMark?: (commentId: string) => void;
  bare?: number;
};

type UseChartDataOptions = {
  comments: ArtifactComment[] | undefined;
  onRequestComment: ((anchor: ChartAnchor) => void) | undefined;
  chart: ChartSpec | null;
  hiddenKeys: Set<string>;
  setPickedAnchor: Dispatch<SetStateAction<ChartAnchor | null>>;
};

function useChartData({
  comments,
  onRequestComment,
  chart,
  hiddenKeys,
  setPickedAnchor,
}: UseChartDataOptions) {
  const containerRef = useRef<HTMLDivElement>(null);

  const openChartComments = useMemo(
    () => (comments ?? []).filter((c) => c.status === "open" && !c.deleted_at && c.anchor?.kind === "chart"),
    [comments],
  );

  const pickPoint = (seriesLabel?: string, pointLabel?: string | number) => {
    if (!onRequestComment) return;
    if (!seriesLabel && (pointLabel === undefined || pointLabel === "")) return;
    const quote = [seriesLabel, pointLabel].filter((v) => v !== undefined && v !== "").join(", ");
    setPickedAnchor({
      kind: "chart",
      ...(seriesLabel ? { series: seriesLabel } : {}),
      ...(pointLabel !== undefined && pointLabel !== "" ? { point: pointLabel } : {}),
      ...(quote ? { quote } : {}),
    });
  };

  const seriesWithColors = useMemo(
    () =>
      (chart?.series ?? []).map((s, i) => ({
        ...s,
        color: s.color ?? PALETTE[i % PALETTE.length]!,
      })),
    [chart],
  );

  const visibleSeries = useMemo(
    () => seriesWithColors.filter((s) => !hiddenKeys.has(s.key)),
    [seriesWithColors, hiddenKeys],
  );

  const xKey = useMemo(() => {
    if (!chart) return "label";
    if (chart.xKey) return chart.xKey;
    const first = chart.data[0] ?? {};
    const seriesKeys = new Set(chart.series.map((s) => s.key));
    return Object.keys(first).find((k) => !seriesKeys.has(k)) ?? Object.keys(first)[0] ?? "label";
  }, [chart]);

  const waterfallData = useMemo(() => {
    if (!chart || chart.type !== "waterfall") return [];
    const key = seriesWithColors[0]?.key ?? "";
    const labels = chart.data.map((row, idx) => String(row[xKey] ?? `#${idx + 1}`));
    const values = chart.data.map((row) => Number(row[key] ?? 0));
    const marks = chart.data.map((row) => {
      if (key !== "isTotal" && row["isTotal"] !== undefined && row["isTotal"] !== null)
        return Boolean(row["isTotal"]);
      return key !== "total" && row["total"] === true ? true : undefined;
    });
    const totals = waterfallTotals(labels, values, marks);
    let running = 0;
    return values.map((val, idx) => {
      const isTotal = totals[idx]!;
      const base = isTotal ? 0 : val >= 0 ? running : running + val;
      running = isTotal ? val : running + val;
      return {
        label: labels[idx]!,
        base,
        value: isTotal ? val : Math.abs(val),
        raw: val,
        color: isTotal ? "#2563eb" : val >= 0 ? "#059669" : "#e11d48",
      };
    });
  }, [chart, seriesWithColors, xKey]);
  return { containerRef, openChartComments, pickPoint, seriesWithColors, visibleSeries, xKey, waterfallData };
}

type UseChartBodyOptions = {
  compact: boolean;
  onRequestComment: ((anchor: ChartAnchor) => void) | undefined;
  bare: number | undefined;
  chart: ChartSpec;
  containerRef: RefObject<HTMLDivElement | null>;
  pickPoint: (seriesLabel?: string, pointLabel?: string | number) => void;
  seriesWithColors: { color: string; key: string; label: string }[];
  visibleSeries: { color: string; key: string; label: string }[];
  xKey: string;
  waterfallData: { label: string; base: number; value: number; raw: number; color: string }[];
  prefix: string;
  suffix: string;
  height: number;
};

type PieChartBodyProps = {
  onRequestComment: ((anchor: ChartAnchor) => void) | undefined;
  pickPoint: (seriesLabel?: string, pointLabel?: string | number) => void;
  seriesWithColors: { color: string; key: string; label: string }[];
  waterfallData: { label: string; base: number; value: number; raw: number; color: string }[];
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

function PieChartBody({
  onRequestComment,
  pickPoint,
  seriesWithColors,
  waterfallData,
  prefix,
  suffix,
  height,
  tooltipStyle,
}: PieChartBodyProps) {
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

type RenderCartesianChartOptions = {
  onRequestComment: ((anchor: ChartAnchor) => void) | undefined;
  chart: ChartSpec;
  pickPoint: (seriesLabel?: string, pointLabel?: string | number) => void;
  visibleSeries: { color: string; key: string; label: string }[];
  xKey: string;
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

function renderCartesianChart({
  onRequestComment,
  chart,
  pickPoint,
  visibleSeries,
  xKey,
  prefix,
  suffix,
  height,
  tooltipStyle,
}: RenderCartesianChartOptions) {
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

function useChartBody({
  compact,
  onRequestComment,
  bare,
  chart,
  containerRef,
  pickPoint,
  seriesWithColors,
  visibleSeries,
  xKey,
  waterfallData,
  prefix,
  suffix,
  height,
}: UseChartBodyOptions) {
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

    if (chart.type === "waterfall") {
      return (
        <PieChartBody
          onRequestComment={onRequestComment}
          pickPoint={pickPoint}
          seriesWithColors={seriesWithColors}
          waterfallData={waterfallData}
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

    return renderCartesianChart({
      onRequestComment,
      chart,
      pickPoint,
      visibleSeries,
      xKey,
      prefix,
      suffix,
      height,
      tooltipStyle,
    });
  };
  return { downloadSvg, renderChartBody };
}

type ChartHeadProps = {
  showExpand: boolean;
  onExpand: (() => void) | undefined;
  chart: ChartSpec;
  viewMode: "table" | "chart";
  setViewMode: Dispatch<SetStateAction<"table" | "chart">>;
  exportCsv: () => void;
  downloadSvg: () => void;
};

function ChartHead({
  showExpand,
  onExpand,
  chart,
  viewMode,
  setViewMode,
  exportCsv,
  downloadSvg,
}: ChartHeadProps) {
  return (
    <div className="chart-head">
      <div style={{ minWidth: 0 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 7, flexWrap: "wrap" }}>
          <BarChart3 size={15} color="var(--brand-accent)" />
          <b className="chart-title">{chart.title || "Interactive Chart"}</b>
          <span className="chart-kind">{chart.type.replace("_", " ")}</span>
        </div>
        {chart.subtitle && (
          <div className="lbl" style={{ marginTop: 2 }}>
            {chart.subtitle}
          </div>
        )}
      </div>
      <div className="chart-actions">
        <button
          className="btn small"
          type="button"
          title={viewMode === "chart" ? "Show data table" : "Show chart"}
          onClick={() => setViewMode((m) => (m === "chart" ? "table" : "chart"))}
        >
          {viewMode === "chart" ? <Table2 size={13} /> : <BarChart3 size={13} />}
          {viewMode === "chart" ? "Data" : "Chart"}
        </button>
        <button className="btn small" type="button" title="Export CSV" onClick={exportCsv}>
          CSV
        </button>
        {viewMode === "chart" && (
          <button className="btn small" type="button" title="Download SVG" onClick={downloadSvg}>
            SVG
          </button>
        )}
        {showExpand && onExpand && (
          <button className="btn small" type="button" title="Open in Artifact Drawer" onClick={onExpand}>
            <Maximize2 size={13} />
          </button>
        )}
      </div>
    </div>
  );
}

type ChartSelectBarProps = {
  onRequestComment: (anchor: ChartAnchor) => void;
  pickedAnchor: ChartAnchor;
  setPickedAnchor: Dispatch<SetStateAction<ChartAnchor | null>>;
};

function ChartSelectBar({ onRequestComment, pickedAnchor, setPickedAnchor }: ChartSelectBarProps) {
  return (
    <div
      className="review-select-bar"
      style={{ borderRadius: 8, marginTop: 6, border: "1px solid var(--line)" }}
    >
      <span className="review-anchor-pill">
        <MapPin size={11} />
        {pickedAnchor.quote || pickedAnchor.series || String(pickedAnchor.point ?? "")}
      </span>
      <div style={{ display: "flex", gap: 6 }}>
        <button
          type="button"
          className="btn primary small"
          onClick={() => {
            onRequestComment(pickedAnchor);
            setPickedAnchor(null);
          }}
        >
          <MessageSquarePlus size={12} />
          Comment
        </button>
        <button type="button" className="btn small" onClick={() => setPickedAnchor(null)}>
          Clear
        </button>
      </div>
    </div>
  );
}

type ChartDataTableProps = {
  onRequestComment: ((anchor: ChartAnchor) => void) | undefined;
  chart: ChartSpec;
  openChartComments: ArtifactComment[];
  pickPoint: (seriesLabel?: string, pointLabel?: string | number) => void;
  xKey: string;
  prefix: string;
  suffix: string;
};

function ChartDataTable({
  onRequestComment,
  chart,
  openChartComments,
  pickPoint,
  xKey,
  prefix,
  suffix,
}: ChartDataTableProps) {
  return (
    <div className="md-table-wrap" style={{ margin: "6px 0 0", maxHeight: 280, overflow: "auto" }}>
      <table className="md-table">
        <thead>
          <tr>
            <th>{xKey}</th>
            {chart.series.map((s) => (
              <th key={s.key} className="num">
                {s.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {chart.data.map((row, idx) => {
            const ptLabel = String(row[xKey] ?? "");
            const rowHasComment = openChartComments.some((c) => String(c.anchor?.point ?? "") === ptLabel);
            return (
              <tr key={idx} className={cn(rowHasComment && "review-commented-row")}>
                <td>{ptLabel}</td>
                {chart.series.map((s) => (
                  <td
                    key={s.key}
                    className="num"
                    style={onRequestComment ? { cursor: "pointer" } : undefined}
                    title={onRequestComment ? `Click to comment on ${s.label}, ${ptLabel}` : undefined}
                    onClick={() => pickPoint(s.label, ptLabel)}
                  >
                    {row[s.key] !== undefined && row[s.key] !== null && String(row[s.key]).trim() !== ""
                      ? fmtExact(Number(row[s.key]), prefix, suffix)
                      : "—"}
                  </td>
                ))}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

export function InlineChart({
  spec,
  compact = false,
  showExpand = false,
  onExpand,
  comments,
  activeCommentId,
  onRequestComment,
  onClickCommentMark,
  bare,
}: InlineChartProps) {
  const chart = useMemo(() => parseChartSpec(spec), [spec]);
  const [viewMode, setViewMode] = useState<"chart" | "table">("chart");
  const [hiddenKeys, setHiddenKeys] = useState<Set<string>>(() => new Set());
  const [pickedAnchor, setPickedAnchor] = useState<ChartAnchor | null>(null);
  const { containerRef, openChartComments, pickPoint, seriesWithColors, visibleSeries, xKey, waterfallData } =
    useChartData({ comments, onRequestComment, chart, hiddenKeys, setPickedAnchor });

  if (!chart) return null;

  const prefix = chart.valuePrefix ?? "";
  const suffix = chart.valueSuffix ?? "";
  const height = bare ?? (compact ? 235 : 310);

  const toggleSeries = (key: string) => {
    setHiddenKeys((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else if (seriesWithColors.length - next.size > 1) next.add(key);
      return next;
    });
  };

  const exportCsv = () => {
    const cols = [xKey, ...chart.series.map((s) => s.key)];
    const esc = (v: unknown) => {
      if (typeof v === "number") return Number.isFinite(v) ? String(v) : "";
      let s = String(v ?? "");
      const isPlainNegative = /^-\d+(?:\.\d+)?$/.test(s);
      if (!isPlainNegative && (/^[=+\-@]/.test(s.trimStart()) || /^[\t\r\n]/.test(s))) {
        s = `'${s}`;
      }
      return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    const lines = [cols.map(esc).join(","), ...chart.data.map((r) => cols.map((k) => esc(r[k])).join(","))];
    const blob = new Blob([lines.join("\n")], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${(chart.title || "chart").toLowerCase().replace(/[^a-z0-9]+/g, "-")}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
  };

  const { downloadSvg, renderChartBody } = useChartBody({
    compact,
    onRequestComment,
    bare,
    chart,
    containerRef,
    pickPoint,
    seriesWithColors,
    visibleSeries,
    xKey,
    waterfallData,
    prefix,
    suffix,
    height,
  });

  if (bare) return <div style={{ width: "100%", height }}>{renderChartBody()}</div>;

  return (
    <div className={cn("chart-card", compact && "compact")} data-testid="conclave-chart" ref={containerRef}>
      <ChartHead
        showExpand={showExpand}
        onExpand={onExpand}
        chart={chart}
        viewMode={viewMode}
        setViewMode={setViewMode}
        exportCsv={exportCsv}
        downloadSvg={downloadSvg}
      />

      {chart.type !== "waterfall" && chart.type !== "donut" && seriesWithColors.length > 1 && (
        <div className="chart-legend" role="group" aria-label="Chart series">
          {seriesWithColors.map((s) => (
            <button
              key={s.key}
              className={cn("chart-legend-btn", hiddenKeys.has(s.key) && "hidden-series")}
              type="button"
              onClick={() => toggleSeries(s.key)}
            >
              <span className="chart-swatch" style={{ background: s.color }} />
              <span>{s.label}</span>
            </button>
          ))}
        </div>
      )}

      {onRequestComment && pickedAnchor && (
        <ChartSelectBar
          onRequestComment={onRequestComment}
          pickedAnchor={pickedAnchor}
          setPickedAnchor={setPickedAnchor}
        />
      )}

      {openChartComments.length > 0 && onClickCommentMark && (
        <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginTop: 6 }}>
          {openChartComments.map((c) => (
            <button
              key={c.comment_id}
              type="button"
              className="review-anchor-pill is-clickable"
              style={
                activeCommentId === c.comment_id
                  ? {
                      borderColor: "var(--brand-accent)",
                      background: "var(--accent-bg)",
                      color: "var(--brand-accent)",
                    }
                  : undefined
              }
              title={`${c.author_name || c.author}: ${c.body}`}
              onClick={() => onClickCommentMark(c.comment_id)}
            >
              <MapPin size={10} />
              {[c.anchor.series, c.anchor.point].filter((v) => v !== undefined && v !== "").join(", ") ||
                "Chart"}
            </button>
          ))}
        </div>
      )}

      {viewMode === "table" ? (
        <ChartDataTable
          onRequestComment={onRequestComment}
          chart={chart}
          openChartComments={openChartComments}
          pickPoint={pickPoint}
          xKey={xKey}
          prefix={prefix}
          suffix={suffix}
        />
      ) : (
        <div style={{ width: "100%", height, marginTop: 4 }}>{renderChartBody()}</div>
      )}
    </div>
  );
}
